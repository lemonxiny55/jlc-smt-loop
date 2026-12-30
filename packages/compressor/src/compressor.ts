import {
  loadEprj3Project,
  type BasicLibraryPart,
  type BomLineBilling,
  type CheckReport,
  type CompressionMetrics,
  type DrcTicketItem,
  type LoopGoal,
  type ObstacleSnippet,
  type ParsedEprj3Project,
  type PrimitiveSnippet,
  type RepairTicket,
  type RollbackFeedback,
  type SmtOpportunity,
  type SmtOpportunityIssue,
  type SupplyPartRecord
} from '@jlc-smt-loop/core';
import {
  getPadBox,
  getTextBox,
  JLC_BASIC_LIBRARY,
  rankSupplyCandidates
} from '@jlc-smt-loop/checker';

export interface CompressOptions {
  iteration: number;
  goal: LoopGoal;
  neighborhoodRadiusMil?: number;
  rollbackFeedback?: RollbackFeedback;
  catalog?: BasicLibraryPart[];
  supplyRecords?: Map<string, SupplyPartRecord>;
}

/**
 * Deterministic token estimator (approximates cl100k_base / Gemini BPE across JSON + CJK).
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjkChars = 0;
  let asciiChars = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0x4e00 && code <= 0x9fff) {
      cjkChars += 1;
    } else {
      asciiChars += 1;
    }
  }
  return Math.ceil(asciiChars / 3.8 + cjkChars * 1.3);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function lookupPrimitiveSnippet(
  project: ParsedEprj3Project,
  id: string | undefined,
  typeHint: string | undefined
): PrimitiveSnippet | null {
  if (!id) return null;

  const line = project.pcbLines.find((l) => l.id === id);
  if (line) {
    return {
      id: line.id,
      type: 'LINE',
      layerId: line.layerId,
      netName: line.netName || undefined,
      geometry: {
        startX: line.startX,
        startY: line.startY,
        endX: line.endX,
        endY: line.endY,
        width: line.width
      }
    };
  }

  const pad = project.pcbPads.find((p) => p.id === id);
  if (pad) {
    return {
      id: pad.id,
      type: 'PAD',
      layerId: pad.layerId,
      netName: pad.netName || undefined,
      geometry: {
        centerX: pad.centerX,
        centerY: pad.centerY,
        width: pad.width,
        height: pad.height,
        num: pad.num,
        componentRef: pad.componentRef ?? ''
      }
    };
  }

  const str = project.pcbStrings.find((s) => s.id === id);
  if (str) {
    return {
      id: str.id,
      type: 'STRING',
      layerId: str.layerId,
      geometry: {
        x: str.x,
        y: str.y,
        text: str.text,
        fontSize: str.fontSize
      }
    };
  }

  for (const comp of project.pcbComponents) {
    for (const attr of comp.attrs.values()) {
      if (attr.recordId === id) {
        return {
          id: attr.recordId,
          type: 'ATTR',
          layerId: attr.layerId ?? 3,
          geometry: {
            x: attr.x ?? comp.x,
            y: attr.y ?? comp.y,
            text: attr.value,
            fontSize: attr.fontSize ?? 45,
            key: attr.key,
            designator: comp.designator
          }
        };
      }
    }
  }

  if (typeHint === 'COMPONENT') {
    const comp = project.pcbComponents.find((c) => c.componentId === id);
    if (comp) {
      return {
        id: comp.componentId,
        type: 'COMPONENT',
        layerId: comp.layerId,
        geometry: { x: comp.x, y: comp.y, designator: comp.designator }
      };
    }
  }

  return null;
}

function collectNearbyObstacles(
  project: ParsedEprj3Project,
  center: { x: number; y: number },
  radiusMil: number,
  excludeIds: Set<string>,
  targetLayers: number[],
  ruleName: string
): ObstacleSnippet[] {
  const obstacles: ObstacleSnippet[] = [];
  const layerSet = new Set(targetLayers);
  const includeCopper =
    ruleName === 'CLEARANCE' || ruleName === 'UNROUTED_NET' || ruleName === 'SILK_OVER_PAD';

  if (includeCopper) {
    for (const pad of project.pcbPads) {
      if (excludeIds.has(pad.id)) continue;
      if (
        ruleName !== 'SILK_OVER_PAD' &&
        layerSet.size > 0 &&
        !layerSet.has(pad.layerId) &&
        pad.layerId !== 12
      ) {
        continue;
      }
      const dist = Math.hypot(pad.centerX - center.x, pad.centerY - center.y);
      if (dist <= radiusMil) {
        const box = getPadBox(pad);
        obstacles.push({
          id: pad.id,
          type: 'PAD',
          layerId: pad.layerId,
          netName: pad.netName || undefined,
          bboxMil: [round2(box.minX), round2(box.minY), round2(box.maxX), round2(box.maxY)]
        });
      }
    }

    if (ruleName !== 'SILK_OVER_PAD') {
      for (const line of project.pcbLines) {
        if (excludeIds.has(line.id)) continue;
        if (line.layerId !== 1 && line.layerId !== 2) continue;
        if (layerSet.size > 0 && !layerSet.has(line.layerId)) continue;
        const midX = (line.startX + line.endX) / 2;
        const midY = (line.startY + line.endY) / 2;
        const dist = Math.min(
          Math.hypot(midX - center.x, midY - center.y),
          Math.hypot(line.startX - center.x, line.startY - center.y),
          Math.hypot(line.endX - center.x, line.endY - center.y)
        );
        if (dist <= radiusMil) {
          const hw = line.width / 2;
          obstacles.push({
            id: line.id,
            type: 'LINE',
            layerId: line.layerId,
            netName: line.netName || undefined,
            bboxMil: [
              round2(Math.min(line.startX, line.endX) - hw),
              round2(Math.min(line.startY, line.endY) - hw),
              round2(Math.max(line.startX, line.endX) + hw),
              round2(Math.max(line.startY, line.endY) + hw)
            ]
          });
        }
      }
    }
  }

  if (ruleName === 'SILK_OVER_PAD') {
    for (const s of project.pcbStrings) {
      if (excludeIds.has(s.id)) continue;
      if (Math.hypot(s.x - center.x, s.y - center.y) <= radiusMil) {
        const b = getTextBox(s.x, s.y, s.text, s.fontSize);
        obstacles.push({
          id: s.id,
          type: 'STRING',
          layerId: s.layerId,
          bboxMil: [round2(b.minX), round2(b.minY), round2(b.maxX), round2(b.maxY)]
        });
      }
    }
  }

  return obstacles.slice(0, 16);
}

function buildSuggestedActions(ruleName: string): string[] {
  switch (ruleName) {
    case 'CLEARANCE':
      return ['move_track (offset orthogonal to clearance violation, avoiding nearbyObstacles)'];
    case 'UNROUTED_NET':
      return ['add_track (Manhattan/direct copper bridge connecting disconnected pads without crossing foreign nets)'];
    case 'SILK_OVER_PAD':
      return ['move_silk (relocate silkscreen outside all pad keepouts with >= 6 mil margin)'];
    default:
      return ['inspect violation and apply minimal non-regressive patch'];
  }
}

export function compressRepairTicket(
  projectDir: string,
  checkReport: CheckReport,
  options: CompressOptions
): RepairTicket {
  const project = loadEprj3Project(projectDir);
  const radius = options.neighborhoodRadiusMil ?? 180;
  const catalog = options.catalog ?? JLC_BASIC_LIBRARY;

  const drcItems: DrcTicketItem[] = [];
  if (options.goal !== 'smt') {
    for (const v of checkReport.drc.violations) {
      const involved: PrimitiveSnippet[] = [];
      const p1 = lookupPrimitiveSnippet(project, v.obj1, v.obj1Type);
      const p2 = lookupPrimitiveSnippet(project, v.obj2, v.obj2Type);
      if (p1) involved.push(p1);
      if (p2) involved.push(p2);

      const excludeIds = new Set<string>([v.obj1, ...(v.obj2 ? [v.obj2] : [])]);
      const obstacles = collectNearbyObstacles(
        project,
        v.positionMil,
        radius,
        excludeIds,
        v.layerIds,
        v.ruleName
      );

      drcItems.push({
        violationId: v.id,
        ruleName: v.ruleName,
        positionMil: v.positionMil,
        netName: v.netName,
        measuredMil: v.measuredMil,
        requiredMil: v.requiredMil,
        explanation: v.explanation,
        involvedPrimitives: involved,
        nearbyObstacles: obstacles,
        suggestedActions: buildSuggestedActions(v.ruleName)
      });
    }
  }

  const smtOpportunities: SmtOpportunity[] = [];
  if (options.goal !== 'drc') {
    const billingMap = new Map<string, BomLineBilling>(
      (checkReport.smtCost.lineBillings ?? []).map((b) => [`${b.lcscPart}::${b.package}`, b])
    );

    const consolidatableDesignators = new Set<string>();
    for (const grp of checkReport.smtCost.consolidatableGroups) {
      if (grp.currentParts.length > 1) {
        for (const d of grp.designators) consolidatableDesignators.add(d);
      }
    }

    // Group BOM items by (lcscPart, package, value)
    const skuGroups = new Map<string, typeof checkReport.bom>();
    for (const item of checkReport.bom) {
      const key = `${item.lcscPart}::${item.package}::${item.value}`;
      const list = skuGroups.get(key) ?? [];
      list.push(item);
      skuGroups.set(key, list);
    }

    for (const group of skuGroups.values()) {
      const sample = group[0];
      const billing = billingMap.get(`${sample.lcscPart}::${sample.package}`);
      const stockStatus = billing?.stockStatus ?? 'in_stock';
      const requiredQty = billing?.requiredQty ?? group.length * checkReport.smtCost.boardQuantity;
      const currentLandedCostCny =
        billing?.landedCostCny ??
        (sample.libraryType === 'basic' ? 0 : checkReport.smtCost.feederFeePerExtendedCny) +
          requiredQty * sample.unitPriceCny;
      const moqWasteQty = billing?.moqWasteQty ?? 0;

      const isOutOfStock = stockStatus !== 'in_stock';
      const isHighMoq = moqWasteQty >= 20;
      const isExtended = sample.libraryType !== 'basic';

      // Skip already healthy in-stock low-MOQ basic parts
      if (!isOutOfStock && !isHighMoq && !isExtended) continue;

      const candidates = rankSupplyCandidates(sample, {
        requiredQty,
        currentLandedCostCny,
        currentStockStatus: stockStatus,
        pricingTier: checkReport.smtCost.pricingTier,
        supplyRecords: options.supplyRecords,
        catalog
      });

      if (candidates.length === 0) continue;

      // Rational filter: if currently in stock, only propose replacement when total landed cost strictly improves
      const best = candidates[0];
      if (!isOutOfStock && (best.landedCostDeltaCny ?? 0) >= 0) {
        continue;
      }

      const isMerge = group.some((g) => consolidatableDesignators.has(g.designator));
      let issue: SmtOpportunityIssue;
      if (isOutOfStock) {
        issue = 'out_of_stock';
      } else if (isHighMoq && (best.moq ?? 1) < (billing?.moq ?? 1)) {
        issue = 'high_moq_cost';
      } else if (isMerge) {
        issue = 'consolidatable_duplicate';
      } else {
        issue = 'extended_part';
      }

      smtOpportunities.push({
        designators: group.map((g) => g.designator),
        currentLcscPart: sample.lcscPart,
        currentValue: sample.value,
        currentMfrPart: sample.manufacturerPart,
        package: sample.package,
        category: sample.category,
        issue,
        currentStock: billing?.stock ?? sample.stock,
        currentMoq: billing?.moq ?? sample.moq,
        currentRequiredQty: requiredQty,
        currentOrderQty: billing?.orderQty,
        currentLandedCostCny,
        candidates
      });
    }

    const issueRank: Record<SmtOpportunityIssue, number> = {
      out_of_stock: 0,
      high_moq_cost: 1,
      consolidatable_duplicate: 2,
      extended_part: 3
    };
    smtOpportunities.sort(
      (a, b) =>
        issueRank[a.issue] - issueRank[b.issue] ||
        (a.candidates[0]?.landedCostDeltaCny ?? 0) - (b.candidates[0]?.landedCostDeltaCny ?? 0)
    );
  }

  // Compute raw context size (full .eprj3 text files + raw DRC & BOM JSON)
  const rawDrcAndBomJson = JSON.stringify({
    formatValidation: checkReport.formatValidation,
    drc: checkReport.drc,
    bom: checkReport.bom,
    smtCost: checkReport.smtCost
  });
  const rawDrcAndBomBytes = Buffer.byteLength(rawDrcAndBomJson, 'utf8');
  const rawProjectBytes = project.rawProjectBytes;
  const rawTotalBytes = rawProjectBytes + rawDrcAndBomBytes;

  const rawEstimatedTokens =
    Math.ceil(rawProjectBytes / 3.8) + estimateTokens(rawDrcAndBomJson);

  const ticketSkeleton: Omit<RepairTicket, 'compressionMetrics'> = {
    ticketVersion: '1.0',
    projectName: project.projectName,
    iteration: options.iteration,
    goal: options.goal,
    summary: {
      drcErrorCount: checkReport.drc.errorCount,
      extendedUniqueLines: checkReport.smtCost.extendedUniqueLines,
      uniqueBomLines: checkReport.smtCost.uniqueBomLines,
      basicCoverageByPartsPct: checkReport.smtCost.basicCoverageByPartsPct,
      basicCoverageByLinesPct: checkReport.smtCost.basicCoverageByLinesPct,
      extendedFeederFeeCny: checkReport.smtCost.extendedFeederFeeCny,
      outOfStockLines: checkReport.smtCost.outOfStockLines + checkReport.smtCost.lowStockLines,
      totalMoqWasteQty: checkReport.smtCost.totalMoqWasteQty,
      totalLandedCostCny: checkReport.smtCost.totalLandedCostCny,
      boardQuantity: checkReport.smtCost.boardQuantity,
      primarySupplySource: checkReport.supplyInfo?.primarySource ?? checkReport.smtCost.primarySupplySource
    },
    drcItems,
    smtOpportunities,
    ...(options.rollbackFeedback ? { rollbackFeedback: options.rollbackFeedback } : {})
  };

  const ticketJson = JSON.stringify(ticketSkeleton);
  const ticketBytes = Buffer.byteLength(ticketJson, 'utf8');
  const ticketEstimatedTokens = estimateTokens(ticketJson);
  const savedTokens = Math.max(0, rawEstimatedTokens - ticketEstimatedTokens);
  const compressionRatioPct =
    rawEstimatedTokens === 0
      ? 0
      : round2(Math.max(0, (1 - ticketEstimatedTokens / rawEstimatedTokens) * 100));

  const compressionMetrics: CompressionMetrics = {
    rawProjectBytes,
    rawDrcAndBomBytes,
    rawTotalBytes,
    rawEstimatedTokens,
    ticketBytes,
    ticketEstimatedTokens,
    savedTokens,
    compressionRatioPct
  };

  return {
    ...ticketSkeleton,
    compressionMetrics
  };
}
