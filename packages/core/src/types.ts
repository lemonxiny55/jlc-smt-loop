// Core shared data contracts for jlc-smt-loop

export type AdapterMode = 'auto' | 'cli' | 'sandbox';

export type EngineModeLabel =
  | 'Real CLI Bridge'
  | 'Hybrid: lceda-pro format validate + Sandbox'
  | 'Hybrid: easyeda-pro format validate + Sandbox'
  | 'Pure Sandbox';

export type PricingTier = 'economic' | 'standard' | 'private_reel';

export type SupplyMode = 'auto' | 'live' | 'offline';

export type SupplySourceLabel = 'Live API' | 'Local Cache' | 'Offline Catalog';

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export interface PriceTier {
  minQty: number;
  maxQty?: number;
  unitPriceCny: number;
  unitPriceUsd?: number;
}

export interface SupplyPartRecord {
  lcscPart: string;
  mfrPart?: string;
  package?: string;
  description?: string;
  libraryType: 'basic' | 'extended' | 'unknown';
  stock: number;
  moq: number;
  stepQty: number;
  attritionQty?: number;
  priceTiers: PriceTier[];
  source: SupplySourceLabel;
  providerName: string;
  fetchedAt: number;
}

export interface SupplyChainInfo {
  mode: SupplyMode;
  primarySource: SupplySourceLabel;
  sourcesUsed: SupplySourceLabel[];
  cachePath?: string;
  liveHits: number;
  cacheHits: number;
  offlineHits: number;
}

export type LoopGoal = 'all' | 'drc' | 'smt';

export type DrcSeverity = 'fatalError' | 'error' | 'warn';

export interface FormatProblem {
  file: string;
  line: number;
  severity: 'ERROR' | 'WARN';
  field?: string;
  message: string;
  hint?: string;
}

export interface FormatValidationResult {
  ok: boolean;
  validator: 'lceda-pro' | 'easyeda-pro' | 'builtin';
  filesChecked: string[];
  errorCount: number;
  warnCount: number;
  problems: FormatProblem[];
}

export interface DrcViolation {
  id: string;
  ruleName: string;
  errorType: string;
  severity: DrcSeverity;
  layerIds: number[];
  positionMil: { x: number; y: number };
  obj1: string;
  obj1Type: string;
  obj2?: string;
  obj2Type?: string;
  netName?: string;
  measuredMil?: number;
  requiredMil?: number;
  explanation: string;
}

export interface DrcCheckResult {
  state: 'passed' | 'failed' | 'incomplete';
  totalCount: number;
  errorCount: number;
  warnCount: number;
  failedItems: number;
  violations: DrcViolation[];
  groups: Array<{ name: string; count: number }>;
  checkedAt: number;
}

export type PartCategory =
  | 'resistor'
  | 'capacitor'
  | 'ldo'
  | 'mosfet'
  | 'diode'
  | 'led'
  | 'ic'
  | 'connector'
  | 'other';

export interface BasicLibraryPart {
  lcscPart: string;
  mfrPart: string;
  manufacturer: string;
  category: PartCategory;
  package: string;
  value: string;
  normalizedValue?: number; // Ohms for R, pF for C
  tolerance?: string;
  voltageRating?: string;
  color?: string;
  aliases: string[];
  unitPriceCny: number;
  libraryType: 'basic';
  stock?: number;
  moq?: number;
  stepQty?: number;
  attritionQty?: number;
  priceTiers?: PriceTier[];
}

export interface BomItem {
  designator: string;
  componentId: string;
  schComponentId?: string;
  uniqueId?: string;
  name: string;
  value: string;
  package: string;
  lcscPart: string;
  manufacturerPart: string;
  libraryType: 'basic' | 'extended' | 'unknown';
  category: PartCategory;
  tolerance?: string;
  voltageRating?: string;
  unitPriceCny: number;
  addIntoBom: boolean;
  schPcbSynced: boolean;
  stock?: number;
  moq?: number;
  stepQty?: number;
  attritionQty?: number;
  priceTiers?: PriceTier[];
  supplySource?: SupplySourceLabel;
  stockStatus?: StockStatus;
}

