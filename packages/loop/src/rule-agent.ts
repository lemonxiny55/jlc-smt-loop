import type {
  DrcTicketItem,
  ObstacleSnippet,
  PatchOperation,
  PatchPlan,
  RepairAgent,
  RepairTicket
} from '@jlc-smt-loop/core';
import {
  boxesDistance,
  getTextBox,
  segmentToBoxDistance,
  segmentToSegmentDistance,
  type RectBox
} from '@jlc-smt-loop/checker';

export interface RuleAgentOptions {
  maxSmtSwapsPerIter?: number;
}

interface LineGeom {
  id: string;
  layerId: number;
  netName: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  width: number;
}

interface PadGeom {
  id: string;
  layerId: number;
  netName: string;
  centerX: number;
  centerY: number;
  width: number;
  height: number;
}

function toRectBox(bbox: [number, number, number, number]): RectBox {
  return { minX: bbox[0], minY: bbox[1], maxX: bbox[2], maxY: bbox[3] };
}

function extractLine(item: DrcTicketItem, idx: number): LineGeom | null {
  const p = item.involvedPrimitives[idx];
  if (!p || p.type !== 'LINE') return null;
  return {
    id: p.id,
    layerId: p.layerId,
    netName: p.netName ?? '',
    startX: Number(p.geometry.startX),
    startY: Number(p.geometry.startY),
    endX: Number(p.geometry.endX),
    endY: Number(p.geometry.endY),
    width: Number(p.geometry.width)
  };
}

function extractPad(item: DrcTicketItem, idx: number): PadGeom | null {
  const p = item.involvedPrimitives[idx];
  if (!p || p.type !== 'PAD') return null;
  return {
    id: p.id,
    layerId: p.layerId,
    netName: p.netName ?? '',
    centerX: Number(p.geometry.centerX),
    centerY: Number(p.geometry.centerY),
    width: Number(p.geometry.width),
    height: Number(p.geometry.height)
  };
}

function segmentSafeAgainstObstacles(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  ownNet: string,
  obstacles: ObstacleSnippet[],
  minClearance: number
): boolean {
  for (const obs of obstacles) {
    if (obs.netName && ownNet && obs.netName === ownNet) continue;
    if (obs.type !== 'PAD' && obs.type !== 'LINE') continue;
    const dist = segmentToBoxDistance(x1, y1, x2, y2, toRectBox(obs.bboxMil));
    if (dist - width / 2 < minClearance) {
      return false;
    }
  }
  return true;
}

function wasOperationFailed(op: PatchOperation, failedOps: PatchOperation[]): boolean {
  const key = JSON.stringify(op);
  for (const f of failedOps) {
    if (JSON.stringify(f) === key) return true;
    if (op.op === 'move_track' && f.op === 'move_track' && op.primitiveId === f.primitiveId) {
      // Same track moved in the exact same coordinates
      if (
        op.startX === f.startX &&
        op.startY === f.startY &&
        op.endX === f.endX &&
        op.endY === f.endY
      ) {
        return true;
      }
    }
  }
  return false;
}

