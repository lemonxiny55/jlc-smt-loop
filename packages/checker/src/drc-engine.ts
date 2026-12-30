import {
  loadEprj3Project,
  type DrcCheckResult,
  type DrcViolation,
  type ParsedEprj3Project,
  type PcbLine,
  type PcbPad,
  type PcbPoint2D,
  type PcbPourRegion,
  type PcbVia
} from '@jlc-smt-loop/core';

export interface DrcRulesConfig {
  minClearanceMil: number;
  minTrackWidthMil: number;
  minEdgeClearanceMil: number;
  silkPadClearanceMil: number;
}

export const DEFAULT_DRC_RULES: DrcRulesConfig = {
  minClearanceMil: 4,
  minTrackWidthMil: 4,
  minEdgeClearanceMil: 10,
  silkPadClearanceMil: 2
};

export interface RectBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

// --- Exact 2D computational geometry helpers (all units in mil) ---

export function pointToSegmentDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) {
    return Math.hypot(px - x1, py - y1);
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

function orientation(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  const v = (by - ay) * (cx - bx) - (bx - ax) * (cy - by);
  if (Math.abs(v) < 1e-9) return 0;
  return v > 0 ? 1 : 2;
}

function onSegment(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): boolean {
  return (
    bx <= Math.max(ax, cx) + 1e-9 &&
    bx >= Math.min(ax, cx) - 1e-9 &&
    by <= Math.max(ay, cy) + 1e-9 &&
    by >= Math.min(ay, cy) - 1e-9
  );
}

export function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const o1 = orientation(ax, ay, bx, by, cx, cy);
  const o2 = orientation(ax, ay, bx, by, dx, dy);
  const o3 = orientation(cx, cy, dx, dy, ax, ay);
  const o4 = orientation(cx, cy, dx, dy, bx, by);

  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(ax, ay, cx, cy, bx, by)) return true;
  if (o2 === 0 && onSegment(ax, ay, dx, dy, bx, by)) return true;
  if (o3 === 0 && onSegment(cx, cy, ax, ay, dx, dy)) return true;
  if (o4 === 0 && onSegment(cx, cy, bx, by, dx, dy)) return true;
  return false;
}

export function segmentToSegmentDistance(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): number {
  if (segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy)) {
    return 0;
  }
  return Math.min(
    pointToSegmentDistance(ax, ay, cx, cy, dx, dy),
    pointToSegmentDistance(bx, by, cx, cy, dx, dy),
    pointToSegmentDistance(cx, cy, ax, ay, bx, by),
    pointToSegmentDistance(dx, dy, ax, ay, bx, by)
  );
}

export function pointInBox(px: number, py: number, box: RectBox): boolean {
  return px >= box.minX && px <= box.maxX && py >= box.minY && py <= box.maxY;
}

/**
 * 2D ray-casting point-in-polygon check with a small boundary tolerance (mil).
 */
