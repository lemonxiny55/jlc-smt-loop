import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadEprj3Project, type LoopRunResult } from '@jlc-smt-loop/core';
import { runHealLoop } from '@jlc-smt-loop/loop';
import { writeReportFiles } from '@jlc-smt-loop/reporter';

interface VerifyCaseSummary {
  caseName: string;
  engineMode: string;
  supplySource: string;
  formatValid: boolean;
  drcBefore: number;
  drcAfter: number;
  outOfStockBefore: number;
  outOfStockAfter: number;
  moqWasteBefore: number;
  moqWasteAfter: number;
  basicCovBefore: number;
  basicCovAfter: number;
  extendedFeeBefore: number;
  extendedFeeAfter: number;
  feederSavedCny: number;
  landedBeforeCny: number;
  landedAfterCny: number;
  landedSavedCny: number;
  uniqueLinesBefore: number;
  uniqueLinesAfter: number;
  avgCompressionPct: number;
  rollbacks: number;
  iterations: number;
  schPcbSynced: boolean;
  reportMd: string;
  reportHtml: string;
  passed: boolean;
}

async function runCase(
  caseName: string,
  goal: 'all' | 'drc' | 'smt',
  outRoot: string,
  extraAsserts: (res: LoopRunResult, srcDir: string, fixedDir: string) => void
): Promise<VerifyCaseSummary> {
  const srcDir = path.resolve(process.cwd(), 'examples', caseName);
  const caseOutDir = path.join(outRoot, caseName);
  const fixedDir = path.join(caseOutDir, 'fixed-project');

  const result = await runHealLoop(srcDir, {
    goal,
    maxIterations: 5,
    mode: 'auto',
    supplyMode: 'offline',
    agent: 'rule',
    pricingTier: 'economic',
    boardQuantity: 5,
    workingDir: fixedDir
  });

  const written = writeReportFiles(result, caseOutDir);

  // Common mandatory gates across all cases
  assert.equal(result.converged, true, `${caseName}: loop did not converge (${result.stopReason})`);
  assert.equal(result.final.formatValidation.ok, true, `${caseName}: final format validation failed`);
  assert.equal(result.final.drc.errorCount, 0, `${caseName}: final DRC must be 0`);
  assert.equal(result.summaryDelta.outOfStockAfter, 0, `${caseName}: final out-of-stock lines must be 0`);
  assert.equal(result.summaryDelta.schPcbAllSynced, true, `${caseName}: SCH and PCB BOM must be 100% synced`);
  assert.equal(fs.existsSync(written.markdownPath), true, `${caseName}: report.md missing`);
  assert.equal(fs.existsSync(written.htmlPath), true, `${caseName}: report.html missing`);

  const html = fs.readFileSync(written.htmlPath, 'utf8');
  assert.equal(html.includes(result.engineInfo.modeLabel), true, `${caseName}: report.html missing engine mode`);
  assert.equal(html.includes(result.summaryDelta.primarySupplySource), true, `${caseName}: report.html missing supply source`);
  assert.equal(html.includes('<svg '), true, `${caseName}: report.html missing embedded SVG charts`);

  extraAsserts(result, srcDir, fixedDir);

  return {
    caseName,
    engineMode: result.engineInfo.modeLabel,
    supplySource: result.summaryDelta.primarySupplySource,
    formatValid: result.final.formatValidation.ok,
    drcBefore: result.summaryDelta.drcBefore,
    drcAfter: result.summaryDelta.drcAfter,
    outOfStockBefore: result.summaryDelta.outOfStockBefore,
    outOfStockAfter: result.summaryDelta.outOfStockAfter,
    moqWasteBefore: result.summaryDelta.moqWasteBefore,
    moqWasteAfter: result.summaryDelta.moqWasteAfter,
    basicCovBefore: result.summaryDelta.basicCoverageBeforePct,
    basicCovAfter: result.summaryDelta.basicCoverageAfterPct,
    extendedFeeBefore: result.baseline.smtCost.extendedFeederFeeCny,
    extendedFeeAfter: result.final.smtCost.extendedFeederFeeCny,
    feederSavedCny: result.summaryDelta.feederFeeSavedCny,
    landedBeforeCny: result.summaryDelta.landedCostBeforeCny,
    landedAfterCny: result.summaryDelta.landedCostAfterCny,
    landedSavedCny: result.summaryDelta.landedCostSavedCny,
    uniqueLinesBefore: result.summaryDelta.uniqueLinesBefore,
    uniqueLinesAfter: result.summaryDelta.uniqueLinesAfter,
    avgCompressionPct: result.summaryDelta.avgCompressionRatioPct,
    rollbacks: result.rollbackCount,
    iterations: result.iterations.length,
    schPcbSynced: result.summaryDelta.schPcbAllSynced,
    reportMd: path.relative(process.cwd(), written.markdownPath).replace(/\\/g, '/'),
    reportHtml: path.relative(process.cwd(), written.htmlPath).replace(/\\/g, '/'),
    passed: true
  };
}

