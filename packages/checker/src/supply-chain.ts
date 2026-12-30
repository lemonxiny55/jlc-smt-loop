import fs from 'node:fs';
import path from 'node:path';
import type {
  BasicLibraryPart,
  PartCategory,
  PriceTier,
  SupplyChainInfo,
  SupplyMode,
  SupplyPartRecord,
  SupplySourceLabel
} from '@jlc-smt-loop/core';
import { JLC_BASIC_LIBRARY, lookupBasicPartByLcsc } from './catalog/basic-library.js';

export const DEFAULT_USD_TO_CNY = 7.2;
export const DEFAULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const DEFAULT_LIVE_TIMEOUT_MS = 4000;

export interface SupplyChainProvider {
  readonly name: string;
  lookupByLcsc(lcscPart: string): Promise<SupplyPartRecord | null>;
  searchByParams(params: {
    category: PartCategory;
    package: string;
    value: string;
  }): Promise<SupplyPartRecord[]>;
}

/**
 * Offline reference stock/MOQ/tier defaults for built-in catalog parts and known demo parts.
 */
export function buildDefaultOfflineSupplyProfile(part: BasicLibraryPart): SupplyPartRecord {
  const isPassive =
    part.category === 'resistor' || part.category === 'capacitor' || part.category === 'led';
  const defaultMoq = part.moq ?? (isPassive ? 20 : 5);
  const defaultStep = part.stepQty ?? (isPassive ? 10 : 1);
  const defaultStock = part.stock ?? (isPassive ? 2_500_000 : 120_000);
  const defaultAttrition = part.attritionQty ?? (isPassive ? 5 : 0);
  const basePrice = part.unitPriceCny;
  const priceTiers: PriceTier[] =
    part.priceTiers && part.priceTiers.length > 0
      ? part.priceTiers
      : [
          { minQty: 1, maxQty: 99, unitPriceCny: basePrice },
          { minQty: 100, maxQty: 499, unitPriceCny: Number((basePrice * 0.8).toFixed(4)) },
          { minQty: 500, unitPriceCny: Number((basePrice * 0.65).toFixed(4)) }
        ];

  return {
    lcscPart: part.lcscPart.toUpperCase(),
    mfrPart: part.mfrPart,
    package: part.package,
    description: `${part.value} ${part.package} ${part.manufacturer}`,
    libraryType: 'basic',
    stock: defaultStock,
    moq: defaultMoq,
    stepQty: defaultStep,
    attritionQty: defaultAttrition,
    priceTiers,
    source: 'Offline Catalog',
    providerName: 'jlc-smt-loop-offline-catalog',
    fetchedAt: 0
  };
}

/**
 * Curated offline reference profiles for non-basic demo/benchmark parts (used in Offline mode
 * when no live API or manifest hint is present).
 */
export const OFFLINE_EXTENDED_PROFILES: Record<
  string,
  Omit<SupplyPartRecord, 'source' | 'providerName' | 'fetchedAt'>
> = {
  C980401: {
    lcscPart: 'C980401',
    mfrPart: 'OBSOLETE-C0603-100N',
    package: '0603',
    description: '0603 100nF Discontinued Extended MLCC (Out of Stock)',
    libraryType: 'extended',
    stock: 0,
    moq: 20,
    stepQty: 20,
    attritionQty: 5,
    priceTiers: [{ minQty: 1, unitPriceCny: 0.04 }]
  },
  C980402: {
    lcscPart: 'C980402',
    mfrPart: 'LM1117-3.3-HIGHMOQ',
    package: 'SOT-223',
    description: 'SOT-223 3.3V LDO High-MOQ Assassin (50pcs Min Order)',
    libraryType: 'extended',
    stock: 8500,
    moq: 50,
    stepQty: 50,
    attritionQty: 0,
    priceTiers: [
      { minQty: 1, maxQty: 99, unitPriceCny: 0.48 },
      { minQty: 100, unitPriceCny: 0.35 }
    ]
  },
  C980403: {
    lcscPart: 'C980403',
    mfrPart: 'RC0603-10K-MOQ100',
    package: '0603',
    description: '0603 10k Extended Resistor (100pcs MOQ)',
    libraryType: 'extended',
    stock: 42000,
    moq: 100,
    stepQty: 100,
    attritionQty: 5,
    priceTiers: [{ minQty: 1, unitPriceCny: 0.02 }]
  },
  C980404: {
    lcscPart: 'C980404',
    mfrPart: 'AO3400-EXT-SOT23',
    package: 'SOT-23',
    description: 'SOT-23 N-MOSFET Extended',
    libraryType: 'extended',
    stock: 15000,
    moq: 20,
    stepQty: 10,
    attritionQty: 0,
    priceTiers: [{ minQty: 1, unitPriceCny: 0.28 }]
  }
};