function planTrackToTrackClearance(
  item: DrcTicketItem,
  hasRollbackFeedback: boolean,
  failedOps: PatchOperation[]
): PatchOperation | null {
  const lineA = extractLine(item, 0);
  const lineB = extractLine(item, 1);
  if (!lineA || !lineB) return null;

  const required = item.requiredMil ?? 6;
  const horizontal = Math.abs(lineA.endY - lineA.startY) <= Math.abs(lineA.endX - lineA.startX);
  const minCenterDist = lineA.width / 2 + lineB.width / 2 + required + 10;

  // Order tracks consistently: lower coord = low, higher coord = high
  const [low, high] = horizontal
    ? lineA.startY <= lineB.startY
      ? [lineA, lineB]
      : [lineB, lineA]
    : lineA.startX <= lineB.startX
      ? [lineA, lineB]
      : [lineB, lineA];

  const currentDist = horizontal
    ? Math.abs(high.startY - low.startY)
    : Math.abs(high.startX - low.startX);
  const baseShift = Math.max(18, Math.ceil(minCenterDist - currentDist));

  // First-pass greedy local repulsion (when no rollback feedback has been received yet):
  // pushes the outer/higher track outward along the local normal without far-field obstacle search.
  // If a real obstacle sits in that path, the DRC re-verification will catch the new collision
  // and Rollback Guard will revert + inject rollbackFeedback so the next iteration detours safely.
  if (!hasRollbackFeedback) {
    if (horizontal) {
      return {
        op: 'move_track',
        primitiveId: high.id,
        startX: high.startX,
        startY: high.startY + baseShift,
        endX: high.endX,
        endY: high.endY + baseShift,
        reason: `局部斥力移线: 将 ${high.netName || high.id} 沿 +Y 平移 ${baseShift} mil 以拉开与 ${low.netName || low.id} 的间距`
      };
    }
    return {
      op: 'move_track',
      primitiveId: high.id,
      startX: high.startX + baseShift,
      startY: high.startY,
      endX: high.endX + baseShift,
      endY: high.endY,
      reason: `局部斥力移线: 将 ${high.netName || high.id} 沿 +X 平移 ${baseShift} mil`
    };
  }

  // Feedback-guided obstacle-aware escape: evaluate both tracks across multiple escape offsets
  // avoiding all nearbyObstacles and previously failed operations.
  const candidatePlans: Array<{
    moved: LineGeom;
    fixed: LineGeom;
    dx: number;
    dy: number;
    label: string;
  }> = [];

  for (const mult of [1, 1.5, 2.2, 3]) {
    const step = Math.ceil(baseShift * mult);
    if (horizontal) {
      candidatePlans.push(
        { moved: low, fixed: high, dx: 0, dy: -step, label: `避障改向 -Y (${step} mil)` },
        { moved: high, fixed: low, dx: 0, dy: step, label: `避障远移 +Y (${step} mil)` },
        { moved: high, fixed: low, dx: 0, dy: -(currentDist + minCenterDist), label: `跨线反向避让 -Y` },
        { moved: low, fixed: high, dx: 0, dy: currentDist + minCenterDist, label: `跨线反向避让 +Y` }
      );
    } else {
      candidatePlans.push(
        { moved: low, fixed: high, dx: -step, dy: 0, label: `避障改向 -X (${step} mil)` },
        { moved: high, fixed: low, dx: step, dy: 0, label: `避障远移 +X (${step} mil)` },
        { moved: high, fixed: low, dx: -(currentDist + minCenterDist), dy: 0, label: `跨线反向避让 -X` },
        { moved: low, fixed: high, dx: currentDist + minCenterDist, dy: 0, label: `跨线反向避让 +X` }
      );
    }
  }

  for (const cand of candidatePlans) {
    const nsx = cand.moved.startX + cand.dx;
    const nsy = cand.moved.startY + cand.dy;
    const nex = cand.moved.endX + cand.dx;
    const ney = cand.moved.endY + cand.dy;

    const op: PatchOperation = {
      op: 'move_track',
      primitiveId: cand.moved.id,
      startX: nsx,
      startY: nsy,
      endX: nex,
      endY: ney,
      reason: `结合回滚反馈 ${cand.label}: 移动 ${cand.moved.netName || cand.moved.id} 避开邻近障碍物并满足 >= ${required} mil 净距`
    };

    if (wasOperationFailed(op, failedOps)) continue;

    // Must clear partner track
    const partnerCenterDist = segmentToSegmentDistance(
      nsx,
      nsy,
      nex,
      ney,
      cand.fixed.startX,
      cand.fixed.startY,
      cand.fixed.endX,
      cand.fixed.endY
    );
    const partnerClearance = partnerCenterDist - cand.moved.width / 2 - cand.fixed.width / 2;
    if (partnerClearance < required + 2) continue;

    // Must clear every foreign obstacle in neighborhood
    if (
      !segmentSafeAgainstObstacles(
        nsx,
        nsy,
        nex,
        ney,
        cand.moved.width,
        cand.moved.netName,
        item.nearbyObstacles,
        required + 2
      )
    ) {
      continue;
    }

    return op;
  }

  return null;
}

