import {
  loadEprj3Project,
  type BasicLibraryPart,
  type BomItem,
  type BomLineBilling,
  type ConsolidationGroup,
  type ParsedEprj3Project,
  type PartCategory,
  type PriceTier,
  type PricingTier,
  type SmtCandidate,
  type SmtCostSummary,
  type StockStatus,
  type StockViolation,
  type SupplyMode,
  type SupplyPartRecord,
  type SupplySourceLabel
} from '@jlc-smt-loop/core';
import {
  findBasicCandidates,
  inferCategory,
  JLC_BASIC_LIBRARY,
  lookupBasicPartByLcsc,
  normalizePackage
} from './catalog/basic-library.js';
import {
  buildDefaultOfflineSupplyProfile,
  OFFLINE_EXTENDED_PROFILES
} from './supply-chain.js';

export interface PricingRule {
  feederFeePerExtendedCny: number;
  feederFeePerBasicCny: number;
  usdRate: number;
}

export const PRICING_RULES: Record<PricingTier, PricingRule> = {
  economic: {
    feederFeePerExtendedCny: 20,
    feederFeePerBasicCny: 0,
    usdRate: 7.2
  },
  standard: {
    feederFeePerExtendedCny: 8,
    feederFeePerBasicCny: 8,
    usdRate: 7.2
  },
  private_reel: {
    feederFeePerExtendedCny: 5,
    feederFeePerBasicCny: 0,
    usdRate: 7.2
  }
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function isPassiveCategory(category: PartCategory): boolean {
  return category === 'resistor' || category === 'capacitor' || category === 'led';
}

function estimateExtendedUnitPrice(category: BomItem['category']): number {
  switch (category) {
    case 'resistor':
      return 0.015;
    case 'capacitor':
      return 0.04;
    case 'led':
      return 0.09;
    case 'diode':
      return 0.16;
    case 'mosfet':
      return 0.25;
    case 'ldo':
      return 0.45;
    case 'ic':
      return 3.5;
    case 'connector':
      return 1.2;
    default:
      return 0.3;
  }
}

/**
 * Computes actual order quantity enforcing MOQ and minimum packaging increment (`stepQty`).
 */
export function computeOrderQuantity(requiredQty: number, moq: number, stepQty: number): number {
  const req = Math.max(1, Math.ceil(requiredQty));
  const base = Math.max(req, Math.max(1, Math.ceil(moq)));
  const step = Math.max(1, Math.ceil(stepQty));
  return Math.ceil(base / step) * step;
}

/**
 * Matches the tier unit price for `orderQty` from sorted `priceTiers`.
 */
export function resolveTierUnitPrice(
  orderQty: number,
  priceTiers: PriceTier[] | undefined,
  fallbackUnitPriceCny: number
): number {
  if (!priceTiers || priceTiers.length === 0) {
    return round4(fallbackUnitPriceCny);
  }
  const sorted = [...priceTiers].sort((a, b) => a.minQty - b.minQty);
  let chosen = sorted[0].unitPriceCny;
  for (const tier of sorted) {
    if (orderQty >= tier.minQty) {
      chosen = tier.unitPriceCny;
    } else {
      break;
    }
  }
  return round4(chosen);
}

export function classifyStockStatus(stock: number, requiredQty: number): StockStatus {
  if (stock <= 0) return 'out_of_stock';
  if (stock < requiredQty) return 'low_stock';
  return 'in_stock';
}

export function extractBomFromProject(
  project: ParsedEprj3Project,
  catalog: BasicLibraryPart[] = JLC_BASIC_LIBRARY
): BomItem[] {
  const schByDesignator = new Map(project.schComponents.map((c) => [c.designator, c]));
  const items: BomItem[] = [];

  for (const comp of project.pcbComponents) {
    if (!comp.addIntoBom) continue;
    const schComp = schByDesignator.get(comp.designator);
    const lcscPart = comp.lcscPart.trim().toUpperCase();
    const basicMatch = lcscPart ? lookupBasicPartByLcsc(lcscPart, catalog) : undefined;
    const category = basicMatch?.category ?? inferCategory(comp.designator, comp.value, comp.name);
    const pkg = normalizePackage(comp.packageName || basicMatch?.package || 'UNKNOWN');

    const schPcbSynced = schComp
      ? schComp.lcscPart.trim().toUpperCase() === lcscPart &&
        schComp.value.trim() === comp.value.trim()
      : false;

    const jlcClassLower = (comp.jlcpcbPartClass ?? '').toLowerCase();
    let libraryType: BomItem['libraryType'];
    if (comp.hasInstanceLcscOverride && basicMatch) {
      libraryType = 'basic';
    } else if (jlcClassLower.includes('basic')) {
      libraryType = 'basic';
    } else if (jlcClassLower.includes('extended')) {
      libraryType = 'extended';
    } else if (basicMatch) {
      libraryType = 'basic';
    } else if (lcscPart) {
      libraryType = 'extended';
    } else {
      libraryType = 'unknown';
    }

    items.push({
      designator: comp.designator,
      componentId: comp.componentId,
      schComponentId: schComp?.componentId,
      uniqueId: comp.uniqueId,
      name: comp.name || comp.manufacturerPart || comp.value,
      value: comp.value,
      package: pkg,
      lcscPart: lcscPart || 'UNASSIGNED',
      manufacturerPart: comp.manufacturerPart || comp.name,
      libraryType,
      category,
      tolerance: basicMatch?.tolerance,
      voltageRating: basicMatch?.voltageRating,
      unitPriceCny: basicMatch ? basicMatch.unitPriceCny : estimateExtendedUnitPrice(category),
      addIntoBom: comp.addIntoBom,
      schPcbSynced
    });
  }

  return items;
}

export function extractBomFromDir(
  projectDir: string,
  catalog: BasicLibraryPart[] = JLC_BASIC_LIBRARY
): BomItem[] {
  return extractBomFromProject(loadEprj3Project(projectDir), catalog);
}

/**
 * Enriches extracted BomItems with resolved SupplyPartRecord metadata (stock, MOQ, stepQty, priceTiers, live libraryType).
 */
export function enrichBomWithSupply(
  bom: BomItem[],
  supplyRecords: Map<string, SupplyPartRecord>,
  catalog: BasicLibraryPart[] = JLC_BASIC_LIBRARY
): BomItem[] {
  return bom.map((item) => {
    const code = item.lcscPart.trim().toUpperCase();
    const rec = supplyRecords.get(code);
    if (!rec) {
      const basic = lookupBasicPartByLcsc(code, catalog);
      if (basic) {
        const prof = buildDefaultOfflineSupplyProfile(basic);
        return {
          ...item,
          stock: prof.stock,
          moq: prof.moq,
          stepQty: prof.stepQty,
          attritionQty: prof.attritionQty,
          priceTiers: prof.priceTiers,
          supplySource: 'Offline Catalog'
        };
      }
      const extRef = OFFLINE_EXTENDED_PROFILES[code];
      if (extRef) {
        return {
          ...item,
          libraryType: extRef.libraryType,
          stock: extRef.stock,
          moq: extRef.moq,
          stepQty: extRef.stepQty,
          attritionQty: extRef.attritionQty,
          priceTiers: extRef.priceTiers,
          unitPriceCny: extRef.priceTiers[0]?.unitPriceCny ?? item.unitPriceCny,
          supplySource: 'Offline Catalog'
        };
      }
      const passive = isPassiveCategory(item.category);
      return {
        ...item,
        stock: item.stock ?? 50_000,
        moq: item.moq ?? (passive ? 20 : 1),
        stepQty: item.stepQty ?? (passive ? 10 : 1),
        attritionQty: item.attritionQty ?? (passive ? 5 : 0),
        priceTiers: item.priceTiers ?? [{ minQty: 1, unitPriceCny: item.unitPriceCny }],
        supplySource: item.supplySource ?? 'Offline Catalog'
      };
    }

    const updatedLibType =
      rec.libraryType !== 'unknown' ? rec.libraryType : item.libraryType;
    const tier0Price = rec.priceTiers[0]?.unitPriceCny ?? item.unitPriceCny;

    return {
      ...item,
      libraryType: updatedLibType,
      stock: rec.stock,
      moq: rec.moq,
      stepQty: rec.stepQty,
      attritionQty: rec.attritionQty ?? item.attritionQty,
      priceTiers: rec.priceTiers.length > 0 ? rec.priceTiers : item.priceTiers,
      unitPriceCny: tier0Price,
      supplySource: rec.source
    };
  });
}

export interface RankCandidatesOptions {
  requiredQty: number;
  currentLandedCostCny: number;
  currentStockStatus?: StockStatus;
  pricingTier?: PricingTier;
  supplyRecords?: Map<string, SupplyPartRecord>;
  extraSupplyCandidates?: SupplyPartRecord[];
  catalog?: BasicLibraryPart[];
}

/**
 * Evaluates and ranks replacement candidates using rational landed-cost optimization:
 *   1. Hard Stock Gate: eliminates any candidate with stock <= 0 or stock < requiredQty
 *   2. Electrical / Package compatibility (score >= 80)
 *   3. Lowest Total Landed Cost (`orderQty * tierUnitPrice + feederFee`) — allows a low-MOQ
 *      extended part to rationally beat a high-MOQ basic part when total landed cost is lower!
 */
export function rankSupplyCandidates(
  item: Pick<
    BomItem,
    'category' | 'package' | 'value' | 'manufacturerPart' | 'name' | 'lcscPart' | 'libraryType'
  >,
  options: RankCandidatesOptions
): SmtCandidate[] {
  const pricingTier = options.pricingTier ?? 'economic';
  const rule = PRICING_RULES[pricingTier];
  const catalog = options.catalog ?? JLC_BASIC_LIBRARY;
  const supplyRecords = options.supplyRecords ?? new Map<string, SupplyPartRecord>();
  const currentCode = item.lcscPart.trim().toUpperCase();

  // Start with catalog matches
  const baseMatches = findBasicCandidates(item, rule.feederFeePerExtendedCny, catalog);
  const candidatePool = new Map<
    string,
    {
      lcscPart: string;
      mfrPart: string;
      value: string;
      package: string;
      libraryType: 'basic' | 'extended' | 'unknown';
      matchScore: number;
      baseReason: string;
      fallbackPriceCny: number;
    }
  >();

  for (const m of baseMatches) {
    const code = m.lcscPart.toUpperCase();
    if (code === currentCode) continue;
    candidatePool.set(code, {
      lcscPart: code,
      mfrPart: m.mfrPart,
      value: m.value,
      package: m.package,
      libraryType: 'basic',
      matchScore: m.matchScore,
      baseReason: m.reason,
      fallbackPriceCny: m.unitPriceCny
    });
  }

  // Merge extra supply candidates (e.g. live search results or low-MOQ extended alternatives)
  for (const rec of options.extraSupplyCandidates ?? []) {
    const code = rec.lcscPart.trim().toUpperCase();
    if (!code || code === currentCode || candidatePool.has(code)) continue;
    if (rec.package && normalizePackage(rec.package) !== normalizePackage(item.package)) continue;
    candidatePool.set(code, {
      lcscPart: code,
      mfrPart: rec.mfrPart ?? code,
      value: item.value,
      package: normalizePackage(rec.package || item.package),
      libraryType: rec.libraryType,
      matchScore: 95,
      baseReason:
        rec.libraryType === 'basic'
          ? `在线检索匹配有货基础库 (${rec.mfrPart ?? code})`
          : `在线检索低 MOQ 有货替代 (${rec.mfrPart ?? code})`,
      fallbackPriceCny: rec.priceTiers[0]?.unitPriceCny ?? estimateExtendedUnitPrice(item.category)
    });
  }

  const evaluated: SmtCandidate[] = [];
  for (const cand of candidatePool.values()) {
    const liveOrCached =
      supplyRecords.get(cand.lcscPart) ??
      options.extraSupplyCandidates?.find((r) => r.lcscPart.toUpperCase() === cand.lcscPart);
    const basicPart = lookupBasicPartByLcsc(cand.lcscPart, catalog);
    const profile: SupplyPartRecord =
      liveOrCached ??
      (basicPart
        ? buildDefaultOfflineSupplyProfile(basicPart)
        : {
            lcscPart: cand.lcscPart,
            mfrPart: cand.mfrPart,
            package: cand.package,
            libraryType: cand.libraryType,
            stock: 50_000,
            moq: 1,
            stepQty: 1,
            priceTiers: [{ minQty: 1, unitPriceCny: cand.fallbackPriceCny }],
            source: 'Offline Catalog',
            providerName: 'fallback',
            fetchedAt: 0
          });

    // HARD STOCK GATE: disqualify out-of-stock or insufficient-stock candidates
    if (profile.stock <= 0 || profile.stock < options.requiredQty) {
      continue;
    }

    const effLibType =
      profile.libraryType !== 'unknown' ? profile.libraryType : cand.libraryType;
    const orderQty = computeOrderQuantity(options.requiredQty, profile.moq, profile.stepQty);
    const tierUnitPriceCny = resolveTierUnitPrice(
      orderQty,
      profile.priceTiers,
      cand.fallbackPriceCny
    );
    const materialCostCny = round2(orderQty * tierUnitPriceCny);
    const feederFeeCny =
      effLibType === 'basic' ? rule.feederFeePerBasicCny : rule.feederFeePerExtendedCny;
    const landedCostCny = round2(materialCostCny + feederFeeCny);
    const landedCostDeltaCny = round2(landedCostCny - options.currentLandedCostCny);
    const currentFeeder =
      item.libraryType === 'basic' ? rule.feederFeePerBasicCny : rule.feederFeePerExtendedCny;
    const feeDeltaCny = round2(feederFeeCny - currentFeeder);

    const stockNote = `库存 ${profile.stock.toLocaleString('en-US')} | MOQ ${profile.moq} | 买 ${orderQty} 颗到手 ¥${landedCostCny.toFixed(2)}`;
    const reason =
      options.currentStockStatus && options.currentStockStatus !== 'in_stock'
        ? `缺货替代 (${cand.baseReason}; ${stockNote})`
        : landedCostDeltaCny < 0
          ? `${cand.baseReason}（综合到手价省 ¥${Math.abs(landedCostDeltaCny).toFixed(2)}; ${stockNote}）`
          : `${cand.baseReason}（${stockNote}）`;

    evaluated.push({
      lcscPart: cand.lcscPart,
      mfrPart: cand.mfrPart,
      value: cand.value,
      package: cand.package,
      libraryType: effLibType,
      unitPriceCny: tierUnitPriceCny,
      feeDeltaCny,
      matchScore: cand.matchScore,
      reason,
      stock: profile.stock,
      moq: profile.moq,
      stepQty: profile.stepQty,
      orderQty,
      tierUnitPriceCny,
      materialCostCny,
      feederFeeCny,
      landedCostCny,
      landedCostDeltaCny,
      supplySource: profile.source
    });
  }

  // Sort: In-stock guaranteed -> Lowest total landed cost (breaking near-ties <= ¥0.20 by higher matchScore)
  evaluated.sort((a, b) => {
    const costA = a.landedCostCny ?? Infinity;
    const costB = b.landedCostCny ?? Infinity;
    if (Math.abs(costA - costB) > 0.2) {
      return costA - costB;
    }
    return b.matchScore - a.matchScore || costA - costB;
  });

  return evaluated.slice(0, 5);
}

export interface CalculateSmtCostOptions {
  pricingTier?: PricingTier;
  boardQuantity?: number;
  passiveAttritionQty?: number;
  supplyMode?: SupplyMode;
  supplyRecords?: Map<string, SupplyPartRecord>;
  catalog?: BasicLibraryPart[];
}

export function calculateSmtCost(
  bom: BomItem[],
  options?: CalculateSmtCostOptions
): SmtCostSummary {
  const pricingTier: PricingTier = options?.pricingTier ?? 'economic';
  const boardQuantity = Math.max(1, options?.boardQuantity ?? 5);
  const catalog = options?.catalog ?? JLC_BASIC_LIBRARY;
  const supplyMode: SupplyMode = options?.supplyMode ?? 'offline';
  const supplyRecords = options?.supplyRecords ?? new Map<string, SupplyPartRecord>();
  const rule = PRICING_RULES[pricingTier];

  const enrichedBom = enrichBomWithSupply(
    bom.filter((b) => b.addIntoBom),
    supplyRecords,
    catalog
  );
  const totalPartsCount = enrichedBom.length;

  const byPart = new Map<string, BomItem[]>();
  for (const item of enrichedBom) {
    const key = `${item.lcscPart}::${item.package}`;
    const arr = byPart.get(key) ?? [];
    arr.push(item);
    byPart.set(key, arr);
  }

  let basicPartsCount = 0;
  let extendedPartsCount = 0;
  let estimatedBomPerBoardCny = 0;

  for (const item of enrichedBom) {
    estimatedBomPerBoardCny += item.unitPriceCny;
    if (item.libraryType === 'basic') {
      basicPartsCount += 1;
    } else {
      extendedPartsCount += 1;
    }
  }

  let basicUniqueLines = 0;
  let extendedUniqueLines = 0;
  let totalMaterialCostCny = 0;
  let totalRequiredQty = 0;
  let totalOrderQty = 0;
  let totalMoqWasteQty = 0;
  let outOfStockLines = 0;
  let lowStockLines = 0;
  const outOfStockDesignators: string[] = [];
  const lineBillings: BomLineBilling[] = [];
  const stockViolations: StockViolation[] = [];
  const sourcesSeen = new Set<SupplySourceLabel>();

  for (const group of byPart.values()) {
    const sample = group[0];
    const isBasic = sample.libraryType === 'basic';
    if (isBasic) basicUniqueLines += 1;
    else extendedUniqueLines += 1;

    const qtyPerBoard = group.length;
    const defaultAttr = isPassiveCategory(sample.category)
      ? (options?.passiveAttritionQty ?? sample.attritionQty ?? 5)
      : (sample.attritionQty ?? 0);
    const attritionQty = Math.max(0, defaultAttr);
    const requiredQty = qtyPerBoard * boardQuantity + attritionQty;

    const stock = sample.stock ?? 50_000;
    const moq = Math.max(1, sample.moq ?? 1);
    const stepQty = Math.max(1, sample.stepQty ?? 1);
    const stockStatus = classifyStockStatus(stock, requiredQty);
    const orderQty = computeOrderQuantity(requiredQty, moq, stepQty);
    const moqWasteQty = Math.max(0, orderQty - requiredQty);
    const tierUnitPriceCny = resolveTierUnitPrice(
      orderQty,
      sample.priceTiers,
      sample.unitPriceCny
    );
    const materialCostCny = round2(orderQty * tierUnitPriceCny);
    const feederFeeCny = isBasic ? rule.feederFeePerBasicCny : rule.feederFeePerExtendedCny;
    const landedCostCny = round2(materialCostCny + feederFeeCny);
    const supplySource: SupplySourceLabel = sample.supplySource ?? 'Offline Catalog';
    sourcesSeen.add(supplySource);

    totalMaterialCostCny += materialCostCny;
    totalRequiredQty += requiredQty;
    totalOrderQty += orderQty;
    totalMoqWasteQty += moqWasteQty;

    const designators = group.map((g) => g.designator);
    if (stockStatus === 'out_of_stock') {
      outOfStockLines += 1;
      outOfStockDesignators.push(...designators);
      stockViolations.push({
        lcscPart: sample.lcscPart,
        designators,
        stock,
        requiredQty,
        severity: 'OUT_OF_STOCK',
        message: `缺货违规: [${designators.join(',')}] (${sample.lcscPart}) 当前库存 0 < 需求 ${requiredQty} 颗，无法贴片`
      });
    } else if (stockStatus === 'low_stock') {
      lowStockLines += 1;
      outOfStockDesignators.push(...designators);
      stockViolations.push({
        lcscPart: sample.lcscPart,
        designators,
        stock,
        requiredQty,
        severity: 'LOW_STOCK',
        message: `库存不足: [${designators.join(',')}] (${sample.lcscPart}) 当前库存 ${stock} < 需求 ${requiredQty} 颗`
      });
    }

    lineBillings.push({
      lcscPart: sample.lcscPart,
      designators,
      package: sample.package,
      value: sample.value,
      manufacturerPart: sample.manufacturerPart,
      category: sample.category,
      libraryType: sample.libraryType,
      stock,
      stockStatus,
      moq,
      stepQty,
      qtyPerBoard,
      attritionQty,
      requiredQty,
      orderQty,
      moqWasteQty,
      tierUnitPriceCny,
      materialCostCny,
      feederFeeCny,
      landedCostCny,
      supplySource
    });
  }

  lineBillings.sort((a, b) => {
    const stockRank = (s: StockStatus) => (s === 'out_of_stock' ? 0 : s === 'low_stock' ? 1 : 2);
    return stockRank(a.stockStatus) - stockRank(b.stockStatus) || b.landedCostCny - a.landedCostCny;
  });

  const uniqueBomLines = basicUniqueLines + extendedUniqueLines;
  const extendedFeederFeeCny = round2(extendedUniqueLines * rule.feederFeePerExtendedCny);
  const basicFeederFeeCny = round2(basicUniqueLines * rule.feederFeePerBasicCny);
  const totalFeederFeeCny = round2(extendedFeederFeeCny + basicFeederFeeCny);
  totalMaterialCostCny = round2(totalMaterialCostCny);
  const totalLandedCostCny = round2(totalFeederFeeCny + totalMaterialCostCny);

  // Detect consolidation & landed-cost optimization groups
  const billingByPartPkg = new Map<string, BomLineBilling>(
    lineBillings.map((b) => [`${b.lcscPart}::${b.package}`, b])
  );
  const proposedBuckets = new Map<
    string,
    {
      recommended: BasicLibraryPart;
      items: BomItem[];
      reasons: Set<string>;
      savedLandedCny: number;
    }
  >();

  for (const group of byPart.values()) {
    const sample = group[0];
    const billing = billingByPartPkg.get(`${sample.lcscPart}::${sample.package}`);
    if (!billing) continue;

    const needsOptimization =
      billing.stockStatus !== 'in_stock' ||
      billing.libraryType !== 'basic' ||
      billing.moqWasteQty >= 20;

    if (!needsOptimization) {
      const exact = lookupBasicPartByLcsc(sample.lcscPart, catalog);
      if (exact) {
        const bucket = proposedBuckets.get(exact.lcscPart) ?? {
          recommended: exact,
          items: [],
          reasons: new Set<string>(),
          savedLandedCny: 0
        };
        bucket.items.push(...group);
        proposedBuckets.set(exact.lcscPart, bucket);
      }
      continue;
    }

    const candidates = rankSupplyCandidates(sample, {
      requiredQty: billing.requiredQty,
      currentLandedCostCny: billing.landedCostCny,
      currentStockStatus: billing.stockStatus,
      pricingTier,
      supplyRecords,
      catalog
    });

    const best = candidates[0];
    if (!best) continue;
    // Only recommend if out of stock OR strictly lowers landed cost
    if (billing.stockStatus === 'in_stock' && (best.landedCostDeltaCny ?? 0) >= 0) {
      continue;
    }

    const bestBasic = lookupBasicPartByLcsc(best.lcscPart, catalog);
    if (!bestBasic) continue;

    const bucket = proposedBuckets.get(bestBasic.lcscPart) ?? {
      recommended: bestBasic,
      items: [],
      reasons: new Set<string>(),
      savedLandedCny: 0
    };
    bucket.items.push(...group);
    bucket.reasons.add(best.reason);
    bucket.savedLandedCny = round2(bucket.savedLandedCny + Math.max(0, -(best.landedCostDeltaCny ?? 0)));
    proposedBuckets.set(bestBasic.lcscPart, bucket);
  }

  const consolidatableGroups: ConsolidationGroup[] = [];
  for (const [targetLcsc, bucket] of proposedBuckets.entries()) {
    const uniqueCurrentParts = Array.from(new Set(bucket.items.map((i) => i.lcscPart)));
    const replacedParts = uniqueCurrentParts.filter((p) => p !== targetLcsc);
    if (replacedParts.length === 0) continue;

    const extendedInBucket = new Set(
      bucket.items.filter((i) => i.libraryType !== 'basic' && i.lcscPart !== targetLcsc).map((i) => i.lcscPart)
    );
    const savedFeederCount = Math.max(0, uniqueCurrentParts.length - 1);
    const savedFeeCny = round2(extendedInBucket.size * rule.feederFeePerExtendedCny);
    const isMerge = uniqueCurrentParts.length > 1;

    consolidatableGroups.push({
      groupKey: `${bucket.recommended.package}:${bucket.recommended.value}:${targetLcsc}`,
      designators: bucket.items.map((i) => i.designator),
      currentParts: uniqueCurrentParts,
      currentValues: Array.from(new Set(bucket.items.map((i) => i.value))),
      recommendedPart: bucket.recommended,
      savedFeederCount,
      savedFeeCny,
      savedLandedCostCny: bucket.savedLandedCny,
      reason: isMerge
        ? `合并 ${uniqueCurrentParts.length} 种料号 (${uniqueCurrentParts.join(', ')}) 为单一基础库 ${targetLcsc} (${bucket.recommended.value})，减少 ${savedFeederCount} 个料站，省换料费 ¥${savedFeeCny}（综合到手省 ¥${bucket.savedLandedCny.toFixed(2)}）`
        : Array.from(bucket.reasons)[0] ?? `替换为有货低价基础库 ${targetLcsc}`
    });
  }

  consolidatableGroups.sort(
    (a, b) =>
      (b.savedLandedCostCny ?? b.savedFeeCny) - (a.savedLandedCostCny ?? a.savedFeeCny) ||
      b.savedFeederCount - a.savedFeederCount
  );

  const supplySourcesUsed = Array.from(sourcesSeen);
  const primarySupplySource: SupplySourceLabel = supplySourcesUsed.includes('Live API')
    ? 'Live API'
    : supplySourcesUsed.includes('Local Cache')
      ? 'Local Cache'
      : 'Offline Catalog';

  return {
    pricingTier,
    feederFeePerExtendedCny: rule.feederFeePerExtendedCny,
    feederFeePerBasicCny: rule.feederFeePerBasicCny,
    boardQuantity,
    totalPartsCount,
    uniqueBomLines,
    basicPartsCount,
    extendedPartsCount,
    basicUniqueLines,
    extendedUniqueLines,
    basicCoverageByPartsPct:
      totalPartsCount === 0 ? 100 : round2((basicPartsCount / totalPartsCount) * 100),
    basicCoverageByLinesPct:
      uniqueBomLines === 0 ? 100 : round2((basicUniqueLines / uniqueBomLines) * 100),
    extendedFeederFeeCny,
    basicFeederFeeCny,
    totalFeederFeeCny,
    estimatedBomPerBoardCny: round2(estimatedBomPerBoardCny),
    totalMaterialCostCny,
    totalLandedCostCny,
    totalEstimatedOrderCostCny: totalLandedCostCny,
    totalEstimatedOrderCostUsd: round2(totalLandedCostCny / rule.usdRate),
    outOfStockLines,
    lowStockLines,
    outOfStockDesignators,
    totalRequiredQty,
    totalOrderQty,
    totalMoqWasteQty,
    supplyMode,
    primarySupplySource,
    supplySourcesUsed: supplySourcesUsed.length > 0 ? supplySourcesUsed : ['Offline Catalog'],
    lineBillings,
    stockViolations,
    consolidatableGroups
  };
}