export function parseJlcSearchPriceString(
  priceRaw: unknown,
  usdToCny = DEFAULT_USD_TO_CNY
): PriceTier[] {
  if (typeof priceRaw === 'number' && Number.isFinite(priceRaw) && priceRaw > 0) {
    return [
      {
        minQty: 1,
        unitPriceUsd: priceRaw,
        unitPriceCny: Number((priceRaw * usdToCny).toFixed(4))
      }
    ];
  }
  if (typeof priceRaw !== 'string' || !priceRaw.trim()) return [];

  const tiers: PriceTier[] = [];
  for (const seg of priceRaw.split(',')) {
    const m = seg.trim().match(/^(\d+)-(\d*):(\d+(?:\.\d+)?)$/);
    if (!m) continue;
    const minQty = Number(m[1]);
    const maxQty = m[2] ? Number(m[2]) : undefined;
    const usd = Number(m[3]);
    if (Number.isFinite(minQty) && Number.isFinite(usd) && usd > 0) {
      tiers.push({
        minQty,
        ...(maxQty ? { maxQty } : {}),
        unitPriceUsd: usd,
        unitPriceCny: Number((usd * usdToCny).toFixed(4))
      });
    }
  }
  tiers.sort((a, b) => a.minQty - b.minQty);
  return tiers;
}

interface JlcComponentDetailResponse {
  code?: number;
  data?: {
    componentCode?: string;
    componentModelEn?: string;
    componentSpecificationEn?: string;
    componentLibraryType?: string; // 'base' | 'expand'
    stockCount?: number;
    leastNumber?: number;
    minPurchaseNum?: number;
    lossNumber?: number;
    prices?: Array<{
      startNumber?: number;
      endNumber?: number;
      productPrice?: number;
    }>;
  };
}

interface LcscDetailResponse {
  code?: number;
  result?: {
    productCode?: string;
    productModel?: string;
    encapStandard?: string;
    stockNumber?: number;
    minBuyNumber?: number;
    split?: number;
    productPriceList?: Array<{
      ladder?: number;
      usdPrice?: number;
      productPrice?: string | number;
    }>;
  };
}

interface JlcSearchListResponse {
  components?: Array<{
    lcsc?: number;
    mfr?: string;
    package?: string;
    description?: string;
    stock?: number;
    price?: string | number;
    is_basic?: boolean;
  }>;
}

export interface LiveProviderOptions {
  timeoutMs?: number;
  usdToCny?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Live online supply chain provider backed by verified public zero-auth JSON APIs:
 *   1. JLCPCB SMT Component Detail: cart.jlcpcb.com/shoppingCart/smtGood/getComponentDetail
 *   2. LCSC Product Detail fallback: wmsc.lcsc.com/ftps/wm/product/detail
 *   3. Open-source parametric search: jlcsearch.tscircuit.com/components/list.json
 */
export class LiveJlcSupplyProvider implements SupplyChainProvider {
  readonly name = 'JLCPCB/LCSC Live JSON API';
  private readonly timeoutMs: number;
  private readonly usdToCny: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options?: LiveProviderOptions) {
    this.timeoutMs = options?.timeoutMs ?? DEFAULT_LIVE_TIMEOUT_MS;
    this.usdToCny = options?.usdToCny ?? DEFAULT_USD_TO_CNY;
    this.fetchImpl = options?.fetchImpl ?? fetch;
  }

