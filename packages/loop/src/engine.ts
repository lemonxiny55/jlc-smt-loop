import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  applyPatchOperations,
  loadManifest,
  resolveProjectInput,
  SnapshotManager,
  type AdapterMode,
  type BasicLibraryPart,
  type CheckReport,
  type EasyEdaCliAdapter,
  type FormatProblem,
  type FormatValidationResult,
  type IterationMetricsSnapshot,
  type LoopGoal,
  type LoopIterationRecord,
  type LoopRunResult,
  type PatchOperation,
  type PricingTier,
  type RepairAgent,
  type RollbackFeedback,
  type SupplyMode,
  type SupplyPartRecord
} from '@jlc-smt-loop/core';
import {
  checkProject,
  createEasyEdaAdapter,
  JLC_BASIC_LIBRARY,
  PRICING_RULES,
  ResilientSupplyChainResolver,
  type SupplyChainProvider
} from '@jlc-smt-loop/checker';
import { compressRepairTicket } from '@jlc-smt-loop/compressor';
import { LlmRepairAgent, resolveLlmEnvConfig } from './llm-agent.js';
import { DeterministicRuleAgent } from './rule-agent.js';

export interface LoopEngineOptions {
  goal?: LoopGoal;
  maxIterations?: number;
  mode?: AdapterMode;
  adapter?: EasyEdaCliAdapter;
  agent?: RepairAgent | 'auto' | 'rule' | 'llm';
  pricingTier?: PricingTier;
  boardQuantity?: number;
  boards?: number;
  passiveAttritionQty?: number;
  supplyMode?: SupplyMode;
  noCache?: boolean;
  cachePath?: string;
  liveProvider?: SupplyChainProvider;
  workingDir?: string;
  inPlace?: boolean;
  catalog?: BasicLibraryPart[];
  maxSmtSwapsPerIter?: number;
  minClearanceMil?: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function toSnapshotMetrics(report: CheckReport): IterationMetricsSnapshot {
  return {
    drcCount: report.drc.errorCount,
    drcViolationIds: report.drc.violations.map((v) => v.id),
    basicCoverageByPartsPct: report.smtCost.basicCoverageByPartsPct,
    basicCoverageByLinesPct: report.smtCost.basicCoverageByLinesPct,
    extendedUniqueLines: report.smtCost.extendedUniqueLines,
    uniqueBomLines: report.smtCost.uniqueBomLines,
    extendedFeederFeeCny: report.smtCost.extendedFeederFeeCny,
    totalEstimatedOrderCostCny: report.smtCost.totalEstimatedOrderCostCny,
    totalMaterialCostCny: report.smtCost.totalMaterialCostCny,
    totalLandedCostCny: report.smtCost.totalLandedCostCny,
    outOfStockLines: report.smtCost.outOfStockLines + report.smtCost.lowStockLines,
    totalMoqWasteQty: report.smtCost.totalMoqWasteQty,
    formatValid: report.formatValidation.ok,
    formatErrorCount: report.formatValidation.errorCount
  };
}

export function formatProblemSignature(p: FormatProblem): string {
  return `${p.file}:${p.line}:${p.field ?? ''}:${p.message}`;
}

export function checkFormatRegression(
  before: FormatValidationResult,
  after: FormatValidationResult,
  baseline?: FormatValidationResult
): {
  regressed: boolean;
  introducedProblems: FormatProblem[];
  newErrorCount: number;
  reason?: string;
  formatNote?: string;
} {
  const beforeErrors = before.problems.filter((p) => p.severity === 'ERROR');
  const afterErrors = after.problems.filter((p) => p.severity === 'ERROR');
  const beforeSigs = new Set(beforeErrors.map(formatProblemSignature));

  const introducedProblems = afterErrors.filter((p) => !beforeSigs.has(formatProblemSignature(p)));
  const countDelta = Math.max(0, after.errorCount - before.errorCount);
  const newErrorCount = Math.max(introducedProblems.length, countDelta);

  if (introducedProblems.length > 0) {
    const preview = introducedProblems
      .slice(0, 2)
      .map((p) => `${p.file}:${p.line} ${p.message}`)
      .join('; ');
    return {
      regressed: true,
      introducedProblems,
      newErrorCount,
      reason: `格式校验新增 ${introducedProblems.length} 项回归错误 (${preview})，自动回滚`
    };
  }

  if (after.errorCount > before.errorCount) {
    return {
      regressed: true,
      introducedProblems: [],
      newErrorCount,
      reason: `格式错误数上升 (${before.errorCount} -> ${after.errorCount})，自动回滚`
    };
  }

  const baselineErrCount = baseline?.errorCount ?? before.errorCount;
  const formatNote =
    after.errorCount > 0
      ? `保留基线 ${baselineErrCount} 项历史格式错误，0 新增`
      : undefined;

  return {
    regressed: false,
    introducedProblems: [],
    newErrorCount: 0,
    formatNote
  };
}

function isSameOrSubPath(parentDir: string, candidateDir: string): boolean {
  const p = path.resolve(parentDir);
  const c = path.resolve(candidateDir);
  const normP = process.platform === 'win32' ? p.toLowerCase() : p;
  const normC = process.platform === 'win32' ? c.toLowerCase() : c;
  const rel = path.relative(normP, normC);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function hashOperations(ops: PatchOperation[]): string {
  return crypto.createHash('sha256').update(JSON.stringify(ops)).digest('hex').slice(0, 16);
}

function resolveAgent(
  agentOpt: LoopEngineOptions['agent'],
  maxSmtSwapsPerIter?: number
): RepairAgent {
  if (agentOpt && typeof agentOpt === 'object') {
    return agentOpt;
  }
  if (agentOpt === 'llm') {
    return new LlmRepairAgent();
  }
  if (agentOpt === 'auto' && resolveLlmEnvConfig()) {
    return new LlmRepairAgent();
  }
  return new DeterministicRuleAgent({ maxSmtSwapsPerIter });
}

/**
 * Evaluates Rollback Guard safety invariants.
 * Format check uses zero-regression semantics: pre-existing baseline format errors are tolerated
 * as long as errorCount does not increase and no new format error signature is introduced.
 */
export function evaluateRollbackGuard(
  before: CheckReport,
  after: CheckReport,
  goal: LoopGoal,
  baseline?: CheckReport
): {
  shouldRollback: boolean;
  reason?: string;
  formatNote?: string;
  introducedViolations: RollbackFeedback['introducedViolations'];
} {
  const beforeIds = new Set(before.drc.violations.map((v) => v.id));
  const introduced = after.drc.violations
    .filter((v) => !beforeIds.has(v.id))
    .map((v) => ({
      id: v.id,
      ruleName: v.ruleName,
      obj1: v.obj1,
      obj2: v.obj2,
      positionMil: v.positionMil,
      explanation: v.explanation
    }));

  const fmtCheck = checkFormatRegression(
    before.formatValidation,
    after.formatValidation,
    baseline?.formatValidation
  );
  if (fmtCheck.regressed) {
    return {
      shouldRollback: true,
      reason: fmtCheck.reason ?? `格式校验回归 (${before.formatValidation.errorCount} -> ${after.formatValidation.errorCount})，自动回滚`,
      introducedViolations: introduced
    };
  }

  if (introduced.length > 0) {
    return {
      shouldRollback: true,
      reason: `引入 ${introduced.length} 项新 DRC 违规 (${introduced.map((v) => v.ruleName).join(', ')})，触发回滚保护`,
      introducedViolations: introduced
    };
  }

  if (after.drc.errorCount > before.drc.errorCount) {
    return {
      shouldRollback: true,
      reason: `DRC 报错数上升 (${before.drc.errorCount} -> ${after.drc.errorCount})，触发回滚保护`,
      introducedViolations: introduced
    };
  }

  const beforeStockIssues = before.smtCost.outOfStockLines + before.smtCost.lowStockLines;
  const afterStockIssues = after.smtCost.outOfStockLines + after.smtCost.lowStockLines;
  if (afterStockIssues > beforeStockIssues) {
    return {
      shouldRollback: true,
      reason: `引入缺货/低库存风险 (${beforeStockIssues} -> ${afterStockIssues})，触发回滚保护`,
      introducedViolations: introduced
    };
  }

  const landedImproved = after.smtCost.totalLandedCostCny < before.smtCost.totalLandedCostCny - 0.01;
  const stockImproved = afterStockIssues < beforeStockIssues;

  if (
    after.smtCost.basicCoverageByPartsPct < before.smtCost.basicCoverageByPartsPct - 1e-6 &&
    !landedImproved &&
    !stockImproved
  ) {
    return {
      shouldRollback: true,
      reason: `基础库覆盖率回退 (${before.smtCost.basicCoverageByPartsPct}% -> ${after.smtCost.basicCoverageByPartsPct}%) 且未降低综合到手价，触发回滚保护`,
      introducedViolations: introduced
    };
  }

  if (
    goal === 'smt' &&
    !stockImproved &&
    after.smtCost.totalLandedCostCny > before.smtCost.totalLandedCostCny + 0.01
  ) {
    return {
      shouldRollback: true,
      reason: `打样综合到手价上升 (¥${before.smtCost.totalLandedCostCny} -> ¥${after.smtCost.totalLandedCostCny})，触发回滚保护`,
      introducedViolations: introduced
    };
  }

  return {
    shouldRollback: false,
    formatNote: fmtCheck.formatNote,
    introducedViolations: []
  };
}

/**
 * Bounded Self-Healing Loop Engine:
 * Snapshot -> Check -> Compress -> Plan/Apply Patch -> Re-verify -> Rollback Guard
 */
export async function runHealLoop(
  sourceProjectPathOrFile: string,
  options?: LoopEngineOptions
): Promise<LoopRunResult> {
  const startedAtMs = Date.now();
  const startedAt = new Date(startedAtMs).toISOString();
  const absSource = resolveProjectInput(sourceProjectPathOrFile).projectDir;
  const goal: LoopGoal = options?.goal ?? 'all';
  const maxIterations = Math.max(1, options?.maxIterations ?? 5);
  const pricingTier: PricingTier = options?.pricingTier ?? 'economic';
  const boardQuantity = Math.max(1, options?.boards ?? options?.boardQuantity ?? 5);
  const supplyMode: SupplyMode = options?.supplyMode ?? 'offline';
  const catalog = options?.catalog ?? JLC_BASIC_LIBRARY;

  const adapter =
    options?.adapter ??
    (await createEasyEdaAdapter({
      mode: options?.mode ?? 'auto',
      catalog,
      minClearanceMil: options?.minClearanceMil
    }));
  const agent = resolveAgent(options?.agent ?? 'rule', options?.maxSmtSwapsPerIter);

  const runId = `run-${startedAtMs}-${crypto.randomBytes(3).toString('hex')}`;

  // Prepare isolated working copy unless explicitly inPlace
  let workingDir: string;
  if (options?.inPlace) {
    workingDir = absSource;
  } else if (options?.workingDir) {
    workingDir = path.resolve(options.workingDir);
    if (isSameOrSubPath(absSource, workingDir)) {
      workingDir = path.join(path.dirname(absSource), `${path.basename(absSource)}-fixed`);
    }
    fs.rmSync(workingDir, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(workingDir), { recursive: true });
    fs.cpSync(absSource, workingDir, { recursive: true });
  } else {
    workingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jlc-smt-loop-work-'));
    fs.cpSync(absSource, workingDir, { recursive: true });
  }

  const snapRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jlc-smt-loop-snaps-'));
  const snapshotManager = new SnapshotManager(snapRoot);

  try {
    let lastGoodSnapshotId = 'iter-0';
    snapshotManager.createSnapshot(lastGoodSnapshotId, workingDir);

    const checkOpts = {
      adapter,
      pricingTier,
      boardQuantity,
      passiveAttritionQty: options?.passiveAttritionQty,
      supplyMode,
      noCache: options?.noCache,
      cachePath: options?.cachePath,
      liveProvider: options?.liveProvider,
      catalog,
      minClearanceMil: options?.minClearanceMil
    };

    const manifestHints = loadManifest(workingDir).manifest.supplyHints;
    const supplyResolver = new ResilientSupplyChainResolver({
      mode: supplyMode,
      noCache: options?.noCache,
      cachePath: options?.cachePath,
      liveProvider: options?.liveProvider,
      catalog,
      supplyHints: manifestHints
    });

    const baseline = await checkProject(workingDir, {
      ...checkOpts,
      supplyResolver
    });

    let current = baseline;
    const iterations: LoopIterationRecord[] = [];
    let rollbackCount = 0;
    let acceptedIterations = 0;
    let rollbackFeedback: RollbackFeedback | undefined;
    let lastRolledBackPatchHash: string | null = null;
    const forbiddenPatchHashes: string[] = [];
    const failedOpsHistory: PatchOperation[] = [];
    const bomChangeReasons = new Map<string, string>();

    const isGoalSatisfied = (report: CheckReport): boolean => {
      const drcOk = goal === 'smt' ? true : report.drc.errorCount === 0;
      if (!drcOk) return false;
      if (goal === 'drc') return true;
      const probeTicket = compressRepairTicket(workingDir, report, {
        iteration: 0,
        goal: 'smt',
        catalog
      });
      return probeTicket.smtOpportunities.length === 0;
    };

    let converged = isGoalSatisfied(baseline);
    let stopReason: LoopRunResult['stopReason'] = converged
      ? 'baseline_already_clean'
      : 'max_iterations_reached';

    for (let iter = 1; iter <= maxIterations && !converged; iter++) {
      const iterStart = Date.now();
      const ticket = compressRepairTicket(workingDir, current, {
        iteration: iter,
        goal,
        rollbackFeedback,
        catalog
      });

      const patchPlan = await agent.planPatch(ticket);
      const patchHash = hashOperations(patchPlan.operations);
      const beforeSnap = toSnapshotMetrics(current);

      if (patchPlan.operations.length === 0) {
        iterations.push({
          iteration: iter,
          snapshotId: lastGoodSnapshotId,
          ticketMetrics: ticket.compressionMetrics,
          agentType: agent.agentType,
          agentName: agent.name,
          proposedPatch: patchPlan,
          patchHash,
          before: beforeSnap,
          after: beforeSnap,
          status: 'no_op',
          durationMs: Date.now() - iterStart
        });
        stopReason = 'no_more_actions';
        break;
      }

      // Apply candidate patch
      let applyError: string | null = null;
      try {
        applyPatchOperations(workingDir, patchPlan.operations);
      } catch (err) {
        applyError = (err as Error).message;
      }

      if (applyError) {
        snapshotManager.restoreSnapshot(lastGoodSnapshotId, workingDir);
        rollbackCount += 1;
        const isRepeatedRollback = lastRolledBackPatchHash === patchHash;
        lastRolledBackPatchHash = patchHash;
        forbiddenPatchHashes.push(patchHash);
        failedOpsHistory.push(...patchPlan.operations);
        const reason = isRepeatedRollback
          ? `补丁应用异常: ${applyError}（连续两轮尝试相同补丁均失败，触发熔断提前终止）`
          : `补丁应用异常: ${applyError}`;
        rollbackFeedback = {
          failedIteration: iter,
          reason,
          introducedViolations: [],
          forbiddenPatchHashes: [...forbiddenPatchHashes],
          failedOperations: [...failedOpsHistory]
        };
        iterations.push({
          iteration: iter,
          snapshotId: lastGoodSnapshotId,
          ticketMetrics: ticket.compressionMetrics,
          agentType: agent.agentType,
          agentName: agent.name,
          proposedPatch: patchPlan,
          patchHash,
          before: beforeSnap,
          after: beforeSnap,
          status: 'rolled_back',
          rollbackReason: reason,
          durationMs: Date.now() - iterStart
        });
        if (isRepeatedRollback) {
          stopReason = 'repeated_rollback_circuit_breaker';
          break;
        }
        continue;
      }

      // Re-verify after patch
      const afterReport = await checkProject(workingDir, {
        ...checkOpts,
        supplyResolver
      });
      const afterSnap = toSnapshotMetrics(afterReport);
      const guard = evaluateRollbackGuard(current, afterReport, goal, baseline);

      if (guard.shouldRollback) {
        // Restore last valid snapshot byte-for-byte
        snapshotManager.restoreSnapshot(lastGoodSnapshotId, workingDir);
        rollbackCount += 1;
        const isRepeatedRollback = lastRolledBackPatchHash === patchHash;
        lastRolledBackPatchHash = patchHash;
        forbiddenPatchHashes.push(patchHash);
        failedOpsHistory.push(...patchPlan.operations);
        const baseReason = guard.reason ?? '触发回滚保护';
        const reason = isRepeatedRollback
          ? `${baseReason}（连续两轮尝试相同补丁均被回滚，触发熔断提前终止）`
          : baseReason;
        rollbackFeedback = {
          failedIteration: iter,
          reason,
          introducedViolations: guard.introducedViolations,
          forbiddenPatchHashes: [...forbiddenPatchHashes],
          failedOperations: [...failedOpsHistory]
        };

        iterations.push({
          iteration: iter,
          snapshotId: lastGoodSnapshotId,
          ticketMetrics: ticket.compressionMetrics,
          agentType: agent.agentType,
          agentName: agent.name,
          proposedPatch: patchPlan,
          patchHash,
          before: beforeSnap,
          after: afterSnap,
          status: 'rolled_back',
          rollbackReason: reason,
          introducedViolationIds: guard.introducedViolations.map((v) => v.id),
          durationMs: Date.now() - iterStart
        });
        if (isRepeatedRollback) {
          stopReason = 'repeated_rollback_circuit_breaker';
          break;
        }
        continue;
      }

      // Accepted! Commit snapshot & track BOM swap reasons
      for (const op of patchPlan.operations) {
        if (op.op === 'swap_bom_part') {
          for (const d of op.designators) {
            bomChangeReasons.set(d, op.reason);
          }
        }
      }

      lastGoodSnapshotId = `iter-${iter}`;
      snapshotManager.createSnapshot(lastGoodSnapshotId, workingDir);
      current = afterReport;
      acceptedIterations += 1;
      rollbackFeedback = undefined;
      lastRolledBackPatchHash = null;

      iterations.push({
        iteration: iter,
        snapshotId: lastGoodSnapshotId,
        ticketMetrics: ticket.compressionMetrics,
        agentType: agent.agentType,
        agentName: agent.name,
        proposedPatch: patchPlan,
        patchHash,
        before: beforeSnap,
        after: afterSnap,
        status: 'accepted',
        formatNote: guard.formatNote,
        durationMs: Date.now() - iterStart
      });

      if (isGoalSatisfied(current)) {
        converged = true;
        stopReason = 'converged';
        break;
      }
    }

    // Build enriched BOM changes table with before/after stock, MOQ, and landed-cost breakdown
    const finalByDes = new Map(current.bom.map((b) => [b.designator, b]));
    const findBilling = (
      billings: CheckReport['smtCost']['lineBillings'],
      lcscPart: string,
      designator: string
    ) =>
      billings.find((lb) => lb.lcscPart === lcscPart && lb.designators.includes(designator)) ??
      billings.find((lb) => lb.lcscPart === lcscPart);

    const bomChanges: LoopRunResult['bomChanges'] = [];
    for (const beforeItem of baseline.bom) {
      const afterItem = finalByDes.get(beforeItem.designator);
      if (!afterItem) continue;
      if (
        beforeItem.lcscPart !== afterItem.lcscPart ||
        beforeItem.value !== afterItem.value
      ) {
        const beforeLine = findBilling(
          baseline.smtCost.lineBillings,
          beforeItem.lcscPart,
          beforeItem.designator
        );
        const afterLine = findBilling(
          current.smtCost.lineBillings,
          afterItem.lcscPart,
          afterItem.designator
        );
        const existingBaselineAfterLine = baseline.smtCost.lineBillings.find(
          (lb) => lb.lcscPart === afterItem.lcscPart
        );
        const mergedIntoSharedLine = Boolean(afterLine && afterLine.designators.length > 1);

        let savedLandedCostCny: number | undefined;
        if (beforeLine && afterLine) {
          const beforeUnitLanded = beforeLine.landedCostCny / Math.max(1, beforeLine.designators.length);
          if (existingBaselineAfterLine && mergedIntoSharedLine) {
            // Merged into a SKU that already existed in baseline: compare against marginal delta
            const newlyAddedCount = Math.max(
              1,
              afterLine.designators.length - existingBaselineAfterLine.designators.length
            );
            const marginalAfter =
              Math.max(0, afterLine.landedCostCny - existingBaselineAfterLine.landedCostCny) /
              newlyAddedCount;
            savedLandedCostCny = round2(beforeUnitLanded - marginalAfter);
          } else {
            const afterUnitLanded = afterLine.landedCostCny / Math.max(1, afterLine.designators.length);
            savedLandedCostCny = round2(beforeUnitLanded - afterUnitLanded);
          }
        }

        bomChanges.push({
          designator: beforeItem.designator,
          beforeLcscPart: beforeItem.lcscPart,
          afterLcscPart: afterItem.lcscPart,
          beforeValue: beforeItem.value,
          afterValue: afterItem.value,
          beforeLibraryType: beforeItem.libraryType,
          afterLibraryType: afterItem.libraryType,
          package: afterItem.package,
          reason: bomChangeReasons.get(beforeItem.designator) ?? '基础库降本替换',
          beforeStock: beforeLine?.stock ?? beforeItem.stock,
          beforeStockStatus: beforeLine?.stockStatus ?? beforeItem.stockStatus,
          beforeMoq: beforeLine?.moq ?? beforeItem.moq,
          beforeOrderQty: beforeLine?.orderQty,
          beforeFeederFeeCny: beforeLine?.feederFeeCny,
          beforeMaterialCostCny: beforeLine?.materialCostCny,
          beforeLandedCostCny: beforeLine?.landedCostCny,
          afterStock: afterLine?.stock ?? afterItem.stock,
          afterStockStatus: afterLine?.stockStatus ?? afterItem.stockStatus,
          afterMoq: afterLine?.moq ?? afterItem.moq,
          afterOrderQty: afterLine?.orderQty,
          afterFeederFeeCny: afterLine?.feederFeeCny,
          afterMaterialCostCny: afterLine?.materialCostCny,
          afterLandedCostCny: afterLine?.landedCostCny,
          savedLandedCostCny,
          mergedIntoSharedLine
        });
      }
    }

    const avgCompressionRatioPct =
      iterations.length === 0
        ? 0
        : round2(
            iterations.reduce((acc, it) => acc + it.ticketMetrics.compressionRatioPct, 0) /
              iterations.length
          );
    const totalTokensSaved = iterations.reduce(
      (acc, it) => acc + it.ticketMetrics.savedTokens,
      0
    );

    const feederFeeSavedCny = round2(
      baseline.smtCost.totalFeederFeeCny - current.smtCost.totalFeederFeeCny
    );
    const landedCostSavedCny = round2(
      baseline.smtCost.totalLandedCostCny - current.smtCost.totalLandedCostCny
    );
    const totalOrderSavedCny = landedCostSavedCny;
    const usdRate = PRICING_RULES[pricingTier].usdRate;

    const finalFormatCheck = checkFormatRegression(
      baseline.formatValidation,
      current.formatValidation,
      baseline.formatValidation
    );

    const finishedAtMs = Date.now();
    return {
      runId,
      projectName: baseline.projectName,
      sourceProjectDir: absSource,
      workingProjectDir: workingDir,
      goal,
      pricingTier,
      maxIterations,
      engineInfo: adapter.engineInfo,
      agentInfo: { type: agent.agentType, name: agent.name },
      startedAt,
      finishedAt: new Date(finishedAtMs).toISOString(),
      totalDurationMs: finishedAtMs - startedAtMs,
      converged,
      stopReason,
      rollbackCount,
      acceptedIterations,
      baseline,
      final: current,
      iterations,
      bomChanges,
      summaryDelta: {
        drcBefore: baseline.drc.errorCount,
        drcAfter: current.drc.errorCount,
        drcReduction: baseline.drc.errorCount - current.drc.errorCount,
        basicCoverageBeforePct: baseline.smtCost.basicCoverageByPartsPct,
        basicCoverageAfterPct: current.smtCost.basicCoverageByPartsPct,
        basicCoverageGainPct: round2(
          current.smtCost.basicCoverageByPartsPct - baseline.smtCost.basicCoverageByPartsPct
        ),
        extendedLinesBefore: baseline.smtCost.extendedUniqueLines,
        extendedLinesAfter: current.smtCost.extendedUniqueLines,
        uniqueLinesBefore: baseline.smtCost.uniqueBomLines,
        uniqueLinesAfter: current.smtCost.uniqueBomLines,
        feederFeeSavedCny,
        totalOrderSavedCny,
        totalOrderSavedUsd: round2(totalOrderSavedCny / usdRate),
        outOfStockBefore: baseline.smtCost.outOfStockLines + baseline.smtCost.lowStockLines,
        outOfStockAfter: current.smtCost.outOfStockLines + current.smtCost.lowStockLines,
        moqWasteBefore: baseline.smtCost.totalMoqWasteQty,
        moqWasteAfter: current.smtCost.totalMoqWasteQty,
        materialCostBeforeCny: baseline.smtCost.totalMaterialCostCny,
        materialCostAfterCny: current.smtCost.totalMaterialCostCny,
        landedCostBeforeCny: baseline.smtCost.totalLandedCostCny,
        landedCostAfterCny: current.smtCost.totalLandedCostCny,
        landedCostSavedCny,
        landedCostSavedUsd: round2(landedCostSavedCny / usdRate),
        primarySupplySource:
          current.supplyInfo?.primarySource ?? current.smtCost.primarySupplySource,
        avgCompressionRatioPct,
        totalTokensSaved,
        schPcbAllSynced: current.bom.every((b) => b.schPcbSynced),
        baselineFormatErrors: baseline.formatValidation.errorCount,
        finalFormatErrors: current.formatValidation.errorCount,
        newFormatErrors: finalFormatCheck.newErrorCount
      }
    };
  } finally {
    snapshotManager.cleanup();
  }
}
