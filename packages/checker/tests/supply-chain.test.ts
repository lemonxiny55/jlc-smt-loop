import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SupplyPartRecord } from '@jlc-smt-loop/core';
import {
  calculateSmtCost,
  computeOrderQuantity,
  LiveJlcSupplyProvider,
  parseJlcSearchPriceString,
  rankSupplyCandidates,
  ResilientSupplyChainResolver,
  resolveTierUnitPrice
} from '../src/index.js';

const tmpDirs: string[] = [];
function makeTmp(prefix: string): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(d);
  return d;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe('packages/checker v0.2.0 SupplyChainProvider, MOQ/Tier pricing, and Stock Hard Gate', () => {
  it('computes MOQ with stepQty rounding and matches priceTiers accurately', () => {
    expect(computeOrderQuantity(5, 20, 10)).toBe(20);
    expect(computeOrderQuantity(21, 20, 20)).toBe(40);
    expect(computeOrderQuantity(5, 50, 50)).toBe(50);
    expect(computeOrderQuantity(13, 1, 5)).toBe(15);

    const tiers = [
      { minQty: 1, maxQty: 19, unitPriceCny: 0.5 },
      { minQty: 20, maxQty: 99, unitPriceCny: 0.35 },
      { minQty: 100, unitPriceCny: 0.2 }
    ];
    expect(resolveTierUnitPrice(5, tiers, 0.9)).toBe(0.5);
    expect(resolveTierUnitPrice(20, tiers, 0.9)).toBe(0.35);
    expect(resolveTierUnitPrice(150, tiers, 0.9)).toBe(0.2);

    const parsed = parseJlcSearchPriceString('1-199:0.01,200-599:0.008,600-:0.006', 7.2);
    expect(parsed.length).toBe(3);
    expect(parsed[0].minQty).toBe(1);
    expect(parsed[2].minQty).toBe(600);
    expect(parsed[0].unitPriceCny).toBe(0.072);
  });

  it('implements 3-tier Live API -> Local Cache -> Offline Catalog resilience and --no-cache refresh', async () => {
    const tmp = makeTmp('jlc-supply-cache-');
    const cachePath = path.join(tmp, '.jlc-smt-cache.json');
    let fetchCalls = 0;

    const okFetch: typeof fetch = async (input) => {
      fetchCalls += 1;
      const url = String(input);
      if (url.includes('componentCode=C49678')) {
        return new Response(
          JSON.stringify({
            code: 200,
            data: {
              componentCode: 'C49678',
              componentModelEn: 'CC0805KRX7R9BB104',
              componentSpecificationEn: '0805',
              componentLibraryType: 'base',
              stockCount: 1234567,
              leastNumber: 20,
              minPurchaseNum: 10,
              lossNumber: 10,
              prices: [
                { startNumber: 1, endNumber: 199, productPrice: 0.019 },
                { startNumber: 200, endNumber: -1, productPrice: 0.012 }
              ]
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    };

    // Pass 1: auto mode -> hits Live API and persists .jlc-smt-cache.json
    const r1 = new ResilientSupplyChainResolver({
      mode: 'auto',
      cachePath,
      liveProvider: new LiveJlcSupplyProvider({ fetchImpl: okFetch })
    });
    const m1 = await r1.lookupMany(['C49678']);
    expect(fetchCalls).toBe(1);
    expect(m1.get('C49678')?.source).toBe('Live API');
    expect(m1.get('C49678')?.stock).toBe(1234567);
    expect(m1.get('C49678')?.moq).toBe(20);
    expect(m1.get('C49678')?.stepQty).toBe(10);
    expect(r1.getSupplyInfo().primarySource).toBe('Live API');
    expect(fs.existsSync(cachePath)).toBe(true);

    // Pass 2: auto mode -> hits Local Cache without touching network
    const r2 = new ResilientSupplyChainResolver({
      mode: 'auto',
      cachePath,
      liveProvider: new LiveJlcSupplyProvider({ fetchImpl: okFetch })
    });
    const m2 = await r2.lookupMany(['C49678']);
    expect(fetchCalls).toBe(1); // Zero extra network calls!
    expect(m2.get('C49678')?.source).toBe('Local Cache');
    expect(r2.getSupplyInfo().primarySource).toBe('Local Cache');

    // Pass 3: --no-cache forces Live refresh
    const r3 = new ResilientSupplyChainResolver({
      mode: 'auto',
      noCache: true,
      cachePath,
      liveProvider: new LiveJlcSupplyProvider({ fetchImpl: okFetch })
    });
    await r3.lookupMany(['C49678']);
    expect(fetchCalls).toBe(2);

    // Pass 4: Network failure / HTTP 429 falls back cleanly to Offline Catalog
    const failingFetch: typeof fetch = async () => new Response('Rate limited', { status: 429 });
    const r4 = new ResilientSupplyChainResolver({
      mode: 'live',
      noCache: true,
      cachePath: path.join(tmp, 'empty-cache.json'),
      liveProvider: new LiveJlcSupplyProvider({ fetchImpl: failingFetch })
    });
    const m4 = await r4.lookupMany(['C49678']);
    expect(m4.get('C49678')?.source).toBe('Offline Catalog');
    expect(r4.getSupplyInfo().primarySource).toBe('Offline Catalog');
  });

  it('hard-filters out-of-stock candidates and rationally picks low-MOQ extended over high-MOQ basic when total landed cost is lower', () => {
    const supplyRecords = new Map<string, SupplyPartRecord>([
      // Out-of-stock Basic candidate -> MUST be hard-filtered out!
      [
        'C6186',
        {
          lcscPart: 'C6186',
          mfrPart: 'AMS1117-3.3',
          package: 'SOT-223',
          libraryType: 'basic',
          stock: 0,
          moq: 5,
          stepQty: 1,
          priceTiers: [{ minQty: 1, unitPriceCny: 0.25 }],
          source: 'Live API',
          providerName: 'mock',
          fetchedAt: Date.now()
        }
      ],
      // High-MOQ Basic candidate: 200pcs * ¥0.50 + ¥0 feeder = ¥100.00!
      [
        'C990001',
        {
          lcscPart: 'C990001',
          mfrPart: 'AMS1117-3.3-HIGHMOQ-BASIC',
          package: 'SOT-223',
          libraryType: 'basic',
          stock: 50000,
          moq: 200,
          stepQty: 200,
          priceTiers: [{ minQty: 1, unitPriceCny: 0.5 }],
          source: 'Live API',
          providerName: 'mock',
          fetchedAt: Date.now()
        }
      ],
      // Low-MOQ Extended candidate: 5pcs * ¥0.60 + ¥20 feeder = ¥23.00 (< ¥100.00!)
      [
        'C990002',
        {
          lcscPart: 'C990002',
          mfrPart: 'AMS1117-3.3-LOWMOQ-EXT',
          package: 'SOT-223',
          libraryType: 'extended',
          stock: 8000,
          moq: 5,
          stepQty: 1,
          priceTiers: [{ minQty: 1, unitPriceCny: 0.6 }],
          source: 'Live API',
          providerName: 'mock',
          fetchedAt: Date.now()
        }
      ]
    ]);

    const ranked = rankSupplyCandidates(
      {
        category: 'ldo',
        package: 'SOT-223',
        value: 'LM1117-3.3',
        manufacturerPart: 'LM1117-3.3',
        name: 'LM1117-3.3',
        lcscPart: 'C980402',
        libraryType: 'extended'
      },
      {
        requiredQty: 5,
        currentLandedCostCny: 44,
        pricingTier: 'economic',
        supplyRecords,
        extraSupplyCandidates: [supplyRecords.get('C990001')!, supplyRecords.get('C990002')!]
      }
    );

    // Out-of-stock C6186 MUST be completely eliminated
    expect(ranked.some((c) => c.lcscPart === 'C6186')).toBe(false);
    // Low-MOQ Extended C990002 (¥23.00) MUST rationally rank #1 ahead of High-MOQ Basic C990001 (¥100.00)!
    expect(ranked[0]?.lcscPart).toBe('C990002');
    expect(ranked[0]?.landedCostCny).toBe(23);
    expect(ranked[1]?.lcscPart).toBe('C990001');
    expect(ranked[1]?.landedCostCny).toBe(100);
  });

  it('flags OUT_OF_STOCK and calculates MOQ waste & landed cost for 5 boards', () => {
    const summary = calculateSmtCost(
      [
        {
          designator: 'C2',
          componentId: 'c2',
          name: 'OBSOLETE',
          value: '100nF',
          package: '0603',
          lcscPart: 'C980401',
          manufacturerPart: 'OBSOLETE',
          libraryType: 'extended',
          category: 'capacitor',
          unitPriceCny: 0.04,
          addIntoBom: true,
          schPcbSynced: true
        },
        {
          designator: 'U1',
          componentId: 'u1',
          name: 'LM1117-3.3-HIGHMOQ',
          value: 'LM1117-3.3',
          package: 'SOT-223',
          lcscPart: 'C980402',
          manufacturerPart: 'LM1117-3.3-HIGHMOQ',
          libraryType: 'extended',
          category: 'ldo',
          unitPriceCny: 0.48,
          addIntoBom: true,
          schPcbSynced: true
        }
      ],
      { boardQuantity: 5, pricingTier: 'economic', supplyMode: 'offline' }
    );

    expect(summary.outOfStockLines).toBe(1);
    expect(summary.stockViolations[0]?.severity).toBe('OUT_OF_STOCK');
    const u1Bill = summary.lineBillings.find((b) => b.lcscPart === 'C980402')!;
    expect(u1Bill.requiredQty).toBe(5);
    expect(u1Bill.orderQty).toBe(50);
    expect(u1Bill.moqWasteQty).toBe(45);
    expect(u1Bill.materialCostCny).toBe(24);
    expect(u1Bill.feederFeeCny).toBe(20);
    expect(u1Bill.landedCostCny).toBe(44);
  });
});