  private async fetchJson<T>(url: string): Promise<T | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchImpl(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'jlc-smt-loop/2.0'
        },
        signal: controller.signal
      });
      if (!res.ok) return null;
      return (await res.json()) as T;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async lookupByLcsc(lcscPart: string): Promise<SupplyPartRecord | null> {
    const code = lcscPart.trim().toUpperCase();
    if (!/^C\d+$/i.test(code)) return null;

    // Primary: JLCPCB official SMT component detail endpoint
    const jlcUrl = `https://cart.jlcpcb.com/shoppingCart/smtGood/getComponentDetail?componentCode=${encodeURIComponent(code)}`;
    const jlc = await this.fetchJson<JlcComponentDetailResponse>(jlcUrl);
    if (jlc?.code === 200 && jlc.data?.componentCode) {
      const d = jlc.data;
      const libRaw = (d.componentLibraryType ?? '').toLowerCase();
      const libraryType: SupplyPartRecord['libraryType'] =
        libRaw === 'base' ? 'basic' : libRaw === 'expand' ? 'extended' : 'unknown';

      const priceTiers: PriceTier[] = (d.prices ?? [])
        .filter((p) => typeof p.startNumber === 'number' && typeof p.productPrice === 'number' && p.productPrice > 0)
        .map((p) => ({
          minQty: p.startNumber!,
          ...(typeof p.endNumber === 'number' && p.endNumber > 0 ? { maxQty: p.endNumber } : {}),
          unitPriceUsd: p.productPrice!,
          unitPriceCny: Number((p.productPrice! * this.usdToCny).toFixed(4))
        }))
        .sort((a, b) => a.minQty - b.minQty);

      return {
        lcscPart: (d.componentCode ?? code).toUpperCase(),
        mfrPart: d.componentModelEn,
        package: d.componentSpecificationEn,
        libraryType,
        stock: typeof d.stockCount === 'number' ? Math.max(0, d.stockCount) : 0,
        moq: Math.max(1, Number(d.leastNumber ?? 1)),
        stepQty: Math.max(1, Number(d.minPurchaseNum ?? 1)),
        attritionQty: typeof d.lossNumber === 'number' ? Math.max(0, d.lossNumber) : undefined,
        priceTiers,
        source: 'Live API',
        providerName: 'cart.jlcpcb.com',
        fetchedAt: Date.now()
      };
    }

    // Secondary fallback: LCSC public product detail JSON
    const lcscUrl = `https://wmsc.lcsc.com/ftps/wm/product/detail?productCode=${encodeURIComponent(code)}`;
    const lcsc = await this.fetchJson<LcscDetailResponse>(lcscUrl);
    if (lcsc?.code === 200 && lcsc.result?.productCode) {
      const r = lcsc.result;
      const priceTiers: PriceTier[] = (r.productPriceList ?? [])
        .map((p) => {
          const usd = Number(p.usdPrice ?? p.productPrice ?? 0);
          return {
            minQty: Math.max(1, Number(p.ladder ?? 1)),
            unitPriceUsd: usd,
            unitPriceCny: Number((usd * this.usdToCny).toFixed(4))
          };
        })
        .filter((t) => t.unitPriceCny > 0)
        .sort((a, b) => a.minQty - b.minQty);

      const basicKnown = lookupBasicPartByLcsc(code);
      return {
        lcscPart: (r.productCode ?? code).toUpperCase(),
        mfrPart: r.productModel,
        package: r.encapStandard,
        libraryType: basicKnown ? 'basic' : 'extended',
        stock: typeof r.stockNumber === 'number' ? Math.max(0, r.stockNumber) : 0,
        moq: Math.max(1, Number(r.minBuyNumber ?? 1)),
        stepQty: Math.max(1, Number(r.split ?? 1)),
        priceTiers,
        source: 'Live API',
        providerName: 'wmsc.lcsc.com',
        fetchedAt: Date.now()
      };
    }

    return null;
  }

  async searchByParams(params: {
    category: PartCategory;
    package: string;
    value: string;
  }): Promise<SupplyPartRecord[]> {
    const q = encodeURIComponent(params.value);
    const pkg = encodeURIComponent(params.package);
    const url = `https://jlcsearch.tscircuit.com/components/list.json?search=${q}&package=${pkg}`;
    const data = await this.fetchJson<JlcSearchListResponse>(url);
    if (!data?.components || !Array.isArray(data.components)) return [];

    const now = Date.now();
    const out: SupplyPartRecord[] = [];
    for (const c of data.components.slice(0, 12)) {
      if (!c.lcsc) continue;
      const tiers = parseJlcSearchPriceString(c.price, this.usdToCny);
      out.push({
        lcscPart: `C${c.lcsc}`,
        mfrPart: c.mfr,
        package: c.package,
        description: c.description,
        libraryType: c.is_basic ? 'basic' : 'extended',
        stock: typeof c.stock === 'number' ? Math.max(0, c.stock) : 0,
        moq: tiers[0]?.minQty ?? 1,
        stepQty: 1,
        priceTiers: tiers,
        source: 'Live API',
        providerName: 'jlcsearch.tscircuit.com',
        fetchedAt: now
      });
    }
    return out;
  }
}