export interface BomLineBilling {
  lcscPart: string;
  designators: string[];
  package: string;
  value: string;
  manufacturerPart: string;
  category: PartCategory;
  libraryType: 'basic' | 'extended' | 'unknown';
  stock: number;
  stockStatus: StockStatus;
  moq: number;
  stepQty: number;
  qtyPerBoard: number;
  attritionQty: number;
  requiredQty: number;
  orderQty: number;
  moqWasteQty: number;
  tierUnitPriceCny: number;
  materialCostCny: number;
  feederFeeCny: number;
  landedCostCny: number;
  supplySource: SupplySourceLabel;
}

export interface StockViolation {
  lcscPart: string;
  designators: string[];
  stock: number;
  requiredQty: number;
  severity: 'OUT_OF_STOCK' | 'LOW_STOCK';
  message: string;
}

export interface ConsolidationGroup {
  groupKey: string;
  designators: string[];
  currentParts: string[];
  currentValues: string[];
  recommendedPart: BasicLibraryPart;
  savedFeederCount: number;
  savedFeeCny: number;
  savedLandedCostCny?: number;
  reason: string;
}

export interface SmtCostSummary {
  pricingTier: PricingTier;
  feederFeePerExtendedCny: number;
  feederFeePerBasicCny: number;
  boardQuantity: number;
  totalPartsCount: number;
  uniqueBomLines: number;
  basicPartsCount: number;
  extendedPartsCount: number;
  basicUniqueLines: number;
  extendedUniqueLines: number;
  basicCoverageByPartsPct: number;
  basicCoverageByLinesPct: number;
  extendedFeederFeeCny: number;
  basicFeederFeeCny: number;
  totalFeederFeeCny: number;
  estimatedBomPerBoardCny: number;
  totalMaterialCostCny: number;
  totalLandedCostCny: number;
  totalEstimatedOrderCostCny: number;
  totalEstimatedOrderCostUsd: number;
  outOfStockLines: number;
  lowStockLines: number;
  outOfStockDesignators: string[];
  totalRequiredQty: number;
  totalOrderQty: number;
  totalMoqWasteQty: number;
  supplyMode: SupplyMode;
  primarySupplySource: SupplySourceLabel;
  supplySourcesUsed: SupplySourceLabel[];
  lineBillings: BomLineBilling[];
  stockViolations: StockViolation[];
  consolidatableGroups: ConsolidationGroup[];
}

export interface EngineInfo {
  modeLabel: EngineModeLabel;
  adapterMode: 'cli' | 'sandbox';
  name: string;
  version: string;
  executable?: string;
  bridgeConnected: boolean;
  formatValidator: 'lceda-pro' | 'easyeda-pro' | 'builtin';
}

export interface CheckReport {
  projectName: string;
  projectDir: string;
  engineInfo: EngineInfo;
  supplyInfo: SupplyChainInfo;
  formatValidation: FormatValidationResult;
  drc: DrcCheckResult;
  bom: BomItem[];
  smtCost: SmtCostSummary;
  checkedAt: number;
}

export interface EasyEdaCliAdapter {
  readonly engineInfo: EngineInfo;
  validateFormat(projectDir: string): Promise<FormatValidationResult>;
  runDrc(projectDir: string, options?: { minClearanceMil?: number }): Promise<DrcCheckResult>;
  extractBom(projectDir: string): Promise<BomItem[]>;
}

export interface PrimitiveSnippet {
  id: string;
  type: string;
  layerId: number;
  netName?: string;
  geometry: Record<string, number | string>;
}

export interface ObstacleSnippet {
  id: string;
  type: string;
  layerId: number;
  netName?: string;
  bboxMil: [number, number, number, number]; // [minX, minY, maxX, maxY]
}

export interface DrcTicketItem {
  violationId: string;
  ruleName: string;
  positionMil: { x: number; y: number };
  netName?: string;
  measuredMil?: number;
  requiredMil?: number;
  explanation: string;
  involvedPrimitives: PrimitiveSnippet[];
  nearbyObstacles: ObstacleSnippet[];
  suggestedActions: string[];
}

export interface SmtCandidate {
  lcscPart: string;
  mfrPart: string;
  value: string;
  package: string;
  libraryType?: 'basic' | 'extended' | 'unknown';
  unitPriceCny: number;
  feeDeltaCny: number;
  matchScore: number;
  reason: string;
  stock?: number;
  moq?: number;
  stepQty?: number;
  orderQty?: number;
  tierUnitPriceCny?: number;
  materialCostCny?: number;
  feederFeeCny?: number;
  landedCostCny?: number;
  landedCostDeltaCny?: number;
  supplySource?: SupplySourceLabel;
}