async function main() {
  const outRoot = path.resolve(process.cwd(), 'artifacts', 'verify');
  fs.rmSync(outRoot, { recursive: true, force: true });
  fs.mkdirSync(outRoot, { recursive: true });

  const summaries: VerifyCaseSummary[] = [];

  // Case 1: Dirty DRC Heal + Genuine Geometry-Driven Rollback Guard
  summaries.push(
    await runCase('case-1-dirty-drc-heal', 'drc', outRoot, (res) => {
      assert.ok(res.baseline.drc.errorCount >= 4, 'Case 1 must start with >= 4 DRC violations');
      assert.ok(
        res.rollbackCount >= 1,
        'Case 1 must trigger genuine geometry-driven Rollback Guard at least once'
      );
      const rolled = res.iterations.find((i) => i.status === 'rolled_back');
      assert.ok(rolled, 'Case 1 must record a rolled_back iteration');
      assert.ok(
        (rolled.introducedViolationIds?.length ?? 0) > 0,
        'Case 1 rollback must be triggered by real newly introduced DRC violation(s)'
      );
      assert.ok(res.iterations.length >= 2 && res.iterations.length <= 5);
    })
  );

  // Case 2: SMT Cost-Down & Part Consolidation
  summaries.push(
    await runCase('case-2-smt-cost-down', 'smt', outRoot, (res) => {
      assert.equal(res.baseline.drc.errorCount, 0, 'Case 2 baseline should start with 0 DRC');
      assert.ok(
        res.summaryDelta.basicCoverageAfterPct >= 90,
        `Case 2 final basic coverage (${res.summaryDelta.basicCoverageAfterPct}%) must reach >= 90%`
      );
      assert.ok(
        res.summaryDelta.feederFeeSavedCny >= 140,
        `Case 2 feeder fee savings (¥${res.summaryDelta.feederFeeSavedCny}) must be >= ¥140`
      );
      assert.ok(
        res.summaryDelta.uniqueLinesAfter < res.summaryDelta.uniqueLinesBefore,
        'Case 2 must reduce total unique feeder lines via part consolidation'
      );
      assert.ok(res.bomChanges.length >= 8, 'Case 2 must swap >= 8 extended placements');
    })
  );

  // Case 3: Incremental Status LED + Resistor with Zero Regression
  summaries.push(
    await runCase('case-3-incremental-no-regression', 'all', outRoot, (res, srcDir, fixedDir) => {
      assert.ok(res.baseline.drc.errorCount >= 2, 'Case 3 incremental delta starts with DRC issues');
      assert.equal(res.final.drc.errorCount, 0, 'Case 3 final DRC must be 0');
      assert.ok(
        res.summaryDelta.basicCoverageAfterPct >= res.summaryDelta.basicCoverageBeforePct,
        'Case 3 basic coverage must not regress'
      );
      assert.equal(
        res.summaryDelta.basicCoverageAfterPct,
        100,
        'Case 3 incremental parts must upgrade to Basic Library (100% coverage)'
      );

      // Verify zero regression on all pre-existing baseline tracks and components
      const beforeProj = loadEprj3Project(srcDir);
      const afterProj = loadEprj3Project(fixedDir);

      const protectedNets = ['VCC_3V3', 'I2C_SCL'];
      for (const net of protectedNets) {
        const beforeTracks = beforeProj.pcbLines.filter((l) => l.netName === net);
        const afterTracks = afterProj.pcbLines.filter((l) => l.netName === net);
        assert.deepEqual(
          afterTracks.map((t) => ({
            id: t.id,
            startX: t.startX,
            startY: t.startY,
            endX: t.endX,
            endY: t.endY,
            width: t.width
          })),
          beforeTracks.map((t) => ({
            id: t.id,
            startX: t.startX,
            startY: t.startY,
            endX: t.endX,
            endY: t.endY,
            width: t.width
          })),
          `Case 3 regression: pre-existing net ${net} tracks were modified`
        );
      }

      const protectedDesignators = ['U1', 'C1', 'C2', 'R1', 'R2', 'D1'];
      for (const des of protectedDesignators) {
        const b = beforeProj.pcbComponents.find((c) => c.designator === des)!;
        const a = afterProj.pcbComponents.find((c) => c.designator === des)!;
        assert.equal(a.lcscPart, b.lcscPart, `Case 3 regression: ${des} LCSC part changed`);
        assert.equal(a.x, b.x, `Case 3 regression: ${des} X changed`);
        assert.equal(a.y, b.y, `Case 3 regression: ${des} Y changed`);
      }
    })
  );

  // Case 4: Stockout + High-MOQ Assassin + Landed Cost Optimization (5-board prototype)
  summaries.push(
    await runCase('case-4-stock-moq-optimize', 'smt', outRoot, (res) => {
      assert.equal(res.summaryDelta.outOfStockBefore, 1, 'Case 4 must start with 1 out-of-stock SKU');
      assert.equal(res.summaryDelta.outOfStockAfter, 0, 'Case 4 must clear out-of-stock SKU to 0');
      assert.ok(
        res.summaryDelta.moqWasteAfter < res.summaryDelta.moqWasteBefore,
        `Case 4 MOQ waste must drop (${res.summaryDelta.moqWasteBefore} -> ${res.summaryDelta.moqWasteAfter})`
      );
      assert.ok(
        res.summaryDelta.landedCostSavedCny >= 100,
        `Case 4 landed cost savings (¥${res.summaryDelta.landedCostSavedCny}) must be >= ¥100`
      );
      const u1Change = res.bomChanges.find((c) => c.designator === 'U1');
      assert.equal(u1Change?.afterLcscPart, 'C6186', 'Case 4 high-MOQ U1 must swap to low-MOQ C6186');
      const c2Change = res.bomChanges.find((c) => c.designator === 'C2');
      assert.equal(c2Change?.afterLcscPart, 'C14663', 'Case 4 out-of-stock C2 must swap to in-stock C14663');
    })
  );

  // Persist summary JSON for README/ACCEPTANCE auditability
  const summaryJsonPath = path.join(outRoot, 'verify-summary.json');
  fs.writeFileSync(summaryJsonPath, JSON.stringify(summaries, null, 2), 'utf8');

  console.log('\n================ jlc-smt-loop v0.2.0 VERIFY SUMMARY ================');
  console.log(`Engine Mode: ${summaries[0]?.engineMode} | Supply Mode: ${summaries[0]?.supplySource}`);
  console.log('');
  for (const s of summaries) {
    console.log(
      `[PASS] ${s.caseName}\n` +
        `       DRC: ${s.drcBefore} -> ${s.drcAfter} | Stockouts: ${s.outOfStockBefore} -> ${s.outOfStockAfter} | MOQ Waste: ${s.moqWasteBefore} -> ${s.moqWasteAfter} pcs\n` +
        `       Basic Coverage: ${s.basicCovBefore.toFixed(1)}% -> ${s.basicCovAfter.toFixed(1)}% | Lines: ${s.uniqueLinesBefore} -> ${s.uniqueLinesAfter}\n` +
        `       Landed Cost (5 boards): ¥${s.landedBeforeCny.toFixed(2)} -> ¥${s.landedAfterCny.toFixed(2)} (省 ¥${s.landedSavedCny.toFixed(2)} | Feeder saved ¥${s.feederSavedCny.toFixed(2)})\n` +
        `       Avg Token Compression: ${s.avgCompressionPct.toFixed(1)}% | Iters: ${s.iterations} (Rollbacks: ${s.rollbacks}) | SCH↔PCB Sync: ${s.schPcbSynced}\n` +
        `       Reports: ${s.reportMd} | ${s.reportHtml}`
    );
  }
  console.log('==================================================================\n');
}

main().catch((err) => {
  console.error('VERIFY FAILED:', err);
  process.exit(1);
});