interface CacheFileSchema {
  version: 1;
  entries: Record<string, { record: SupplyPartRecord; expiresAt: number }>;
}

/**
 * Local JSON file cache (`.jlc-smt-cache.json`) with configurable TTL (default 24h).
 * Stored in cwd or explicit cachePath — NEVER written inside target `.eprj3` project folders.
 */
export class LocalFileSupplyCache {
  readonly cachePath: string;
  private readonly ttlMs: number;
  private data: CacheFileSchema;

  constructor(options?: { cachePath?: string; ttlMs?: number }) {
    this.cachePath = path.resolve(options?.cachePath ?? path.join(process.cwd(), '.jlc-smt-cache.json'));
    this.ttlMs = options?.ttlMs ?? DEFAULT_CACHE_TTL_MS;
    this.data = this.load();
  }

  private load(): CacheFileSchema {
    try {
      if (!fs.existsSync(this.cachePath)) {
        return { version: 1, entries: {} };
      }
      const parsed = JSON.parse(fs.readFileSync(this.cachePath, 'utf8')) as CacheFileSchema;
      if (parsed && parsed.version === 1 && parsed.entries && typeof parsed.entries === 'object') {
        return parsed;
      }
    } catch {
      // Corrupt cache -> reset cleanly
    }
    return { version: 1, entries: {} };
  }

  get(lcscPart: string, now = Date.now()): SupplyPartRecord | null {
    const key = lcscPart.trim().toUpperCase();
    const entry = this.data.entries[key];
    if (!entry) return null;
    if (now >= entry.expiresAt) return null;
    return {
      ...entry.record,
      source: 'Local Cache'
    };
  }

  set(record: SupplyPartRecord, now = Date.now()): void {
    const key = record.lcscPart.trim().toUpperCase();
    this.data.entries[key] = {
      record: { ...record, fetchedAt: record.fetchedAt || now },
      expiresAt: now + this.ttlMs
    };
  }

  flush(): void {
    try {
      fs.mkdirSync(path.dirname(this.cachePath), { recursive: true });
      fs.writeFileSync(this.cachePath, JSON.stringify(this.data, null, 2), 'utf8');
    } catch {
      // Non-fatal in read-only filesystems
    }
  }
}

export interface OfflineProviderOptions {
  catalog?: BasicLibraryPart[];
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

/**
 * Deterministic Offline Supply Provider (zero network, CI-safe).
 */
export class OfflineCatalogSupplyProvider implements SupplyChainProvider {
  readonly name = 'Offline Curated Catalog';
  private readonly catalog: BasicLibraryPart[];
  private readonly supplyHints: OfflineProviderOptions['supplyHints'];