export type SmtOpportunityIssue =
  | 'out_of_stock'
  | 'high_moq_cost'
  | 'consolidatable_duplicate'
  | 'extended_part';

export interface SmtOpportunity {
  designators: string[];
  currentLcscPart: string;
  currentValue: string;
  currentMfrPart: string;
  package: string;
  category: PartCategory;
  issue: SmtOpportunityIssue;
  currentStock?: number;
  currentMoq?: number;
  currentRequiredQty?: number;
  currentOrderQty?: number;
  currentLandedCostCny?: number;
  candidates: SmtCandidate[];
}

export interface RollbackFeedback {
  failedIteration: number;
  reason: string;
  introducedViolations: Array<{
    id: string;
    ruleName: string;
    obj1: string;
    obj2?: string;
    positionMil: { x: number; y: number };
    explanation: string;
  }>;
  forbiddenPatchHashes: string[];
  failedOperations: PatchOperation[];
}

export interface CompressionMetrics {
  rawProjectBytes: number;
  rawDrcAndBomBytes: number;
  rawTotalBytes: number;
  rawEstimatedTokens: number;
  ticketBytes: number;
  ticketEstimatedTokens: number;
  savedTokens: number;
  compressionRatioPct: number;
}

export interface RepairTicket {
  ticketVersion: '1.0';
  projectName: string;
  iteration: number;
  goal: LoopGoal;
  summary: {
    drcErrorCount: number;
    extendedUniqueLines: number;
    uniqueBomLines: number;
    basicCoverageByPartsPct: number;
    basicCoverageByLinesPct: number;
    extendedFeederFeeCny: number;
    outOfStockLines?: number;
    totalMoqWasteQty?: number;
    totalLandedCostCny?: number;
    boardQuantity?: number;
    primarySupplySource?: SupplySourceLabel;
  };
  drcItems: DrcTicketItem[];
  smtOpportunities: SmtOpportunity[];
  rollbackFeedback?: RollbackFeedback;
  compressionMetrics: CompressionMetrics;
}

export type PatchOperation =
  | {
      op: 'move_track';
      primitiveId: string;
      startX: number;
      startY: number;
      endX: number;
      endY: number;
      width?: number;
      reason: string;
    }
  | {
      op: 'add_track';
      netName: string;
      layerId: number;
      startX: number;
      startY: number;
      endX: number;
      endY: number;
      width: number;
      reason: string;
    }
  | {
      op: 'move_silk';
      primitiveId: string;
      targetType: 'STRING' | 'ATTR';
      x: number;
      y: number;
      reason: string;
    }
  | {
      op: 'swap_bom_part';
      designators: string[];
      fromLcscPart: string;
      toLcscPart: string;
      newValue?: string;
      newMfrPart?: string;
      newName?: string;
      reason: string;
    };

export interface PatchPlan {
  summary: string;
  operations: PatchOperation[];
  agentType: 'rule' | 'llm';
  model?: string;
  strategyTag?: string;
}

export interface RepairAgent {
  readonly agentType: 'rule' | 'llm';
  readonly name: string;
  planPatch(ticket: RepairTicket): Promise<PatchPlan>;
}

export interface IterationMetricsSnapshot {
  drcCount: number;
  drcViolationIds: string[];
  basicCoverageByPartsPct: number;
  basicCoverageByLinesPct: number;
  extendedUniqueLines: number;
  uniqueBomLines: number;
  extendedFeederFeeCny: number;
  totalEstimatedOrderCostCny: number;
  totalMaterialCostCny?: number;
  totalLandedCostCny?: number;
  outOfStockLines?: number;
  totalMoqWasteQty?: number;
  formatValid: boolean;
  formatErrorCount?: number;
}

export interface LoopIterationRecord {
  iteration: number;
  snapshotId: string;
  ticketMetrics: CompressionMetrics;
  agentType: 'rule' | 'llm';
  agentName: string;
  proposedPatch: PatchPlan;
  patchHash: string;
  before: IterationMetricsSnapshot;
  after: IterationMetricsSnapshot;
  status: 'accepted' | 'rolled_back' | 'no_op';
  rollbackReason?: string;
  introducedViolationIds?: string[];
  formatNote?: string;
  durationMs: number;
}