function planTrackToPadClearance(
  item: DrcTicketItem,
  failedOps: PatchOperation[]
): PatchOperation | null {
  const line = extractLine(item, 0);
  const pad = extractPad(item, 1);
  if (!line || !pad) return null;

  const required = item.requiredMil ?? 6;
  const horizontal = Math.abs(line.endY - line.startY) <= Math.abs(line.endX - line.startX);
  const padBox: RectBox = {
    minX: pad.centerX - pad.width / 2,
    minY: pad.centerY - pad.height / 2,
    maxX: pad.centerX + pad.width / 2,
    maxY: pad.centerY + pad.height / 2
  };
  const offsets = [25, -25, 45, -45, 70, -70, 100, -100];

  for (const off of offsets) {
    const dx = horizontal ? 0 : off;
    const dy = horizontal ? off : 0;
    const nsx = line.startX + dx;
    const nsy = line.startY + dy;
    const nex = line.endX + dx;
    const ney = line.endY + dy;

    const op: PatchOperation = {
      op: 'move_track',
      primitiveId: line.id,
      startX: nsx,
      startY: nsy,
      endX: nex,
      endY: ney,
      reason: `移线避开焊盘 ${pad.id}: 偏移 (${dx}, ${dy}) mil`
    };
    if (wasOperationFailed(op, failedOps)) continue;

    const dPad = segmentToBoxDistance(nsx, nsy, nex, ney, padBox) - line.width / 2;
    if (dPad < required + 3) continue;

    if (
      !segmentSafeAgainstObstacles(
        nsx,
        nsy,
        nex,
        ney,
        line.width,
        line.netName,
        item.nearbyObstacles,
        required + 2
      )
    ) {
      continue;
    }

    return op;
  }

  return null;
}

function planUnroutedNet(item: DrcTicketItem): PatchOperation[] {
  const p1 = extractPad(item, 0);
  const p2 = extractPad(item, 1);
  if (!p1 || !p2) return [];

  const netName = item.netName ?? p1.netName;
  const layerId = p1.layerId === 2 ? 2 : 1;
  const width = 10;
  const required = 8;

  const isPathClear = (segments: Array<[number, number, number, number]>) =>
    segments.every(([x1, y1, x2, y2]) =>
      segmentSafeAgainstObstacles(x1, y1, x2, y2, width, netName, item.nearbyObstacles, required)
    );

  // 1. Direct straight line if orthogonal or unobstructed
  const direct: Array<[number, number, number, number]> = [
    [p1.centerX, p1.centerY, p2.centerX, p2.centerY]
  ];
  if ((p1.centerX === p2.centerX || p1.centerY === p2.centerY) && isPathClear(direct)) {
    return [
      {
        op: 'add_track',
        netName,
        layerId,
        startX: p1.centerX,
        startY: p1.centerY,
        endX: p2.centerX,
        endY: p2.centerY,
        width,
        reason: `补全未连线网络 ${netName}: 直连 (${p1.centerX},${p1.centerY}) -> (${p2.centerX},${p2.centerY})`
      }
    ];
  }

  // 2. L-shape Manhattan routes
  const routeA: Array<[number, number, number, number]> = [
    [p1.centerX, p1.centerY, p2.centerX, p1.centerY],
    [p2.centerX, p1.centerY, p2.centerX, p2.centerY]
  ];
  const routeB: Array<[number, number, number, number]> = [
    [p1.centerX, p1.centerY, p1.centerX, p2.centerY],
    [p1.centerX, p2.centerY, p2.centerX, p2.centerY]
  ];

  const candidateRoutes: Array<{ segs: Array<[number, number, number, number]>; label: string }> = [
    { segs: routeA, label: 'Manhattan L-A' },
    { segs: routeB, label: 'Manhattan L-B' }
  ];

  // 3. U-shape detour routes around intervening obstacles
  for (const offset of [60, -60, 100, -100, 140, -140]) {
    const detY = Math.round((p1.centerY + p2.centerY) / 2 + offset);
    candidateRoutes.push({
      segs: [
        [p1.centerX, p1.centerY, p1.centerX, detY],
        [p1.centerX, detY, p2.centerX, detY],
        [p2.centerX, detY, p2.centerX, p2.centerY]
      ],
      label: `U-绕障路由 (Y=${detY})`
    });
  }

  for (const cand of candidateRoutes) {
    const nonZero = cand.segs.filter(([x1, y1, x2, y2]) => Math.hypot(x2 - x1, y2 - y1) >= 1);
    if (nonZero.length > 0 && isPathClear(nonZero)) {
      return nonZero.map(([x1, y1, x2, y2]) => ({
        op: 'add_track',
        netName,
        layerId,
        startX: x1,
        startY: y1,
        endX: x2,
        endY: y2,
        width,
        reason: `补全未连线网络 ${netName} (${cand.label})`
      }));
    }
  }

  // Fallback direct connection
  return [
    {
      op: 'add_track',
      netName,
      layerId,
      startX: p1.centerX,
      startY: p1.centerY,
      endX: p2.centerX,
      endY: p2.centerY,
      width,
      reason: `补全未连线网络 ${netName}`
    }
  ];
}

