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
  serializeLogDocument,
  type EasyEdaCliAdapter,
  type FormatProblem,
  type PatchPlan,
  type RepairAgent
} from '@jlc-smt-loop/core';
import { DeterministicSandboxAdapter } from '@jlc-smt-loop/checker';
import { checkFormatRegression, LlmRepairAgent, runHealLoop } from '../src/index.js';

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

function createObstacleCollisionBoard(root: string): string {
  const dir = path.join(root, 'rollback-demo-board');
  fs.mkdirSync(path.join(dir, 'sch', 'Main'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pcb'), { recursive: true });

  const client = deterministicHex16('loop:client');
  const pcbUuid = deterministicHex16('loop:pcb');
  const sheetUuid = deterministicHex16('loop:sheet');
  let pt = 2;
  const npt = () => ++pt;
  let st = 2;
  const nst = () => ++st;

  const comps = [
    {
      designator: 'R1',
      uniqueId: 'gge1',
      value: '10k',
      name: '0603WAF1002T5E',
      lcscPart: 'C25804',
      manufacturerPart: '0603WAF1002T5E',
      packageName: '0603',
      x: 200,
      y: 200,
      schX: 100,
      schY: 100,
      silkX: 170, // Overlaps pad1
      silkY: 195
    },
    {
      designator: 'R2',
      uniqueId: 'gge2',
      value: '10k',
      name: '0603WAF1002T5E',
      lcscPart: 'C25804',
      manufacturerPart: '0603WAF1002T5E',
      packageName: '0603',
      x: 420,
      y: 200,
      schX: 260,
      schY: 100,
      silkX: 420,
      silkY: 280
    }
  ];

  const pcbEntries = [
    createDocHeadRecord({ docType: 'PCB', client, uuid: pcbUuid }, 1),
    createPcbCanvasRecord(1),
    createPcbMetaRecord('MainBoard', deterministicHex16('loop:board'), 2),
    ...comps.flatMap((c) => createPcbComponentRecords(c, 'loop', npt)),
    // Unrouted net I2C_SDA between R1.1 and R2.1
    createPcbPadRecord({
      id: deterministicHex16('loop:pad_sda1'),
      ticket: npt(),
      netName: 'I2C_SDA',
      layerId: 1,
      num: '1',
      centerX: 170,
      centerY: 200,
      width: 36,
      height: 44,
      componentRef: 'R1'
    }),
    createPcbPadRecord({
      id: deterministicHex16('loop:pad_sda2'),
      ticket: npt(),
      netName: 'I2C_SDA',
      layerId: 1,
      num: '1',
      centerX: 390,
      centerY: 200,
      width: 36,
      height: 44,
      componentRef: 'R2'
    }),
    // Two parallel SPI tracks violating clearance (center dist = 12 mil, width = 10 => edge clearance = 2 mil < 6 mil)
    createPcbLineRecord({
      id: deterministicHex16('loop:tr_clk'),
      ticket: npt(),
      netName: 'SPI_CLK',
      layerId: 1,
      startX: 120,
      startY: 500,
      endX: 420,
      endY: 500,
      width: 10
    }),
    createPcbLineRecord({
      id: deterministicHex16('loop:tr_mosi'),
      ticket: npt(),
      netName: 'SPI_MOSI',
      layerId: 1,
      startX: 120,
      startY: 512,
      endX: 420,
      endY: 512,
      width: 10
    }),
    // Real geometric obstacle: VCC_3V3 pad sits directly above SPI_MOSI at y=552 (minY=534)
    // Initially clear of SPI_MOSI (y=512, top edge 517 => clearance 17 mil >= 6 mil).
    // A naive +Y push of SPI_MOSI (+18 mil -> y=530) drops clearance to -1 mil and collides!
    createPcbPadRecord({
      id: deterministicHex16('loop:pad_vcc_obs'),
      ticket: npt(),
      netName: 'VCC_3V3',
      layerId: 1,
      num: '1',
      centerX: 270,
      centerY: 552,
      width: 44,
      height: 36,
      componentRef: 'U1'
    }),
    createPcbStringRecord({
      id: deterministicHex16('loop:silk_tp'),
      ticket: npt(),
      layerId: 3,
      x: 385,
      y: 195,
      text: 'SDA'
    })
  ];

  const schEntries = [
    createDocHeadRecord({ docType: 'SCH_PAGE', client, uuid: sheetUuid }, 1),
    createSchCanvasRecord(1),
    createSchMetaRecord('Sheet1', deterministicHex16('loop:sch'), 2),
    ...comps.flatMap((c) => createSchComponentRecords(c, 'loop', nst))
  ];

  fs.writeFileSync(path.join(dir, 'pcb', 'MainBoard.epcb2'), serializeLogDocument(pcbEntries), 'utf8');
  fs.writeFileSync(
    path.join(dir, 'sch', 'Main', 'Sheet1.esch2'),
    serializeLogDocument(schEntries),
    'utf8'
  );
  fs.writeFileSync(
    path.join(dir, 'rollback-demo-board.eprj3'),
    JSON.stringify({
      docType: 'PROJECT',
      version: '4.1',
      meta: { projectName: 'rollback-demo-board' },
      documents: {
        schematics: [{ id: sheetUuid, title: 'Sheet1', path: 'sch/Main/Sheet1.esch2' }],
        pcbs: [{ id: pcbUuid, title: 'MainBoard', path: 'pcb/MainBoard.epcb2' }],
        panels: []
      },
      designRules: { minClearanceMil: 6, minTrackWidthMil: 6 }
    }),
    'utf8'
  );
  return dir;
}

describe('packages/loop bounded self-healing engine & real Rollback Guard', () => {
  it('triggers genuine geometry-driven Rollback Guard on obstacle collision, injects feedback, and converges to 0 DRC', async () => {
    const root = makeTmp('jlc-loop-');
    const srcDir = createObstacleCollisionBoard(root);
    const workDir = path.join(root, 'work');

    const res = await runHealLoop(srcDir, {
      goal: 'drc',
      maxIterations: 5,
      mode: 'sandbox',
      agent: 'rule',
      workingDir: workDir
    });

    expect(res.baseline.drc.errorCount).toBe(4);
    expect(res.rollbackCount).toBe(1);
    expect(res.iterations[0].status).toBe('rolled_back');
    expect(res.iterations[0].introducedViolationIds?.length).toBeGreaterThan(0);
    expect(res.iterations[0].introducedViolationIds?.[0]).toContain('CLEARANCE:LINE:');

    // Iteration 2 reads rollbackFeedback, avoids VCC_3V3 obstacle, resolves copper DRC
    expect(res.iterations[1].status).toBe('accepted');
    expect(res.iterations[1].after.drcCount).toBeLessThan(res.baseline.drc.errorCount);

    // Final state fully converged with 0 DRC errors
    expect(res.converged).toBe(true);
    expect(res.stopReason).toBe('converged');
    expect(res.final.drc.errorCount).toBe(0);
    expect(res.final.formatValidation.ok).toBe(true);
  });

  it('enforces maxIterations hard bound when a misbehaving agent keeps triggering rollback', async () => {
    const root = makeTmp('jlc-bound-');
    const srcDir = createObstacleCollisionBoard(root);
    let attempt = 0;
    const badAgent: RepairAgent = {
      agentType: 'rule',
      name: 'AlwaysCollidingTestAgent',
      async planPatch(): Promise<PatchPlan> {
        attempt += 1;
        const targetY = 538 + attempt; // 539, 540, 541: distinct moves all colliding into VCC pad [534, 570]
        return {
          summary: `intentionally bad move #${attempt} onto VCC pad`,
          agentType: 'rule',
          operations: [
            {
              op: 'move_track',
              primitiveId: deterministicHex16('loop:tr_mosi'),
              startX: 120,
              startY: targetY,
              endX: 420,
              endY: targetY,
              reason: `bad move #${attempt}`
            }
          ]
        };
      }
    };

    const res = await runHealLoop(srcDir, {
      goal: 'drc',
      maxIterations: 3,
      mode: 'sandbox',
      agent: badAgent
    });

    expect(res.converged).toBe(false);
    expect(res.stopReason).toBe('max_iterations_reached');
    expect(res.iterations.length).toBe(3);
    expect(res.rollbackCount).toBe(3);
    // Board remains intact at baseline after all rollbacks
    expect(res.final.drc.errorCount).toBe(res.baseline.drc.errorCount);
  });

  it('triggers circuit breaker after 2 consecutive identical rolled-back patches instead of spinning maxIterations', async () => {
    const root = makeTmp('jlc-cb-');
    const srcDir = createObstacleCollisionBoard(root);
    const stuckAgent: RepairAgent = {
      agentType: 'rule',
      name: 'StuckIdenticalPatchAgent',
      async planPatch(): Promise<PatchPlan> {
        return {
          summary: 'identical colliding move repeated',
          agentType: 'rule',
          operations: [
            {
              op: 'move_track',
              primitiveId: deterministicHex16('loop:tr_mosi'),
              startX: 120,
              startY: 540,
              endX: 420,
              endY: 540,
              reason: 'same bad move'
            }
          ]
        };
      }
    };

    const res = await runHealLoop(srcDir, {
      goal: 'drc',
      maxIterations: 5,
      mode: 'sandbox',
      agent: stuckAgent
    });

    expect(res.converged).toBe(false);
    expect(res.stopReason).toBe('repeated_rollback_circuit_breaker');
    expect(res.iterations.length).toBe(2);
    expect(res.rollbackCount).toBe(2);
    expect(res.iterations[1].rollbackReason).toContain('熔断');
  });

  it('allows non-regressive patches when baseline has historical format errors, while still blocking newly introduced format errors', async () => {
    const root = makeTmp('jlc-hist-fmt-');
    const dir = path.join(root, 'hist-fmt-board');
    fs.mkdirSync(path.join(dir, 'sch', 'Main'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'pcb'), { recursive: true });

    const client = deterministicHex16('hfmt:client');
    const pcbUuid = deterministicHex16('hfmt:pcb');
    const sheetUuid = deterministicHex16('hfmt:sheet');
    let pt = 2;
    let st = 2;
    const comp = {
      designator: 'C1',
      uniqueId: 'gge1',
      value: '100nF',
      name: 'EXT_CAP_100N',
      lcscPart: 'C999777',
      manufacturerPart: 'EXT-C0603-100N',
      packageName: '0603',
      x: 200,
      y: 200,
      schX: 100,
      schY: 100
    };
    fs.writeFileSync(
      path.join(dir, 'pcb', 'MainBoard.epcb2'),
      serializeLogDocument([
        createDocHeadRecord({ docType: 'PCB', client, uuid: pcbUuid }, 1),
        createPcbCanvasRecord(1),
        createPcbMetaRecord('MainBoard', deterministicHex16('hfmt:board'), 2),
        ...createPcbComponentRecords(comp, 'hfmt', () => ++pt)
      ]),
      'utf8'
    );
    fs.writeFileSync(
      path.join(dir, 'sch', 'Main', 'Sheet1.esch2'),
      serializeLogDocument([
        createDocHeadRecord({ docType: 'SCH_PAGE', client, uuid: sheetUuid }, 1),
        createSchCanvasRecord(1),
        createSchMetaRecord('Sheet1', deterministicHex16('hfmt:sch'), 2),
        ...createSchComponentRecords(comp, 'hfmt', () => ++st)
      ]),
      'utf8'
    );
    fs.writeFileSync(
      path.join(dir, 'hist-fmt-board.eprj3'),
      JSON.stringify({ name: 'hist-fmt-board' }),
      'utf8'
    );

    const historicalProblems: FormatProblem[] = [1, 2, 3, 4].map((n) => ({
      file: 'pcb/MainBoard.epcb2',
      line: n * 10,
      severity: 'ERROR',
      field: 'legacyField',
      message: `historical format error #${n}`
    }));

    const baseAdapter = new DeterministicSandboxAdapter();
    let injectNewFormatError = false;
    const wrappedAdapter: EasyEdaCliAdapter = {
      engineInfo: baseAdapter.engineInfo,
      async validateFormat(projectDir: string) {
        const real = await baseAdapter.validateFormat(projectDir);
        const extra: FormatProblem[] = injectNewFormatError
          ? [
              {
                file: 'pcb/MainBoard.epcb2',
                line: 999,
                severity: 'ERROR',
                field: 'ATTR',
                message: 'newly introduced bad record'
              }
            ]
          : [];
        const combined = [...historicalProblems, ...real.problems, ...extra];
        const errorCount = combined.filter((p) => p.severity === 'ERROR').length;
        return {
          ...real,
          ok: errorCount === 0,
          errorCount,
          problems: combined
        };
      },
      runDrc: (projectDir, opts) => baseAdapter.runDrc(projectDir, opts),
      extractBom: (projectDir) => baseAdapter.extractBom(projectDir)
    };

    // Subcase A: 4 historical format errors, 0 new => BOM swap MUST be accepted and converge!
    const okRes = await runHealLoop(dir, {
      goal: 'smt',
      maxIterations: 5,
      adapter: wrappedAdapter,
      supplyMode: 'offline',
      agent: 'rule'
    });
    expect(okRes.converged).toBe(true);
    expect(okRes.rollbackCount).toBe(0);
    expect(okRes.iterations[0].status).toBe('accepted');
    expect(okRes.iterations[0].formatNote).toContain('保留基线 4 项历史格式错误，0 新增');
    expect(okRes.summaryDelta.baselineFormatErrors).toBe(4);
    expect(okRes.summaryDelta.finalFormatErrors).toBe(4);
    expect(okRes.summaryDelta.newFormatErrors).toBe(0);
    expect(okRes.bomChanges.length).toBe(1);
    expect(okRes.bomChanges[0].afterLcscPart).toBe('C14663');

    // Subcase B: Same count (4) but a new signature OR count increase (4 -> 5) MUST trigger rollback!
    const swappedSig = checkFormatRegression(
      { ok: false, validator: 'lceda-pro', filesChecked: ['a'], errorCount: 4, warnCount: 0, problems: historicalProblems },
      {
        ok: false,
        validator: 'lceda-pro',
        filesChecked: ['a'],
        errorCount: 4,
        warnCount: 0,
        problems: [
          ...historicalProblems.slice(0, 3),
          { file: 'pcb/MainBoard.epcb2', line: 777, severity: 'ERROR', field: 'LINE', message: 'brand new error' }
        ]
      }
    );
    expect(swappedSig.regressed).toBe(true);
    expect(swappedSig.introducedProblems.length).toBe(1);

    // End-to-end rollback + circuit breaker when a patch adds a 5th format error
    injectNewFormatError = false;
    let validateCalls = 0;
    const regressingAdapter: EasyEdaCliAdapter = {
      ...wrappedAdapter,
      async validateFormat(projectDir: string) {
        validateCalls += 1;
        injectNewFormatError = validateCalls > 1; // baseline has 4, after-patch has 5
        return wrappedAdapter.validateFormat(projectDir);
      }
    };
    const rbRes = await runHealLoop(dir, {
      goal: 'smt',
      maxIterations: 5,
      adapter: regressingAdapter,
      supplyMode: 'offline',
      agent: 'rule'
    });
    expect(rbRes.converged).toBe(false);
    expect(rbRes.rollbackCount).toBe(2);
    expect(rbRes.stopReason).toBe('repeated_rollback_circuit_breaker');
    expect(rbRes.iterations[0].status).toBe('rolled_back');
    expect(rbRes.iterations[0].rollbackReason).toContain('新增 1 项回归错误');
  });

  it('parses OpenAI/Gemini compatible JSON patches cleanly in LlmRepairAgent', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary: 'LLM replaced extended resistor with C25804',
                  operations: [
                    {
                      op: 'swap_bom_part',
                      designators: ['R1'],
                      fromLcscPart: 'C999101',
                      toLcscPart: 'C25804',
                      newValue: '10k',
                      newMfrPart: '0603WAF1002T5E',
                      reason: 'Basic library match'
                    }
                  ]
                })
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const agent = new LlmRepairAgent({
      apiKey: 'test-key',
      baseUrl: 'https://example.invalid/v1',
      model: 'gpt-4o-mini',
      fetchImpl: mockFetch
    });

    const plan = await agent.planPatch({
      ticketVersion: '1.0',
      projectName: 'demo',
      iteration: 1,
      goal: 'smt',
      summary: {
        drcErrorCount: 0,
        extendedUniqueLines: 1,
        uniqueBomLines: 1,
        basicCoverageByPartsPct: 0,
        basicCoverageByLinesPct: 0,
        extendedFeederFeeCny: 20
      },
      drcItems: [],
      smtOpportunities: [],
      compressionMetrics: {
        rawProjectBytes: 1000,
        rawDrcAndBomBytes: 500,
        rawTotalBytes: 1500,
        rawEstimatedTokens: 400,
        ticketBytes: 200,
        ticketEstimatedTokens: 55,
        savedTokens: 345,
        compressionRatioPct: 86.25
      }
    });

    expect(plan.agentType).toBe('llm');
    expect(plan.operations.length).toBe(1);
    expect(plan.operations[0].op).toBe('swap_bom_part');
  });
});