  constructor(options?: OfflineProviderOptions) {
    this.catalog = options?.catalog ?? JLC_BASIC_LIBRARY;
    this.supplyHints = options?.supplyHints;
  }

  async lookupByLcsc(lcscPart: string): Promise<SupplyPartRecord | null> {
    const code = lcscPart.trim().toUpperCase();

    // 1. Project-level deterministic supply hints (e.g. Case 4 or test fixtures)
    const hint = this.supplyHints?.[code];
    if (hint) {
      return {
        lcscPart: code,
        mfrPart: hint.mfrPart,
        package: hint.package,
        libraryType: hint.libraryType ?? (lookupBasicPartByLcsc(code, this.catalog) ? 'basic' : 'extended'),
        stock: hint.stock,
        moq: Math.max(1, hint.moq),
        stepQty: Math.max(1, hint.stepQty ?? 1),
        attritionQty: hint.attritionQty,
        priceTiers: hint.priceTiers,
        source: 'Offline Catalog',
        providerName: 'project-supply-hints',
        fetchedAt: 0
      };
    }

    // 2. Built-in 56-part curated Basic Library
    const basic = lookupBasicPartByLcsc(code, this.catalog);
    if (basic) {
      return buildDefaultOfflineSupplyProfile(basic);
    }

    // 3. Built-in extended reference profiles (Case 4 benchmark parts)
    const extRef = OFFLINE_EXTENDED_PROFILES[code];
    if (extRef) {
      return {
        ...extRef,
        source: 'Offline Catalog',
        providerName: 'jlc-smt-loop-offline-extended',
        fetchedAt: 0
      };
    }

    return null;
  }

  async searchByParams(): Promise<SupplyPartRecord[]> {
    return [];
  }
}

export interface ResilientSupplyOptions {
  mode?: SupplyMode;
  noCache?: boolean;
  cachePath?: string;
  cacheTtlMs?: number;
  liveProvider?: SupplyChainProvider;
  offlineProvider?: SupplyChainProvider;
  catalog?: BasicLibraryPart[];
  supplyHints?: OfflineProviderOptions['supplyHints'];
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * 3-Tier Resilient Supply Chain Resolver:
 *   Live API -> Local File Cache (.jlc-smt-cache.json, TTL 24h) -> Offline Curated Catalog
 */
export class ResilientSupplyChainResolver {
  readonly mode: SupplyMode;
  private readonly noCache: boolean;
  private readonly liveProvider: SupplyChainProvider;
  private readonly offlineProvider: SupplyChainProvider;
  private readonly cache: LocalFileSupplyCache | null;

  private liveHits = 0;
  private cacheHits = 0;
  private offlineHits = 0;
  private readonly sourcesUsed = new Set<SupplySourceLabel>();
  private dirtyCache = false;
  private readonly sessionMemo = new Map<string, SupplyPartRecord | null>();

  constructor(options?: ResilientSupplyOptions) {
    this.mode = options?.mode ?? 'auto';
    this.noCache = Boolean(options?.noCache);
    this.liveProvider =
      options?.liveProvider ??
      new LiveJlcSupplyProvider({
        timeoutMs: options?.timeoutMs ?? DEFAULT_LIVE_TIMEOUT_MS,
        fetchImpl: options?.fetchImpl
      });
    this.offlineProvider =
      options?.offlineProvider ??
      new OfflineCatalogSupplyProvider({
        catalog: options?.catalog,
        supplyHints: options?.supplyHints
      });
    this.cache =
      this.mode === 'offline'
        ? null
        : new LocalFileSupplyCache({
            cachePath: options?.cachePath,
            ttlMs: options?.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS
          });
  }