export function pointInPolygon(
  px: number,
  py: number,
  polygon: PcbPoint2D[],
  edgeToleranceMil = 1.5
): boolean {
  const n = polygon.length;
  if (n < 3) return false;

  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    if (pointToSegmentDistance(px, py, xi, yi, xj, yj) <= edgeToleranceMil) {
      return true;
    }

    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInPourRegion(
  px: number,
  py: number,
  pour: PcbPourRegion,
  toleranceMil = 1.5
): boolean {
  if (pour.bbox) {
    if (
      px < pour.bbox.minX - toleranceMil ||
      px > pour.bbox.maxX + toleranceMil ||
      py < pour.bbox.minY - toleranceMil ||
      py > pour.bbox.maxY + toleranceMil
    ) {
      return false;
    }
  }
  return pour.polygons.some((poly) => pointInPolygon(px, py, poly, toleranceMil));
}

function padTouchesPour(pad: PcbPad, pour: PcbPourRegion): boolean {
  if (!layersConflict(pad.layerId, pour.layerId)) return false;
  if (pointInPourRegion(pad.centerX, pad.centerY, pour)) return true;
  const box = getPadBox(pad);
  return (
    pointInPourRegion(box.minX, box.minY, pour) ||
    pointInPourRegion(box.maxX, box.minY, pour) ||
    pointInPourRegion(box.maxX, box.maxY, pour) ||
    pointInPourRegion(box.minX, box.maxY, pour)
  );
}

function trackTouchesPour(track: PcbLine, pour: PcbPourRegion): boolean {
  if (!layersConflict(track.layerId, pour.layerId)) return false;
  const tol = track.width / 2 + 1.5;
  return (
    pointInPourRegion(track.startX, track.startY, pour, tol) ||
    pointInPourRegion(track.endX, track.endY, pour, tol) ||
    pointInPourRegion((track.startX + track.endX) / 2, (track.startY + track.endY) / 2, pour, tol)
  );
}

export function segmentToBoxDistance(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  box: RectBox
): number {
  if (pointInBox(x1, y1, box) || pointInBox(x2, y2, box)) {
    return 0;
  }
  const edges: Array<[number, number, number, number]> = [
    [box.minX, box.minY, box.maxX, box.minY],
    [box.maxX, box.minY, box.maxX, box.maxY],
    [box.maxX, box.maxY, box.minX, box.maxY],
    [box.minX, box.maxY, box.minX, box.minY]
  ];
  let best = Infinity;
  for (const [ex1, ey1, ex2, ey2] of edges) {
    const d = segmentToSegmentDistance(x1, y1, x2, y2, ex1, ey1, ex2, ey2);
    if (d < best) best = d;
  }
  return best;
}

export function boxesDistance(a: RectBox, b: RectBox): number {
  const dx = Math.max(0, Math.max(a.minX - b.maxX, b.minX - a.maxX));
  const dy = Math.max(0, Math.max(a.minY - b.maxY, b.minY - a.maxY));
  return Math.hypot(dx, dy);
}

export function getPadBox(pad: PcbPad): RectBox {
  const hw = pad.width / 2;
  const hh = pad.height / 2;
  return {
    minX: pad.centerX - hw,
    minY: pad.centerY - hh,
    maxX: pad.centerX + hw,
    maxY: pad.centerY + hh
  };
}

export function getTextBox(x: number, y: number, text: string, fontSize: number): RectBox {
  const charCount = Math.max(1, text.length);
  const w = charCount * fontSize * 0.62;
  const h = fontSize;
  return {
    minX: x,
    minY: y,
    maxX: x + w,
    maxY: y + h
  };
}

function layersConflict(layerA: number, layerB: number): boolean {
  if (layerA === layerB) return true;
  if (layerA === 12 || layerB === 12) return true;
  return false;
}

function silkMatchesPadLayer(silkLayer: number, padLayer: number): boolean {
  if (padLayer === 12) return true;
  if (silkLayer === 3 && padLayer === 1) return true;
  if (silkLayer === 4 && padLayer === 2) return true;
  return false;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

class UnionFind {
  private readonly parent: number[];
  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, i) => i);
  }
  find(x: number): number {
    while (this.parent[x] !== x) {
      this.parent[x] = this.parent[this.parent[x]];
      x = this.parent[x];
    }
    return x;
  }
  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent[ra] = rb;
  }
}