export interface BomChangeRecord {
  designator: string;
  beforeLcscPart: string;
  afterLcscPart: string;
  beforeValue: string;
  afterValue: string;
  beforeLibraryType: BomItem['libraryType'];
  afterLibraryType: BomItem['libraryType'];
  package: string;
  reason: string;
  beforeStock?: number;
  beforeStockStatus?: StockStatus;
  beforeMoq?: number;
  beforeOrderQty?: number;
  beforeFeederFeeCny?: number;
  beforeMaterialCostCny?: number;
  beforeLandedCostCny?: number;
  afterStock?: number;
  afterStockStatus?: StockStatus;
  afterMoq?: number;
  afterOrderQty?: number;
  afterFeederFeeCny?: number;
  afterMaterialCostCny?: number;
  afterLandedCostCny?: number;
  savedLandedCostCny?: number;
  mergedIntoSharedLine?: boolean;
}

export interface LoopRunResult {
  runId: string;
  projectName: string;
  sourceProjectDir: string;
  workingProjectDir: string;
  goal: LoopGoal;
  pricingTier: PricingTier;
  maxIterations: number;
  engineInfo: EngineInfo;
  agentInfo: { type: 'rule' | 'llm'; name: string };
  startedAt: string;
  finishedAt: string;
  totalDurationMs: number;
  converged: boolean;
  stopReason:
    | 'converged'
    | 'max_iterations_reached'
    | 'no_more_actions'
    | 'baseline_already_clean'
    | 'repeated_rollback_circuit_breaker';
  rollbackCount: number;
  acceptedIterations: number;
  baseline: CheckReport;
  final: CheckReport;
  iterations: LoopIterationRecord[];
  bomChanges: BomChangeRecord[];
  summaryDelta: {
    drcBefore: number;
    drcAfter: number;
    drcReduction: number;
    basicCoverageBeforePct: number;
    basicCoverageAfterPct: number;
    basicCoverageGainPct: number;
    extendedLinesBefore: number;
    extendedLinesAfter: number;
    uniqueLinesBefore: number;
    uniqueLinesAfter: number;
    feederFeeSavedCny: number;
    totalOrderSavedCny: number;
    totalOrderSavedUsd: number;
    outOfStockBefore: number;
    outOfStockAfter: number;
    moqWasteBefore: number;
    moqWasteAfter: number;
    materialCostBeforeCny: number;
    materialCostAfterCny: number;
    landedCostBeforeCny: number;
    landedCostAfterCny: number;
    landedCostSavedCny: number;
    landedCostSavedUsd: number;
    primarySupplySource: SupplySourceLabel;
    avgCompressionRatioPct: number;
    totalTokensSaved: number;
    schPcbAllSynced: boolean;
    baselineFormatErrors?: number;
    finalFormatErrors?: number;
    newFormatErrors?: number;
  };
}

// Low-level .eprj3 log-document types

export interface LogRecordOuter {
  type: string;
  id?: string;
  ticket: number;
}

export interface DocHeadPayload {
  docType: string;
  client: string;
  uuid: string;
  updateTime?: number;
  version?: string;
}

export interface Eprj3LogRecord {
  outer: LogRecordOuter;
  inner: Record<string, unknown> | null;
  rawInner: string;
  isDeleted: boolean;
  lineNumber: number;
  docType: string;
  docClient: string;
  docUuid: string;
}

export interface ParsedLogSection {
  docHead: DocHeadPayload;
  records: Eprj3LogRecord[];
  activeById: Map<string, Eprj3LogRecord>;
  maxTicket: number;
}

export interface EmbeddedDeviceMeta {
  uuid: string;
  title: string;
  attributes: Record<string, string>;
}

export interface ParsedLogDocument {
  filePath: string;
  relativePath: string;
  docHead: DocHeadPayload;
  records: Eprj3LogRecord[];
  activeById: Map<string, Eprj3LogRecord>;
  maxTicket: number;
  sections: ParsedLogSection[];
  devicesByUuid: Map<string, EmbeddedDeviceMeta>;
}

