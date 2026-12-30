import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createDocHeadRecord,
  createPcbCanvasRecord,
  createPcbComponentRecords,
  createPcbLineRecord,
  createPcbMetaRecord,
  createPcbPadRecord,
  createPcbStringRecord,
  createSchCanvasRecord,
  createSchComponentRecords,
  createSchMetaRecord,
  deterministicHex16,
  serializeLogDocument
} from '@jlc-smt-loop/core';
import {
  calculateSmtCost,
  checkProject,
  createEasyEdaAdapter,
  findBasicCandidates,
  parseCapacitancePf,
  parseEasyEdaBomTsv,
  parseResistanceOhms,
  runDeterministicDrc,
  type CliExecRunner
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

function buildDirtyTestBoard(root: string): string {
  const dir = path.join(root, 'dirty-test');
  fs.mkdirSync(path.join(dir, 'sch', 'Main'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pcb'), { recursive: true });

  const client = deterministicHex16('chk:client');
  const pcbUuid = deterministicHex16('chk:pcb');
  const sheetUuid = deterministicHex16('chk:sheet');
  const boardUuid = deterministicHex16('chk:board');
  const schUuid = deterministicHex16('chk:sch');

  let pt = 2;
  const npt = () => ++pt;
  let st = 2;
  const nst = () => ++st;

  const comps = [
    {
      designator: 'R1',
      uniqueId: 'gge1',
      value: '10k',
      name: 'EXT_10K_5PCT',
      lcscPart: 'C999101',
      manufacturerPart: 'RC0603JR-0710KL',
      packageName: '0603',
      x: 200,
      y: 200,
      schX: 100,
      schY: 100,
      silkX: 170, // intentionally overlaps pad1 at (170, 200)!
      silkY: 195
    },
    {
      designator: 'R2',
      uniqueId: 'gge2',
      value: '300R',
      name: 'EXT_300R',
      lcscPart: 'C999102',
      manufacturerPart: 'RC0603FR-07300RL',
      packageName: '0603',
      x: 400,
      y: 200,
      schX: 250,
      schY: 100,
      silkX: 400,
      silkY: 280
    },
    {
      designator: 'R3',
      uniqueId: 'gge3',
      value: '330R',
      name: 'EXT_330R',
      lcscPart: 'C999103',
      manufacturerPart: 'RC0603FR-07330RL',
      packageName: '0603',
      x: 550,
      y: 200,
      schX: 400,
      schY: 100,
      silkX: 550,
      silkY: 280
    },
    {
      designator: 'U1',
      uniqueId: 'gge4',
      value: 'AMS1117-3.3',
      name: 'AMS1117-3.3',
      lcscPart: 'C6186',
      manufacturerPart: 'AMS1117-3.3',
      packageName: 'SOT-223',
      x: 700,
      y: 200,
      schX: 550,
      schY: 100,
      silkX: 700,
      silkY: 320
    }
  ];

  const pcbEntries = [
    createDocHeadRecord({ docType: 'PCB', client, uuid: pcbUuid }, 1),
    createPcbCanvasRecord(1),
    createPcbMetaRecord('MainBoard', boardUuid, 2),
    ...comps.flatMap((c) => createPcbComponentRecords(c, 'chk', npt)),
    // Two pads for NET_OPEN (unrouted)
    createPcbPadRecord({
      id: deterministicHex16('chk:pad1'),
      ticket: npt(),
      netName: 'NET_OPEN',
      layerId: 1,
      num: '1',
      centerX: 170,
      centerY: 200,
      width: 36,
      height: 44,
      componentRef: 'R1'
    }),
    createPcbPadRecord({
      id: deterministicHex16('chk:pad2'),
      ticket: npt(),
      netName: 'NET_OPEN',
      layerId: 1,
      num: '1',
      centerX: 370,
      centerY: 200,
      width: 36,
      height: 44,
      componentRef: 'R2'
    }),
    // Two parallel tracks only 2 mil apart (center dist 12, width 10 => edge clearance = 2 < 6 mil)
    createPcbLineRecord({
      id: deterministicHex16('chk:tr1'),
      ticket: npt(),
      netName: 'SPI_CLK',
      layerId: 1,
      startX: 100,
      startY: 500,
      endX: 400,
      endY: 500,
      width: 10
    }),
    createPcbLineRecord({
      id: deterministicHex16('chk:tr2'),
      ticket: npt(),
      netName: 'SPI_MOSI',
      layerId: 1,
      startX: 100,
      startY: 512,
      endX: 400,
      endY: 512,
      width: 10
    }),
    // Extra silkscreen STRING on pad2
    createPcbStringRecord({
      id: deterministicHex16('chk:silk1'),
      ticket: npt(),
      layerId: 3,
      x: 365,
      y: 195,
      text: 'TP1'
    })
  ];

  const schEntries = [
    createDocHeadRecord({ docType: 'SCH_PAGE', client, uuid: sheetUuid }, 1),
    createSchCanvasRecord(1),
    createSchMetaRecord('Sheet1', schUuid, 2),
    ...comps.flatMap((c) => createSchComponentRecords(c, 'chk', nst))
  ];

  fs.writeFileSync(path.join(dir, 'pcb', 'MainBoard.epcb2'), serializeLogDocument(pcbEntries), 'utf8');
  fs.writeFileSync(
    path.join(dir, 'sch', 'Main', 'Sheet1.esch2'),
    serializeLogDocument(schEntries),
    'utf8'
  );
  fs.writeFileSync(
    path.join(dir, 'dirty-test.eprj3'),
    JSON.stringify(
      {
        docType: 'PROJECT',
        version: '4.1',
        meta: { projectName: 'dirty-test' },
        documents: {
          schematics: [{ id: sheetUuid, title: 'Sheet1', path: 'sch/Main/Sheet1.esch2' }],
          pcbs: [{ id: pcbUuid, title: 'MainBoard', path: 'pcb/MainBoard.epcb2' }],
          panels: []
        },
        designRules: { minClearanceMil: 6, minTrackWidthMil: 6 }
      },
      null,
      2
    ),
    'utf8'
  );
  return dir;
}

describe('packages/checker DRC, SMT basic library, cost model & CLI adapters', () => {
  it('parses electrical values and ranks Basic Library candidates accurately', () => {
    expect(parseResistanceOhms('4K7')).toBe(4700);
    expect(parseResistanceOhms('10kΩ')).toBe(10000);
    expect(parseResistanceOhms('330R')).toBe(330);
    expect(parseCapacitancePf('0.1uF')).toBe(100000);
    expect(parseCapacitancePf('100nF')).toBe(100000);

    const cands10k = findBasicCandidates(
      {
        category: 'resistor',
        package: 'R0603',
        value: '10k',
        manufacturerPart: 'RC0603',
        name: '10k',
        lcscPart: 'C999999'
      },
      20
    );
    expect(cands10k[0]?.lcscPart).toBe('C25804');
    expect(cands10k[0]?.matchScore).toBe(100);

    // 300R -> near-value consolidation to Basic 330R (C23138)
    const cands300 = findBasicCandidates(
      {
        category: 'resistor',
        package: '0603',
        value: '300R',
        manufacturerPart: 'EXT300',
        name: '300R',
        lcscPart: 'C999102'
      },
      20
    );
    expect(cands300[0]?.lcscPart).toBe('C23138');

    // Never recommend replacing an extended part with its own identical C-number
    const selfCands = findBasicCandidates(
      {
        category: 'ldo',
        package: 'SOT-23-5',
        value: 'ME6211C33M5G-N',
        manufacturerPart: 'ME6211C33M5G-N',
        name: 'ME6211C33M5G-N',
        lcscPart: 'C82942'
      },
      20
    );
    expect(selfCands.some((c) => c.lcscPart === 'C82942')).toBe(false);
  });

  it('detects CLEARANCE, UNROUTED_NET, SILK_OVER_PAD and computes SMT feeder fees & consolidation', async () => {
    const root = makeTmp('jlc-chk-');
    const dir = buildDirtyTestBoard(root);

    const drc = runDeterministicDrc(dir);
    expect(drc.state).toBe('failed');
    const rules = drc.violations.map((v) => v.ruleName);
    expect(rules).toContain('CLEARANCE');
    expect(rules).toContain('UNROUTED_NET');
    expect(rules).toContain('SILK_OVER_PAD');
    expect(drc.errorCount).toBe(4); // 1 track clearance + 1 unrouted + 2 silk-over-pad (R1 ATTR + TP1 STRING)

    const report = await checkProject(dir, { mode: 'sandbox', pricingTier: 'economic' });
    expect(report.engineInfo.modeLabel).toBe('Pure Sandbox');
    expect(report.formatValidation.ok).toBe(true);
    expect(report.bom.length).toBe(4);
    expect(report.bom.every((b) => b.schPcbSynced)).toBe(true);
    expect(report.smtCost.extendedUniqueLines).toBe(3);
    expect(report.smtCost.basicUniqueLines).toBe(1);
    expect(report.smtCost.extendedFeederFeeCny).toBe(60);

    // R2 (300R) and R3 (330R) should consolidate onto C23138
    const merged330 = report.smtCost.consolidatableGroups.find(
      (g) => g.recommendedPart.lcscPart === 'C23138'
    );
    expect(merged330).toBeDefined();
    expect(merged330?.designators.sort()).toEqual(['R2', 'R3']);
    expect(merged330?.savedFeederCount).toBe(1);
    expect(merged330?.savedFeeCny).toBe(40);

    // Check standard pricing tier
    const stdCost = calculateSmtCost(report.bom, { pricingTier: 'standard' });
    expect(stdCost.totalFeederFeeCny).toBe(32); // 4 unique lines * ¥8
  });

  it('exercises RealCliAdapter bridge protocol and UTF-16LE TSV BOM decoding', async () => {
    const root = makeTmp('jlc-cli-mock-');
    const dir = buildDirtyTestBoard(root);

    const calls: string[][] = [];
    const tsvContent = 'Designator\tValue\tFootprint\tSupplier Part\tManufacturer Part\nR1,R2\t10k\t0603\tC25804\t0603WAF1002T5E\n';
    const utf16Buf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(tsvContent, 'utf16le')]);
    expect(parseEasyEdaBomTsv(utf16Buf).length).toBe(2);

    const mockRunner: CliExecRunner = async (_cmd, args) => {
      calls.push(args);
      if (args[0] === '--help') {
        return { stdout: 'JLCEDA Pro 4.1.128.eafc08c8\nUsage: lceda-pro', stderr: '' };
      }
      if (args[0] === 'doctor') {
        return {
          stdout: JSON.stringify({
            ok: true,
            value: { endpoint: 'JLCEDAProTest', connected: true, bridgeVersion: '4.1.128', versionMatch: true }
          }),
          stderr: ''
        };
      }
      if (args[0] === 'open') {
        return { stdout: JSON.stringify({ ok: true, value: { sessionId: 'sess-001' } }), stderr: '' };
      }
      if (args[0] === 'session' && args[1] === 'close') {
        return { stdout: JSON.stringify({ ok: true, value: { closed: true } }), stderr: '' };
      }
      if (args[0] === 'format' && args[1] === 'validate') {
        return {
          stdout: JSON.stringify({
            ok: true,
            value: { ok: true, summary: { error: 0, warning: 0, info: 0 }, problems: [] }
          }),
          stderr: ''
        };
      }
      if (args[0] === 'invoke') {
        const codeFileIdx = args.indexOf('--code-file');
        const script = fs.readFileSync(args[codeFileIdx + 1], 'utf8');
        if (script.includes('pcb_Drc.checkDetailed')) {
          return {
            stdout: JSON.stringify({
              ok: true,
              value: {
                pcbResult: {
                  state: 'failed',
                  totalCount: 1,
                  failedItems: 0,
                  violations: [
                    {
                      ruleName: 'CLEARANCE',
                      errorType: 'Track-to-Track',
                      layerIds: [1],
                      position: { x: 250, y: 506 },
                      obj1: 'line1',
                      obj1Type: 'LINE',
                      obj2: 'line2',
                      obj2Type: 'LINE',
                      explanation: 'clearance violation',
                      minDistance: 0.2, // 10 mil unit => 2 mil
                      clearance: 0.6,   // 10 mil unit => 6 mil
                      globalIndex: 'line1'
                    }
                  ],
                  groups: [{ name: 'CLEARANCE', count: 1 }]
                }
              }
            }),
            stderr: ''
          };
        }
        return {
          stdout: JSON.stringify({ ok: true, value: { base64: utf16Buf.toString('base64') } }),
          stderr: ''
        };
      }
      throw new Error(`Unexpected CLI args: ${args.join(' ')}`);
    };

    const adapter = await createEasyEdaAdapter({ mode: 'cli', runner: mockRunner });
    expect(adapter.engineInfo.modeLabel).toBe('Real CLI Bridge');

    const drc = await adapter.runDrc(dir);
    expect(drc.errorCount).toBe(1);
    expect(drc.violations[0].measuredMil).toBe(2);
    expect(drc.violations[0].requiredMil).toBe(6);

    const bom = await adapter.extractBom(dir);
    expect(bom.length).toBe(2);
    expect(bom[0].lcscPart).toBe('C25804');
    expect(bom[0].libraryType).toBe('basic');

    // Verify session was always closed with --destroy
    const closeCalls = calls.filter((c) => c[0] === 'session' && c[1] === 'close');
    expect(closeCalls.length).toBe(2);
    expect(closeCalls[0]).toContain('--destroy');
  });

  it('auto mode falls back transparently to Hybrid when CLI exists without GUI bridge', async () => {
    const root = makeTmp('jlc-hybrid-');
    const dir = buildDirtyTestBoard(root);
    const mockRunner: CliExecRunner = async (_cmd, args) => {
      if (args[0] === '--help') return { stdout: 'JLCEDA Pro 4.1.128.eafc08c8', stderr: '' };
      if (args[0] === 'doctor') {
        return { stdout: JSON.stringify({ ok: true, value: { connected: false } }), stderr: '' };
      }
      if (args[0] === 'format' && args[1] === 'validate') {
        return {
          stdout: JSON.stringify({ ok: true, value: { ok: true, summary: { error: 0, warning: 0 }, problems: [] } }),
          stderr: ''
        };
      }
      throw new Error(`Unexpected: ${args.join(' ')}`);
    };

    const adapter = await createEasyEdaAdapter({ mode: 'auto', runner: mockRunner });
    expect(adapter.engineInfo.modeLabel).toBe('Hybrid: lceda-pro format validate + Sandbox');
    const fmt = await adapter.validateFormat(dir);
    expect(fmt.ok).toBe(true);
    expect(fmt.validator).toBe('lceda-pro');
  });

  it('recognizes copper POUR/FILL & VIA connectivity (no GND mounting-hole false positives) and honors .epcb2 SAFE rules + minClearanceMil override', () => {
    const root = makeTmp('jlc-pour-rule-');
    const dir = path.join(root, 'pour-board');
    fs.mkdirSync(path.join(dir, 'sch', 'Main'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'pcb'), { recursive: true });

    const client = deterministicHex16('pour:client');
    const pcbUuid = deterministicHex16('pour:pcb');
    const sheetUuid = deterministicHex16('pour:sheet');
    let pt = 2;
    const npt = () => ++pt;

    const pcbEntries = [
      createDocHeadRecord({ docType: 'PCB', client, uuid: pcbUuid }, 1),
      createPcbCanvasRecord(1),
      createPcbMetaRecord('MainBoard', deterministicHex16('pour:board'), 2),
      // Official JLCEDA Pro DEFAULT SAFE rule with 4.0157 mil track-to-track clearance
      {
        outer: { type: 'RULE', id: '["RULE","SAFE","copperThickness1oz"]', ticket: npt() },
        inner: {
          ruleState: 'DEFAULT',
          ruleContext: {
            unit: 'mm',
            isForAll: 'ALL',
            safeSpacing: [{ layerId: 1, isOpen: true, content: [[4.0157], [5.9843, 5.9843]] }]
          }
        }
      },
      // Same-net GND rectangular POUR on Top (layerId=1) & Bottom (layerId=2) with yAxisDirection="up":
      // X in [100, 3800], Y in [0, 2000]
      {
        outer: { type: 'POUR', id: deterministicHex16('pour:gnd_bot'), ticket: npt() },
        inner: {
          netName: 'GND',
          layerId: 2,
          name: 'GND_BOT',
          path: [['R', 100, 2000, 3700, 2000, 0, 0]]
        }
      },
      // Multi-layer GND mounting holes MH1..MH3 inside the GND_BOT pour
      createPcbPadRecord({
        id: deterministicHex16('pour:mh1'),
        ticket: npt(),
        netName: 'GND',
        layerId: 12,
        num: 'MH1',
        centerX: 300,
        centerY: 1800,
        width: 120,
        height: 120,
        componentRef: 'H1'
      }),
      createPcbPadRecord({
        id: deterministicHex16('pour:mh2'),
        ticket: npt(),
        netName: 'GND',
        layerId: 12,
        num: 'MH2',
        centerX: 3600,
        centerY: 1800,
        width: 120,
        height: 120,
        componentRef: 'H2'
      }),
      createPcbPadRecord({
        id: deterministicHex16('pour:mh3'),
        ticket: npt(),
        netName: 'GND',
        layerId: 12,
        num: 'MH3',
        centerX: 300,
        centerY: 1100,
        width: 120,
        height: 120,
        componentRef: 'H3'
      }),
      // Top-layer SMD GND pad bridged to Bottom pour via a GND VIA + short track
      createPcbPadRecord({
        id: deterministicHex16('pour:smd_gnd'),
        ticket: npt(),
        netName: 'GND',
        layerId: 1,
        num: '2',
        centerX: 1200,
        centerY: 1400,
        width: 36,
        height: 44,
        componentRef: 'C1'
      }),
      createPcbLineRecord({
        id: deterministicHex16('pour:tr_gnd'),
        ticket: npt(),
        netName: 'GND',
        layerId: 1,
        startX: 1200,
        startY: 1400,
        endX: 1280,
        endY: 1400,
        width: 10
      }),
      {
        outer: { type: 'VIA', id: deterministicHex16('pour:via_gnd'), ticket: npt() },
        inner: {
          netName: 'GND',
          centerX: 1280,
          centerY: 1400,
          holeDiameter: 12,
          viaDiameter: 24
        }
      },
      // Two signal tracks with 4.2 mil edge clearance (center dist = 14.2, width = 10 => edge clearance = 4.2 mil)
      // Must PASS under board's declared 4.0157 mil rule, and FAIL when overridden to 6 mil
      createPcbLineRecord({
        id: deterministicHex16('pour:tr_led'),
        ticket: npt(),
        netName: 'LED_STAT',
        layerId: 1,
        startX: 500,
        startY: 600,
        endX: 900,
        endY: 600,
        width: 10
      }),
      createPcbLineRecord({
        id: deterministicHex16('pour:tr_nrst'),
        ticket: npt(),
        netName: 'NRST',
        layerId: 1,
        startX: 500,
        startY: 614.2,
        endX: 900,
        endY: 614.2,
        width: 10
      })
    ];

    fs.writeFileSync(path.join(dir, 'pcb', 'MainBoard.epcb2'), serializeLogDocument(pcbEntries), 'utf8');
    fs.writeFileSync(
      path.join(dir, 'sch', 'Main', 'Sheet1.esch2'),
      serializeLogDocument([
        createDocHeadRecord({ docType: 'SCH_PAGE', client, uuid: sheetUuid }, 1),
        createSchCanvasRecord(1),
        createSchMetaRecord('Sheet1', deterministicHex16('pour:sch'), 2)
      ]),
      'utf8'
    );
    fs.writeFileSync(
      path.join(dir, 'pour-board.eprj3'),
      JSON.stringify({ name: 'pour-board' }),
      'utf8'
    );

    // 1. Default run reads .epcb2 SAFE rule (4.0157 mil) + GND pour/via connectivity => 0 errors!
    const cleanDrc = runDeterministicDrc(dir);
    expect(cleanDrc.errorCount).toBe(0);
    expect(cleanDrc.violations.filter((v) => v.ruleName === 'UNROUTED_NET').length).toBe(0);
    expect(cleanDrc.violations.filter((v) => v.ruleName === 'CLEARANCE').length).toBe(0);

    // 2. Explicit minClearanceMil=6 override must catch the 4.2 mil tracks
    const strictDrc = runDeterministicDrc(dir, { minClearanceMil: 6 });
    expect(strictDrc.violations.filter((v) => v.ruleName === 'CLEARANCE').length).toBe(1);

    // 3. Adding an isolated GND pad OUTSIDE the pour boundary must still be flagged as UNROUTED_NET
    const outsidePad = createPcbPadRecord({
      id: deterministicHex16('pour:mh_outside'),
      ticket: npt(),
      netName: 'GND',
      layerId: 12,
      num: 'MH_OUT',
      centerX: 4500,
      centerY: 2500,
      width: 120,
      height: 120,
      componentRef: 'H9'
    });
    fs.writeFileSync(
      path.join(dir, 'pcb', 'MainBoard.epcb2'),
      serializeLogDocument([...pcbEntries, outsidePad]),
      'utf8'
    );
    const unroutedDrc = runDeterministicDrc(dir);
    expect(unroutedDrc.violations.filter((v) => v.ruleName === 'UNROUTED_NET').length).toBe(1);
  });
});