function planSilkRelocation(
  item: DrcTicketItem,
  claimedBoxes: RectBox[]
): PatchOperation | null {
  const silk = item.involvedPrimitives[0];
  if (!silk || (silk.type !== 'STRING' && silk.type !== 'ATTR')) return null;

  const origX = Number(silk.geometry.x);
  const origY = Number(silk.geometry.y);
  const text = String(silk.geometry.text ?? 'TXT');
  const fontSize = Number(silk.geometry.fontSize ?? 45);

  const obstacleBoxes: RectBox[] = [...claimedBoxes];
  const pad = extractPad(item, 1);
  if (pad) {
    obstacleBoxes.push({
      minX: pad.centerX - pad.width / 2,
      minY: pad.centerY - pad.height / 2,
      maxX: pad.centerX + pad.width / 2,
      maxY: pad.centerY + pad.height / 2
    });
  }
  for (const obs of item.nearbyObstacles) {
    if (obs.type === 'PAD' || obs.type === 'STRING') {
      obstacleBoxes.push(toRectBox(obs.bboxMil));
    }
  }

  const candidateOffsets: Array<[number, number]> = [
    [0, 55],
    [0, -65],
    [60, 55],
    [-60, 55],
    [0, 85],
    [0, -95],
    [85, 0],
    [-95, 0],
    [70, -70],
    [-70, -70],
    [0, 120],
    [0, -125]
  ];

  for (const [dx, dy] of candidateOffsets) {
    const nx = Math.round(origX + dx);
    const ny = Math.round(origY + dy);
    const candBox = getTextBox(nx, ny, text, fontSize);
    const safe = obstacleBoxes.every((b) => boxesDistance(candBox, b) >= 6);
    if (safe) {
      claimedBoxes.push(candBox);
      return {
        op: 'move_silk',
        primitiveId: silk.id,
        targetType: silk.type,
        x: nx,
        y: ny,
        reason: `丝印避让焊盘: 将 "${text}" 移至 (${nx}, ${ny})，与周边焊盘净距 >= 6 mil`
      };
    }
  }

  return null;
}

/**
 * Deterministic zero-API-key strategy repair agent.
 * Uses phased PCB engineering priorities:
 *   Phase 1: Copper DRC (Clearance / Track Width / Unrouted Nets)
 *   Phase 2: Silkscreen DRC (Silk-over-Pad relocation)
 *   Phase 3: SMT Basic Library swap & part consolidation (bounded batches)
 */
export class DeterministicRuleAgent implements RepairAgent {
  readonly agentType = 'rule' as const;
  readonly name = 'DeterministicRuleAgent (Built-in Zero-Key Solver)';
  private readonly maxSmtSwapsPerIter: number;

  constructor(options?: RuleAgentOptions) {
    this.maxSmtSwapsPerIter = options?.maxSmtSwapsPerIter ?? 4;
  }