  async lookup(lcscPart: string): Promise<SupplyPartRecord | null> {
    const code = lcscPart.trim().toUpperCase();
    if (!code || code === 'UNASSIGNED') return null;

    if (this.sessionMemo.has(code)) {
      return this.sessionMemo.get(code) ?? null;
    }

    // 1. Offline mode: zero network calls
    if (this.mode === 'offline') {
      const off = await this.offlineProvider.lookupByLcsc(code);
      this.recordHit('Offline Catalog');
      this.sessionMemo.set(code, off);
      return off;
    }

    // 2. Auto mode checks Local Cache first (unless --no-cache)
    if (this.mode === 'auto' && !this.noCache && this.cache) {
      const cached = this.cache.get(code);
      if (cached) {
        this.recordHit('Local Cache');
        this.sessionMemo.set(code, cached);
        return cached;
      }
    }

    // 3. Query Live API (with automatic timeout/rate-limit fallback to Offline Catalog)
    try {
      const live = await this.liveProvider.lookupByLcsc(code);
      if (live) {
        this.recordHit('Live API');
        if (this.cache) {
          this.cache.set(live);
          this.dirtyCache = true;
        }
        this.sessionMemo.set(code, live);
        return live;
      }
    } catch {
      // Graceful fallthrough to cache/offline
    }

    // In 'live' mode with network failure, check stale/fresh cache then offline
    if (this.mode === 'live' && !this.noCache && this.cache) {
      const cached = this.cache.get(code);
      if (cached) {
        this.recordHit('Local Cache');
        this.sessionMemo.set(code, cached);
        return cached;
      }
    }

    const fallback = await this.offlineProvider.lookupByLcsc(code);
    this.recordHit('Offline Catalog');
    this.sessionMemo.set(code, fallback);
    return fallback;
  }

  async lookupMany(lcscParts: string[], concurrency = 6): Promise<Map<string, SupplyPartRecord>> {
    const unique = Array.from(
      new Set(lcscParts.map((c) => c.trim().toUpperCase()).filter((c) => c && c !== 'UNASSIGNED'))
    );
    const result = new Map<string, SupplyPartRecord>();

    for (let i = 0; i < unique.length; i += concurrency) {
      const slice = unique.slice(i, i + concurrency);
      const settled = await Promise.all(slice.map(async (c) => [c, await this.lookup(c)] as const));
      for (const [code, rec] of settled) {
        if (rec) result.set(code, rec);
      }
    }

    if (this.dirtyCache && this.cache) {
      this.cache.flush();
      this.dirtyCache = false;
    }
    return result;
  }

  async searchByParams(params: {
    category: PartCategory;
    package: string;
    value: string;
  }): Promise<SupplyPartRecord[]> {
    if (this.mode === 'offline') {
      return this.offlineProvider.searchByParams(params);
    }
    try {
      const live = await this.liveProvider.searchByParams(params);
      if (live.length > 0) {
        this.recordHit('Live API');
        if (this.cache) {
          for (const rec of live) this.cache.set(rec);
          this.cache.flush();
        }
        return live;
      }
    } catch {
      // Graceful fallback
    }
    return this.offlineProvider.searchByParams(params);
  }

  private recordHit(source: SupplySourceLabel): void {
    this.sourcesUsed.add(source);
    if (source === 'Live API') this.liveHits += 1;
    else if (source === 'Local Cache') this.cacheHits += 1;
    else this.offlineHits += 1;
  }

  getSupplyInfo(): SupplyChainInfo {
    const sourcesUsed = Array.from(this.sourcesUsed);
    let primarySource: SupplySourceLabel;
    if (this.mode === 'offline' || (this.liveHits === 0 && this.cacheHits === 0)) {
      primarySource = 'Offline Catalog';
    } else if (this.liveHits >= this.cacheHits && this.liveHits > 0) {
      primarySource = 'Live API';
    } else if (this.cacheHits > 0) {
      primarySource = 'Local Cache';
    } else {
      primarySource = 'Offline Catalog';
    }
    if (sourcesUsed.length === 0) {
      sourcesUsed.push(primarySource);
    }
    return {
      mode: this.mode,
      primarySource,
      sourcesUsed,
      cachePath: this.cache?.cachePath,
      liveHits: this.liveHits,
      cacheHits: this.cacheHits,
      offlineHits: this.offlineHits
    };
  }
}