export interface Eprj3ProfileSchema {
  boards?: Record<string, { uuid?: string; title?: string; zIndex?: number | null }>;
  schematics?: Record<string, { uuid?: string; name?: string; title?: string; board?: string }>;
  sheets?: Record<
    string,
    { uuid?: string; title?: string; schematic_uuid?: string; zIndex?: number | null }
  >;
  pcbs?: Record<string, { uuid?: string; title?: string; board?: string }>;
  panels?: Record<string, { uuid?: string; title?: string }>;
}

export interface Eprj3Manifest {
  name?: string;
  format?: string;
  docType?: string;
  version?: string;
  meta?: {
    projectName?: string;
    createdAt?: number;
    updatedAt?: number;
    generator?: string;
  };
  profile?: Eprj3ProfileSchema;
  documents?: {
    schematics?: Array<{
      id: string;
      title: string;
      path: string;
      configPath?: string;
      variantPath?: string;
    }>;
    pcbs?: Array<{
      id: string;
      title: string;
      path: string;
    }>;
    panels?: Array<{
      id: string;
      title: string;
      path: string;
    }>;
  };
  designRules?: {
    minClearanceMil?: number;
    minTrackWidthMil?: number;
    minEdgeClearanceMil?: number;
    silkClearanceMil?: number;
  };
  supplyHints?: Record<
    string,
    {
      libraryType?: 'basic' | 'extended' | 'unknown';
      stock: number;
      moq: number;
      stepQty?: number;
      attritionQty?: number;
      priceTiers: PriceTier[];
      mfrPart?: string;
      package?: string;
    }
  >;
}

export interface PcbLine {
  id: string;
  netName: string;
  layerId: number;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  width: number;
  locked: boolean;
  zIndex: number | null;
  groupId: string | number;
  partitionId?: string | null;
}

export interface PcbPad {
  id: string;
  netName: string;
  layerId: number;
  num: string;
  centerX: number;
  centerY: number;
  padAngle: number;
  width: number;
  height: number;
  padShape: string;
  componentRef?: string;
  raw: Record<string, unknown>;
}

export interface PcbString {
  id: string;
  layerId: number;
  x: number;
  y: number;
  text: string;
  fontSize: number;
  strokeWidth: number;
  origin: string;
  angle: number;
  raw: Record<string, unknown>;
}

export interface ComponentAttrEntry {
  recordId: string;
  key: string;
  value: string;
  layerId?: number;
  x: number | null;
  y: number | null;
  fontSize?: number | null;
  valueVisible: boolean;
  raw: Record<string, unknown>;
}

export interface ResolvedComponent {
  domain: 'PCB' | 'SCH_PAGE';
  filePath: string;
  componentId: string;
  designator: string;
  uniqueId: string;
  value: string;
  name: string;
  lcscPart: string;
  manufacturerPart: string;
  packageName: string;
  jlcpcbPartClass?: string;
  hasInstanceLcscOverride?: boolean;
  addIntoBom: boolean;
  x: number;
  y: number;
  layerId: number;
  attrs: Map<string, ComponentAttrEntry>;
  rawComponent: Record<string, unknown>;
}

export interface BoardBoundsMil {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface PcbPoint2D {
  x: number;
  y: number;
}

export interface PcbPourRegion {
  id: string;
  type: 'POUR' | 'FILL';
  netName: string;
  layerId: number;
  name?: string;
  polygons: PcbPoint2D[][];
  bbox?: BoardBoundsMil;
}

export interface PcbVia {
  id: string;
  netName: string;
  centerX: number;
  centerY: number;
  holeDiameter: number;
  viaDiameter: number;
}

export interface PcbDeclaredDesignRules {
  minClearanceMil?: number;
  minTrackWidthMil?: number;
  source?: string;
}

export interface ParsedEprj3Project {
  projectName: string;
  projectDir: string;
  manifestPath?: string;
  manifest: Eprj3Manifest;
  resolvedDocumentPaths: {
    schematics: string[];
    pcbs: string[];
    panels: string[];
  };
  schDocuments: ParsedLogDocument[];
  pcbDocuments: ParsedLogDocument[];
  pcbLines: PcbLine[];
  pcbPads: PcbPad[];
  pcbStrings: PcbString[];
  pcbPours: PcbPourRegion[];
  pcbVias: PcbVia[];
  pcbDeclaredRules?: PcbDeclaredDesignRules;
  pcbComponents: ResolvedComponent[];
  schComponents: ResolvedComponent[];
  boardOutline?: BoardBoundsMil;
  rawProjectBytes: number;
}