  async planPatch(ticket: RepairTicket): Promise<PatchPlan> {
    const operations: PatchOperation[] = [];
    const hasRollback = Boolean(ticket.rollbackFeedback);
    const failedOps = ticket.rollbackFeedback?.failedOperations ?? [];

    const copperItems = ticket.drcItems.filter(
      (d) =>
        d.ruleName === 'CLEARANCE' ||
        d.ruleName === 'TRACK_WIDTH' ||
        d.ruleName === 'UNROUTED_NET'
    );
    const silkItems = ticket.drcItems.filter((d) => d.ruleName === 'SILK_OVER_PAD');

    // Phase 1: Copper DRC first
    if (copperItems.length > 0 && ticket.goal !== 'smt') {
      const movedTrackIds = new Set<string>();
      for (const item of copperItems) {
        if (item.ruleName === 'CLEARANCE') {
          const p0 = item.involvedPrimitives[0];
          const p1 = item.involvedPrimitives[1];
          let op: PatchOperation | null = null;
          if (p0?.type === 'LINE' && p1?.type === 'LINE') {
            op = planTrackToTrackClearance(item, hasRollback, failedOps);
          } else if (p0?.type === 'LINE' && p1?.type === 'PAD') {
            op = planTrackToPadClearance(item, failedOps);
          }
          if (op && op.op === 'move_track' && !movedTrackIds.has(op.primitiveId)) {
            movedTrackIds.add(op.primitiveId);
            operations.push(op);
          }
        } else if (item.ruleName === 'TRACK_WIDTH') {
          const line = extractLine(item, 0);
          if (line && !movedTrackIds.has(line.id)) {
            movedTrackIds.add(line.id);
            operations.push({
              op: 'move_track',
              primitiveId: line.id,
              startX: line.startX,
              startY: line.startY,
              endX: line.endX,
              endY: line.endY,
              width: Math.max(8, item.requiredMil ?? 6),
              reason: `加宽过细走线 ${line.id} 至 ${Math.max(8, item.requiredMil ?? 6)} mil`
            });
          }
        } else if (item.ruleName === 'UNROUTED_NET') {
          operations.push(...planUnroutedNet(item));
        }
      }

      if (operations.length > 0) {
        return {
          summary: hasRollback
            ? `结合回滚反馈执行铜皮避障重规划（${operations.length} 项铜皮操作）`
            : `Phase 1 铜皮 DRC 修复（${operations.length} 项间距/飞线操作）`,
          operations,
          agentType: 'rule',
          strategyTag: hasRollback ? 'copper_feedback_escape' : 'copper_local_fix'
        };
      }
    }

    // Phase 2: Silkscreen DRC (once copper is clean)
    if (silkItems.length > 0 && ticket.goal !== 'smt') {
      const movedSilkIds = new Set<string>();
      const claimedBoxes: RectBox[] = [];
      for (const item of silkItems) {
        const silkId = item.involvedPrimitives[0]?.id;
        if (!silkId || movedSilkIds.has(silkId)) continue;
        const op = planSilkRelocation(item, claimedBoxes);
        if (op) {
          movedSilkIds.add(silkId);
          operations.push(op);
        }
      }

      // If there are only a few SMT opportunities left (e.g. incremental case), batch them cleanly in the same phase or next
      if (operations.length > 0) {
        return {
          summary: `Phase 2 丝印压焊盘避让（移动 ${operations.length} 处丝印）`,
          operations,
          agentType: 'rule',
          strategyTag: 'silkscreen_cleanup'
        };
      }
    }

    // Phase 3: SMT Supply-Chain & Landed-Cost Optimization (bounded batch per iteration)
    if (ticket.smtOpportunities.length > 0 && ticket.goal !== 'drc') {
      // Priority: out_of_stock > high_moq_cost > consolidatable_duplicate > extended_part
      const issueWeight: Record<string, number> = {
        out_of_stock: 300,
        high_moq_cost: 200,
        consolidatable_duplicate: 100,
        extended_part: 50
      };
      const sorted = [...ticket.smtOpportunities].sort((a, b) => {
        const scoreA =
          (issueWeight[a.issue] ?? 0) +
          (a.category === 'resistor' || a.category === 'capacitor' ? 20 : 0);
        const scoreB =
          (issueWeight[b.issue] ?? 0) +
          (b.category === 'resistor' || b.category === 'capacitor' ? 20 : 0);
        const saveA = -(a.candidates[0]?.landedCostDeltaCny ?? 0);
        const saveB = -(b.candidates[0]?.landedCostDeltaCny ?? 0);
        return scoreB - scoreA || saveB - saveA || b.designators.length - a.designators.length;
      });

      const batch = sorted.slice(0, this.maxSmtSwapsPerIter);
      for (const opp of batch) {
        const best = opp.candidates[0];
        if (!best) continue;
        operations.push({
          op: 'swap_bom_part',
          designators: opp.designators,
          fromLcscPart: opp.currentLcscPart,
          toLcscPart: best.lcscPart,
          newValue: best.value,
          newMfrPart: best.mfrPart,
          newName: best.mfrPart,
          reason: best.reason
        });
      }

      const hasStockFix = batch.some((o) => o.issue === 'out_of_stock');
      const hasMoqFix = batch.some((o) => o.issue === 'high_moq_cost');
      const label = hasStockFix
        ? 'Phase 3 供应链避缺货/高 MOQ 替换与基础库降本'
        : hasMoqFix
          ? 'Phase 3 高 MOQ 刺客替换与综合到手价寻优'
          : 'Phase 3 SMT 基础库替换与料号合并';

      return {
        summary: `${label}（同步更新 SCH+PCB 共 ${operations.length} 组料号）`,
        operations,
        agentType: 'rule',
        strategyTag: 'smt_supply_optimize'
      };
    }

    return {
      summary: '无待处理修复项',
      operations: [],
      agentType: 'rule',
      strategyTag: 'no_op'
    };
  }
}
