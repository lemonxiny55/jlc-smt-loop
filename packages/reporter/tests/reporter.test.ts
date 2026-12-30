import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { LoopRunResult } from '@jlc-smt-loop/core';
import {
  generateAuditHtmlReport,
  generateAuditMarkdownReport,
  generateHtmlReport,
  generateMarkdownReport,
  writeAuditReportFiles,
  writeReportFiles
} from '../src/index.js';

const tmpDirs: string[] = [];
afterEach(() => {
  while (tmpDirs.length > 0) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

function makeMockRunResult(): LoopRunResult {
  const engineInfo = {
    modeLabel: 'Hybrid: lceda-pro format validate + Sandbox' as const,
    adapterMode: 'sandbox' as const,
    name: 'jlc-smt-loop Sandbox + lceda-pro',
    version: '4.1.128',
    bridgeConnected: false,
    formatValidator: 'lceda-pro' as const
  };
  const supplyInfo = {
    mode: 'offline' as const,
    primarySource: 'Offline Catalog' as const,
    sourcesUsed: ['Offline Catalog' as const],
    liveHits: 0,
    cacheHits: 0,
    offlineHits: 10
  };
  const emptyCheck = (drcCount: number, fee: number, cov: number) => ({
    projectName: 'mock-board',
    projectDir: '/mock',
    engineInfo,
    supplyInfo,
    formatValidation: {
      ok: true,
      validator: 'lceda-pro' as const,
      filesChecked: ['pcb/Main.epcb2', 'sch/Main/Sheet1.esch2'],
      errorCount: 0,
      warnCount: 0,
      problems: []
    },
    drc: {
      state: drcCount === 0 ? ('passed' as const) : ('failed' as const),
      totalCount: drcCount,
      errorCount: drcCount,
      warnCount: 0,
      failedItems: 0,
      violations: [],
      groups: [],
      checkedAt: 1767000000000
    },
    bom: [],
    smtCost: {
      pricingTier: 'economic' as const,
      feederFeePerExtendedCny: 20,
      feederFeePerBasicCny: 0,
      boardQuantity: 5,
      totalPartsCount: 10,
      uniqueBomLines: fee > 0 ? 8 : 5,
      basicPartsCount: Math.round(cov / 10),
      extendedPartsCount: 10 - Math.round(cov / 10),
      basicUniqueLines: fee > 0 ? 2 : 5,
      extendedUniqueLines: fee / 20,
      basicCoverageByPartsPct: cov,
      basicCoverageByLinesPct: cov,
      extendedFeederFeeCny: fee,
      basicFeederFeeCny: 0,
      totalFeederFeeCny: fee,
      estimatedBomPerBoardCny: 2.5,
      totalMaterialCostCny: 12.5,
      totalLandedCostCny: fee + 12.5,
      totalEstimatedOrderCostCny: fee + 12.5,
      totalEstimatedOrderCostUsd: Number(((fee + 12.5) / 7.2).toFixed(2)),
      outOfStockLines: 0,
      lowStockLines: 0,
      outOfStockDesignators: [],
      totalRequiredQty: 60,
      totalOrderQty: 80,
      totalMoqWasteQty: 20,
      supplyMode: 'offline' as const,
      primarySupplySource: 'Offline Catalog' as const,
      supplySourcesUsed: ['Offline Catalog' as const],
      lineBillings: [],
      stockViolations: [],
      consolidatableGroups: []
    },
    checkedAt: 1767000000000
  });

  return {
    runId: 'run-test-1',
    projectName: 'mock-board',
    sourceProjectDir: '/mock',
    workingProjectDir: '/mock-work',
    goal: 'all',
    pricingTier: 'economic',
    maxIterations: 5,
    engineInfo,
    agentInfo: { type: 'rule', name: 'DeterministicRuleAgent' },
    startedAt: '2026-12-29T09:00:00.000Z',
    finishedAt: '2026-12-29T09:00:01.000Z',
    totalDurationMs: 1000,
    converged: true,
    stopReason: 'converged',
    rollbackCount: 1,
    acceptedIterations: 2,
    baseline: emptyCheck(4, 120, 40),
    final: emptyCheck(0, 0, 100),
    iterations: [
      {
        iteration: 1,
        snapshotId: 'iter-0',
        ticketMetrics: {
          rawProjectBytes: 24000,
          rawDrcAndBomBytes: 6000,
          rawTotalBytes: 30000,
          rawEstimatedTokens: 7800,
          ticketBytes: 2400,
          ticketEstimatedTokens: 650,
          savedTokens: 7150,
          compressionRatioPct: 91.67
        },
        agentType: 'rule',
        agentName: 'DeterministicRuleAgent',
        proposedPatch: { summary: '局部移线', operations: [], agentType: 'rule' },
        patchHash: 'aaa',
        before: {
          drcCount: 4,
          drcViolationIds: ['V1', 'V2', 'V3', 'V4'],
          basicCoverageByPartsPct: 40,
          basicCoverageByLinesPct: 40,
          extendedUniqueLines: 6,
          uniqueBomLines: 8,
          extendedFeederFeeCny: 120,
          totalEstimatedOrderCostCny: 132.5,
          formatValid: true
        },
        after: {
          drcCount: 5,
          drcViolationIds: ['V1', 'V2', 'V3', 'V4', 'V_NEW'],
          basicCoverageByPartsPct: 40,
          basicCoverageByLinesPct: 40,
          extendedUniqueLines: 6,
          uniqueBomLines: 8,
          extendedFeederFeeCny: 120,
          totalEstimatedOrderCostCny: 132.5,
          formatValid: true
        },
        status: 'rolled_back',
        rollbackReason: '引入新违规',
        introducedViolationIds: ['V_NEW'],
        durationMs: 120
      },
      {
        iteration: 2,
        snapshotId: 'iter-2',
        ticketMetrics: {
          rawProjectBytes: 24000,
          rawDrcAndBomBytes: 6000,
          rawTotalBytes: 30000,
          rawEstimatedTokens: 7800,
          ticketBytes: 2600,
          ticketEstimatedTokens: 700,
          savedTokens: 7100,
          compressionRatioPct: 91.03
        },
        agentType: 'rule',
        agentName: 'DeterministicRuleAgent',
        proposedPatch: { summary: '避障重规划与降本', operations: [], agentType: 'rule' },
        patchHash: 'bbb',
        before: {
          drcCount: 4,
          drcViolationIds: ['V1', 'V2', 'V3', 'V4'],
          basicCoverageByPartsPct: 40,
          basicCoverageByLinesPct: 40,
          extendedUniqueLines: 6,
          uniqueBomLines: 8,
          extendedFeederFeeCny: 120,
          totalEstimatedOrderCostCny: 132.5,
          formatValid: true
        },
        after: {
          drcCount: 0,
          drcViolationIds: [],
          basicCoverageByPartsPct: 100,
          basicCoverageByLinesPct: 100,
          extendedUniqueLines: 0,
          uniqueBomLines: 5,
          extendedFeederFeeCny: 0,
          totalEstimatedOrderCostCny: 12.5,
          formatValid: true
        },
        status: 'accepted',
        durationMs: 140
      }
    ],
    bomChanges: [
      {
        designator: 'U1',
        beforeLcscPart: 'C980402',
        afterLcscPart: 'C6186',
        beforeValue: 'LM1117-3.3',
        afterValue: 'AMS1117-3.3',
        beforeLibraryType: 'extended',
        afterLibraryType: 'basic',
        package: 'SOT-223',
        reason: '替换为低 MOQ 基础库 C6186',
        beforeStock: 5000,
        beforeStockStatus: 'in_stock',
        beforeMoq: 50,
        beforeOrderQty: 50,
        beforeFeederFeeCny: 20,
        beforeMaterialCostCny: 24,
        beforeLandedCostCny: 44,
        afterStock: 120000,
        afterStockStatus: 'in_stock',
        afterMoq: 5,
        afterOrderQty: 5,
        afterFeederFeeCny: 0,
        afterMaterialCostCny: 1.25,
        afterLandedCostCny: 1.25,
        savedLandedCostCny: 42.75
      },
      {
        designator: 'R1',
        beforeLcscPart: 'C999101',
        afterLcscPart: 'C25804',
        beforeValue: '10k',
        afterValue: '10k',
        beforeLibraryType: 'extended',
        afterLibraryType: 'basic',
        package: '0603',
        reason: '替换为等价基础库 C25804',
        beforeStock: 0,
        beforeStockStatus: 'out_of_stock',
        beforeMoq: 50,
        beforeFeederFeeCny: 20,
        beforeMaterialCostCny: 0.75,
        beforeLandedCostCny: 20.75,
        afterStock: 2500000,
        afterStockStatus: 'in_stock',
        afterMoq: 20,
        afterFeederFeeCny: 0,
        afterMaterialCostCny: 0.14,
        afterLandedCostCny: 0.14,
        savedLandedCostCny: 20.61
      }
    ],
    summaryDelta: {
      drcBefore: 4,
      drcAfter: 0,
      drcReduction: 4,
      basicCoverageBeforePct: 40,
      basicCoverageAfterPct: 100,
      basicCoverageGainPct: 60,
      extendedLinesBefore: 6,
      extendedLinesAfter: 0,
      uniqueLinesBefore: 8,
      uniqueLinesAfter: 5,
      feederFeeSavedCny: 120,
      totalOrderSavedCny: 120,
      totalOrderSavedUsd: 16.67,
      outOfStockBefore: 1,
      outOfStockAfter: 0,
      moqWasteBefore: 50,
      moqWasteAfter: 10,
      materialCostBeforeCny: 24,
      materialCostAfterCny: 12.5,
      landedCostBeforeCny: 144,
      landedCostAfterCny: 12.5,
      landedCostSavedCny: 131.5,
      landedCostSavedUsd: 18.26,
      primarySupplySource: 'Offline Catalog',
      avgCompressionRatioPct: 91.35,
      totalTokensSaved: 14250,
      schPcbAllSynced: true
    }
  };
}

describe('packages/reporter Markdown & self-contained HTML reports', () => {
  it('generates complete Markdown and zero-external-CDN SVG HTML reports displaying engineMode', () => {
    const mock = makeMockRunResult();
    const md = generateMarkdownReport(mock);
    const html = generateHtmlReport(mock);

    expect(md).toContain('Hybrid: lceda-pro format validate + Sandbox');
    expect(md).toContain('ROLLED BACK');
    expect(md).toContain('C25804');
    expect(md).toContain('Offline Catalog');
    expect(md).toContain('供应链与打样总账单对比');
    expect(md).toContain('MOQ 50');
    expect(md).toContain('MOQ 5');
    expect(md).toContain('¥44.00');
    expect(md).toContain('省 ¥42.75');
    expect(md).toContain('❌ 缺货');

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('<svg ');
    expect(html).toContain('Hybrid: lceda-pro format validate + Sandbox');
    expect(html).toContain('Offline Catalog');
    expect(html).toContain('供应链与打样总账单');
    expect(html).toContain('回滚拦截');
    expect(html).toContain('MOQ 50');
    expect(html).toContain('MOQ 5');
    expect(html).toContain('¥44.00');
    expect(html).toContain('省 ¥42.75');
    expect(html).toContain('缺货');
    expect(html).toContain('viewBox="0 0 540 268"');
    // Strictly zero external CDN dependencies
    expect(html).not.toMatch(/https?:\/\/cdn|fonts\.googleapis|<script\s+src=/i);

    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jlc-rep-'));
    tmpDirs.push(outDir);
    const files = writeReportFiles(mock, outDir);
    expect(fs.existsSync(files.runResultPath)).toBe(true);
    expect(fs.existsSync(files.markdownPath)).toBe(true);
    expect(fs.existsSync(files.htmlPath)).toBe(true);
  });

  it('generates standalone single-file audit health-check Markdown & HTML reports directly from CheckReport', () => {
    const mock = makeMockRunResult();
    const auditMd = generateAuditMarkdownReport(mock.baseline);
    const auditHtml = generateAuditHtmlReport(mock.baseline);

    expect(auditMd).toContain('体检报告 (AUDIT)');
    expect(auditMd).toContain('Hybrid: lceda-pro format validate + Sandbox');
    expect(auditMd).toContain('Offline Catalog');
    expect(auditMd).toContain('核心体检指标总览');

    expect(auditHtml).toContain('<!DOCTYPE html>');
    expect(auditHtml).toContain('体检报告 (AUDIT)');
    expect(auditHtml).toContain('<svg ');
    expect(auditHtml).toContain('打样总账单拆解 vs 寻优预估');
    expect(auditHtml).toContain('BOM 库别、库存健康与 DRC 分布');
    expect(auditHtml).toContain('Hybrid: lceda-pro format validate + Sandbox');
    expect(auditHtml).toContain('Offline Catalog');
    expect(auditHtml).toContain('viewBox="0 0 540 268"');
    expect(auditHtml).not.toMatch(/https?:\/\/cdn|fonts\.googleapis|<script\s+src=/i);

    // Ensure audit cost bar-top amount label never overlaps top legend (legend baseline y=23, bar label y>=50)
    const auditAmountMatch = auditHtml.match(/y="(\d+\.\d+)" text-anchor="middle" fill="#f8fafc" font-size="12" font-weight="700">¥/);
    expect(auditAmountMatch).not.toBeNull();
    expect(Number(auditAmountMatch![1])).toBeGreaterThanOrEqual(50);

    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jlc-audit-rep-'));
    tmpDirs.push(outDir);
    const files = writeAuditReportFiles(mock.baseline, outDir);
    expect(fs.existsSync(files.auditResultPath)).toBe(true);
    expect(fs.existsSync(files.markdownPath)).toBe(true);
    expect(fs.existsSync(files.htmlPath)).toBe(true);
  });
});