export function runDeterministicDrcOnProject(
  project: ParsedEprj3Project,
  rulesOverride?: Partial<DrcRulesConfig>
): DrcCheckResult {
  const rules: DrcRulesConfig = {
    minClearanceMil:
      rulesOverride?.minClearanceMil ??
      project.manifest.designRules?.minClearanceMil ??
      project.pcbDeclaredRules?.minClearanceMil ??
      DEFAULT_DRC_RULES.minClearanceMil,
    minTrackWidthMil:
      rulesOverride?.minTrackWidthMil ??
      project.manifest.designRules?.minTrackWidthMil ??
      project.pcbDeclaredRules?.minTrackWidthMil ??
      DEFAULT_DRC_RULES.minTrackWidthMil,
    minEdgeClearanceMil:
      rulesOverride?.minEdgeClearanceMil ??
      project.manifest.designRules?.minEdgeClearanceMil ??
      DEFAULT_DRC_RULES.minEdgeClearanceMil,
    silkPadClearanceMil:
      rulesOverride?.silkPadClearanceMil ??
      project.manifest.designRules?.silkClearanceMil ??
      DEFAULT_DRC_RULES.silkPadClearanceMil
  };

  const violations: DrcViolation[] = [];
  const copperTracks = project.pcbLines.filter((l) => l.layerId === 1 || l.layerId === 2);

  // 1. Track-to-Track clearance (different nets on same copper layer)
  for (let i = 0; i < copperTracks.length; i++) {
    const a = copperTracks[i];
    for (let j = i + 1; j < copperTracks.length; j++) {
      const b = copperTracks[j];
      if (!layersConflict(a.layerId, b.layerId)) continue;
      if (a.netName && b.netName && a.netName === b.netName) continue;

      const centerDist = segmentToSegmentDistance(
        a.startX,
        a.startY,
        a.endX,
        a.endY,
        b.startX,
        b.startY,
        b.endX,
        b.endY
      );
      const edgeClearance = centerDist - a.width / 2 - b.width / 2;
      if (edgeClearance < rules.minClearanceMil - 1e-6) {
        const [id1, id2] = [a.id, b.id].sort();
        const midX = round2((a.startX + a.endX + b.startX + b.endX) / 4);
        const midY = round2((a.startY + a.endY + b.startY + b.endY) / 4);
        violations.push({
          id: `CLEARANCE:LINE:${id1}:LINE:${id2}`,
          ruleName: 'CLEARANCE',
          errorType: 'Track-to-Track Clearance',
          severity: 'error',
          layerIds: [a.layerId],
          positionMil: { x: midX, y: midY },
          obj1: a.id,
          obj1Type: 'LINE',
          obj2: b.id,
          obj2Type: 'LINE',
          netName: `${a.netName || 'NO_NET'} <-> ${b.netName || 'NO_NET'}`,
          measuredMil: round2(edgeClearance),
          requiredMil: rules.minClearanceMil,
          explanation: `走线间距违规: ${a.netName || a.id} 与 ${b.netName || b.id} 净距 ${round2(edgeClearance)} mil < 最小要求 ${rules.minClearanceMil} mil`
        });
      }
    }
  }

  // 2. Track-to-Pad clearance (different nets on conflicting copper layers)
  for (const track of copperTracks) {
    for (const pad of project.pcbPads) {
      if (!layersConflict(track.layerId, pad.layerId)) continue;
      if (track.netName && pad.netName && track.netName === pad.netName) continue;

      const padBox = getPadBox(pad);
      const distToBox = segmentToBoxDistance(
        track.startX,
        track.startY,
        track.endX,
        track.endY,
        padBox
      );
      const edgeClearance = distToBox - track.width / 2;
      if (edgeClearance < rules.minClearanceMil - 1e-6) {
        violations.push({
          id: `CLEARANCE:LINE:${track.id}:PAD:${pad.id}`,
          ruleName: 'CLEARANCE',
          errorType: 'Track-to-Pad Clearance',
          severity: 'error',
          layerIds: [track.layerId],
          positionMil: { x: round2(pad.centerX), y: round2(pad.centerY) },
          obj1: track.id,
          obj1Type: 'LINE',
          obj2: pad.id,
          obj2Type: 'PAD',
          netName: `${track.netName || 'NO_NET'} <-> ${pad.netName || 'NO_NET'}`,
          measuredMil: round2(edgeClearance),
          requiredMil: rules.minClearanceMil,
          explanation: `走线到焊盘间距违规: 走线 ${track.netName || track.id} 与焊盘 ${pad.componentRef ?? pad.id}.${pad.num}(${pad.netName}) 净距 ${round2(edgeClearance)} mil < ${rules.minClearanceMil} mil`
        });
      }
    }
  }

  // 3. Track width check
  for (const track of copperTracks) {
    if (track.width < rules.minTrackWidthMil - 1e-6) {
      violations.push({
        id: `TRACK_WIDTH:LINE:${track.id}`,
        ruleName: 'TRACK_WIDTH',
        errorType: 'Minimum Track Width',
        severity: 'error',
        layerIds: [track.layerId],
        positionMil: {
          x: round2((track.startX + track.endX) / 2),
          y: round2((track.startY + track.endY) / 2)
        },
        obj1: track.id,
        obj1Type: 'LINE',
        netName: track.netName,
        measuredMil: round2(track.width),
        requiredMil: rules.minTrackWidthMil,
        explanation: `线宽不足: 走线 ${track.id}(${track.netName}) 线宽 ${track.width} mil < ${rules.minTrackWidthMil} mil`
      });
    }
  }

  // 4. Unrouted net connectivity check (Union-Find over pads + tracks + copper pours/fills + vias per net)
  const padsByNet = new Map<string, PcbPad[]>();
  for (const pad of project.pcbPads) {
    if (!pad.netName) continue;
    const list = padsByNet.get(pad.netName) ?? [];
    list.push(pad);
    padsByNet.set(pad.netName, list);
  }
  const tracksByNet = new Map<string, PcbLine[]>();
  for (const track of copperTracks) {
    if (!track.netName) continue;
    const list = tracksByNet.get(track.netName) ?? [];
    list.push(track);
    tracksByNet.set(track.netName, list);
  }
  const poursByNet = new Map<string, PcbPourRegion[]>();
  for (const pour of project.pcbPours ?? []) {
    if (!pour.netName) continue;
    if (pour.layerId !== 1 && pour.layerId !== 2 && pour.layerId !== 12) continue;
    const list = poursByNet.get(pour.netName) ?? [];
    list.push(pour);
    poursByNet.set(pour.netName, list);
  }
  const viasByNet = new Map<string, PcbVia[]>();
  for (const via of project.pcbVias ?? []) {
    if (!via.netName) continue;
    const list = viasByNet.get(via.netName) ?? [];
    list.push(via);
    viasByNet.set(via.netName, list);
  }

  for (const [netName, netPads] of padsByNet.entries()) {
    if (netPads.length < 2) continue;
    const netTracks = tracksByNet.get(netName) ?? [];
    const netPours = poursByNet.get(netName) ?? [];
    const netVias = viasByNet.get(netName) ?? [];

    const trackOffset = netPads.length;
    const pourOffset = trackOffset + netTracks.length;
    const viaOffset = pourOffset + netPours.length;
    const totalNodes = viaOffset + netVias.length;
    const uf = new UnionFind(totalNodes);

    // Connect pad i to track t if track touches/enters pad box (with half track width)
    for (let pi = 0; pi < netPads.length; pi++) {
      const p = netPads[pi];
      const box = getPadBox(p);
      for (let ti = 0; ti < netTracks.length; ti++) {
        const tr = netTracks[ti];
        if (!layersConflict(p.layerId, tr.layerId)) continue;
        const d = segmentToBoxDistance(tr.startX, tr.startY, tr.endX, tr.endY, box);
        if (d <= tr.width / 2 + 1.5) {
          uf.union(pi, trackOffset + ti);
        }
      }
      // Connect pad i to same-net copper pour/fill if pad lands inside pour on a conflicting copper layer
      for (let ri = 0; ri < netPours.length; ri++) {
        if (padTouchesPour(p, netPours[ri])) {
          uf.union(pi, pourOffset + ri);
        }
      }
      // Connect pad i to same-net through-hole via
      for (let vi = 0; vi < netVias.length; vi++) {
        const via = netVias[vi];
        const viaR = via.viaDiameter / 2 + 1.5;
        const dx = Math.max(0, Math.max(box.minX - via.centerX, via.centerX - box.maxX));
        const dy = Math.max(0, Math.max(box.minY - via.centerY, via.centerY - box.maxY));
        if (Math.hypot(dx, dy) <= viaR) {
          uf.union(pi, viaOffset + vi);
        }
      }
    }

    // Connect track t1 to track t2 if same layer and touching
    for (let t1 = 0; t1 < netTracks.length; t1++) {
      const a = netTracks[t1];
      for (let t2 = t1 + 1; t2 < netTracks.length; t2++) {
        const b = netTracks[t2];
        if (!layersConflict(a.layerId, b.layerId)) continue;
        const d = segmentToSegmentDistance(
          a.startX,
          a.startY,
          a.endX,
          a.endY,
          b.startX,
          b.startY,
          b.endX,
          b.endY
        );
        if (d <= (a.width + b.width) / 2 + 1.5) {
          uf.union(trackOffset + t1, trackOffset + t2);
        }
      }
      // Connect track to same-net pour/fill on conflicting copper layer
      for (let ri = 0; ri < netPours.length; ri++) {
        if (trackTouchesPour(a, netPours[ri])) {
          uf.union(trackOffset + t1, pourOffset + ri);
        }
      }
      // Connect track to same-net via (vias bridge Top and Bottom layers)
      for (let vi = 0; vi < netVias.length; vi++) {
        const via = netVias[vi];
        const d = pointToSegmentDistance(
          via.centerX,
          via.centerY,
          a.startX,
          a.startY,
          a.endX,
          a.endY
        );
        if (d <= via.viaDiameter / 2 + a.width / 2 + 1.5) {
          uf.union(trackOffset + t1, viaOffset + vi);
        }
      }
    }

    // Connect vias to same-net pours (bridges Top & Bottom pours cleanly!)
    for (let vi = 0; vi < netVias.length; vi++) {
      const via = netVias[vi];
      const tol = via.viaDiameter / 2 + 1.5;
      for (let ri = 0; ri < netPours.length; ri++) {
        if (pointInPourRegion(via.centerX, via.centerY, netPours[ri], tol)) {
          uf.union(viaOffset + vi, pourOffset + ri);
        }
      }
    }

    // Group pads by connected component
    const compGroups = new Map<number, PcbPad[]>();
    for (let pi = 0; pi < netPads.length; pi++) {
      const root = uf.find(pi);
      const grp = compGroups.get(root) ?? [];
      grp.push(netPads[pi]);
      compGroups.set(root, grp);
    }

    if (compGroups.size > 1) {
      const groups = Array.from(compGroups.values());
      // Find closest pair between component 0 and each disconnected component
      for (let gi = 1; gi < groups.length; gi++) {
        let bestPair: [PcbPad, PcbPad] = [groups[0][0], groups[gi][0]];
        let bestDist = Infinity;
        for (const pa of groups[0]) {
          for (const pb of groups[gi]) {
            const d = Math.hypot(pa.centerX - pb.centerX, pa.centerY - pb.centerY);
            if (d < bestDist) {
              bestDist = d;
              bestPair = [pa, pb];
            }
          }
        }
        const [p1, p2] = bestPair;
        const [id1, id2] = [p1.id, p2.id].sort();
        violations.push({
          id: `UNROUTED_NET:${netName}:${id1}:${id2}`,
          ruleName: 'UNROUTED_NET',
          errorType: 'Unrouted Net (Open Ratline)',
          severity: 'error',
          layerIds: [p1.layerId],
          positionMil: {
            x: round2((p1.centerX + p2.centerX) / 2),
            y: round2((p1.centerY + p2.centerY) / 2)
          },
          obj1: p1.id,
          obj1Type: 'PAD',
          obj2: p2.id,
          obj2Type: 'PAD',
          netName,
          measuredMil: round2(bestDist),
          requiredMil: 0,
          explanation: `未连线飞线: 网络 ${netName} 焊盘 ${p1.componentRef ?? p1.id}.${p1.num} 与 ${p2.componentRef ?? p2.id}.${p2.num} 未导通（直线距离 ${round2(bestDist)} mil）`
        });
      }
    }
  }

  // 5. Silkscreen over Pad overlap (checks both STRING and visible Designator ATTR on layer 3/4)
  const silkItems: Array<{
    id: string;
    type: 'STRING' | 'ATTR';
    layerId: number;
    text: string;
    box: RectBox;
  }> = [];

  for (const str of project.pcbStrings) {
    if (str.layerId === 3 || str.layerId === 4) {
      silkItems.push({
        id: str.id,
        type: 'STRING',
        layerId: str.layerId,
        text: str.text,
        box: getTextBox(str.x, str.y, str.text, str.fontSize)
      });
    }
  }

  for (const comp of project.pcbComponents) {
    const desAttr = comp.attrs.get('Designator');
    if (
      desAttr &&
      desAttr.valueVisible &&
      desAttr.x !== null &&
      desAttr.y !== null &&
      (desAttr.layerId === 3 || desAttr.layerId === 4)
    ) {
      silkItems.push({
        id: desAttr.recordId,
        type: 'ATTR',
        layerId: desAttr.layerId,
        text: desAttr.value,
        box: getTextBox(desAttr.x, desAttr.y, desAttr.value, desAttr.fontSize ?? 45)
      });
    }
  }

  for (const silk of silkItems) {
    for (const pad of project.pcbPads) {
      if (!silkMatchesPadLayer(silk.layerId, pad.layerId)) continue;
      const padBox = getPadBox(pad);
      const dist = boxesDistance(silk.box, padBox);
      if (dist < rules.silkPadClearanceMil - 1e-6) {
        violations.push({
          id: `SILK_OVER_PAD:${silk.type}:${silk.id}:PAD:${pad.id}`,
          ruleName: 'SILK_OVER_PAD',
          errorType: 'Silkscreen Over Pad',
          severity: 'error',
          layerIds: [silk.layerId, pad.layerId],
          positionMil: { x: round2(pad.centerX), y: round2(pad.centerY) },
          obj1: silk.id,
          obj1Type: silk.type,
          obj2: pad.id,
          obj2Type: 'PAD',
          netName: pad.netName || undefined,
          measuredMil: round2(dist),
          requiredMil: rules.silkPadClearanceMil,
          explanation: `丝印压焊盘: 丝印 "${silk.text}"(${silk.id}) 与焊盘 ${pad.componentRef ?? pad.id}.${pad.num} 间距 ${round2(dist)} mil < ${rules.silkPadClearanceMil} mil`
        });
      }
    }
  }

  // 6. Duplicate designator check (ERC)
  const seenDesignators = new Map<string, string>();
  for (const comp of project.pcbComponents) {
    const existing = seenDesignators.get(comp.designator);
    if (existing) {
      violations.push({
        id: `REPEATREFDES:${comp.designator}:${comp.componentId}`,
        ruleName: 'REPEATREFDES',
        errorType: 'Duplicate Designator',
        severity: 'error',
        layerIds: [comp.layerId],
        positionMil: { x: round2(comp.x), y: round2(comp.y) },
        obj1: comp.componentId,
        obj1Type: 'COMPONENT',
        obj2: existing,
        obj2Type: 'COMPONENT',
        explanation: `位号重复: ${comp.designator} 在多个器件上重复出现`
      });
    } else {
      seenDesignators.set(comp.designator, comp.componentId);
    }
  }

  // Sort deterministically
  violations.sort((a, b) => a.id.localeCompare(b.id));

  const groupMap = new Map<string, number>();
  for (const v of violations) {
    groupMap.set(v.ruleName, (groupMap.get(v.ruleName) ?? 0) + 1);
  }
  const groups = Array.from(groupMap.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const errorCount = violations.filter((v) => v.severity === 'error' || v.severity === 'fatalError').length;
  const warnCount = violations.filter((v) => v.severity === 'warn').length;

  return {
    state: errorCount === 0 ? 'passed' : 'failed',
    totalCount: violations.length,
    errorCount,
    warnCount,
    failedItems: 0,
    violations,
    groups,
    checkedAt: Date.now()
  };
}

export function runDeterministicDrc(
  projectDir: string,
  rulesOverride?: Partial<DrcRulesConfig>
): DrcCheckResult {
  const project = loadEprj3Project(projectDir);
  return runDeterministicDrcOnProject(project, rulesOverride);
}
