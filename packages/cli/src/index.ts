#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import {
  resolveProjectInput,
  type AdapterMode,
  type CheckReport,
  type LoopGoal,
  type LoopRunResult,
  type PricingTier,
  type SupplyMode
} from '@jlc-smt-loop/core';
import { checkProject } from '@jlc-smt-loop/checker';
import { runHealLoop } from '@jlc-smt-loop/loop';
import { writeAuditReportFiles, writeReportFiles } from '@jlc-smt-loop/reporter';
import { openInDefaultBrowser } from './open-browser.js';

export { buildOpenBrowserCommands, openInDefaultBrowser } from './open-browser.js';

function sanitizeDirSegment(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'project';
}

export function isSameOrSubPath(parentDir: string, candidateDir: string): boolean {
  const p = path.resolve(parentDir);
  const c = path.resolve(candidateDir);
  const normP = process.platform === 'win32' ? p.toLowerCase() : p;
  const normC = process.platform === 'win32' ? c.toLowerCase() : c;
  const rel = path.relative(normP, normC);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Prevents `fix` output/working directories from matching or nesting inside/around `sourceProjectDir`,
 * automatically appending `-fixed` to avoid `Cannot copy to a subdirectory of self`.
 */
export function resolveSafeFixOutDir(
  sourceProjectDir: string,
  requestedOutDir?: string,
  cwd: string = process.cwd()
): { outDir: string; relocated: boolean; originalOutDir: string } {
  const absSrc = path.resolve(sourceProjectDir);
  const originalOutDir = requestedOutDir
    ? path.resolve(cwd, requestedOutDir)
    : path.resolve(cwd, 'jlc-smt-loop-out', path.basename(absSrc));

  if (!isSameOrSubPath(absSrc, originalOutDir) && !isSameOrSubPath(originalOutDir, absSrc)) {
    return { outDir: originalOutDir, relocated: false, originalOutDir };
  }

  let candidate = isSameOrSubPath(absSrc, originalOutDir)
    ? path.join(path.dirname(absSrc), `${path.basename(absSrc)}-fixed`)
    : `${originalOutDir}-fixed`;

  while (isSameOrSubPath(absSrc, candidate) || isSameOrSubPath(candidate, absSrc)) {
    candidate = `${candidate}-fixed`;
  }

  return { outDir: candidate, relocated: true, originalOutDir };
}

async function maybeOpenReport(htmlPath: string, openFlag: boolean, silent = false): Promise<void> {
  if (!openFlag) return;
  const res = await openInDefaultBrowser(htmlPath);
  if (silent) return;
  if (res.opened) {
    console.log(`浏览器已打开 : ${res.targetPath}`);
  } else if (res.skipped) {
    console.log(`浏览器拉起   : 已跳过 (JLC_LOOP_NO_BROWSER=1) -> ${res.targetPath}`);
  } else {
    console.log(`浏览器拉起失败: ${res.error ?? '未知错误'}（请手动打开 ${res.targetPath}）`);
  }
}

export function createCliProgram(): Command {
  const program = new Command();

  program
    .name('jlc-smt-loop')
    .description('面向嘉立创EDA CLI 与 .eprj3 的 SMT 降本优化、实时供应链寻优与有界 DRC 自愈闭环引擎')
    .version('0.2.0');

  program
    .command('audit')
    .description('对 .eprj3 工程执行确定性格式校验、DRC 检查、实时库存/MOQ 与嘉立创打样综合到手价核算')
    .argument('<projectDir>', '.eprj3 工程目录或 .eprj3 清单文件路径')
    .option('-m, --mode <mode>', 'EDA 引擎模式: auto | cli | sandbox', 'auto')
    .option('-p, --pricing <tier>', '计费口径: economic | standard | private_reel', 'economic')
    .option('-b, --boards <n>', '打样板数（计算所需总颗数、MOQ 与阶梯价）', '5')
    .option('-q, --qty <n>', '打样板数别名（兼容旧参数）')
    .option('-s, --supply <mode>', '供应链模式: auto | live | offline', 'auto')
    .option('--no-cache', '忽略本地 .jlc-smt-cache.json 缓存强制在线刷新')
    .option('--min-clearance <mil>', '覆盖 DRC 最小安全间距规则（mil；默认优先读取 .epcb2 工程规则，兜底 4 mil）')
    .option('-o, --out <dir>', '体检报告输出目录（生成单文件 report.html / report.md / audit-result.json）')
    .option('--open', '直接生成单文件体检版 report.html 并用系统默认浏览器打开', false)
    .option('--json', '输出完整 JSON', false)
    .action(async (projectDir: string, opts) => {
      const boards = Math.max(1, Number(opts.qty ?? opts.boards) || 5);
      const parsedMinClearance =
        opts.minClearance !== undefined && Number.isFinite(Number(opts.minClearance))
          ? Number(opts.minClearance)
          : undefined;
      const report = await checkProject(projectDir, {
        mode: opts.mode as AdapterMode,
        pricingTier: opts.pricing as PricingTier,
        boardQuantity: boards,
        supplyMode: opts.supply as SupplyMode,
        noCache: opts.cache === false,
        minClearanceMil: parsedMinClearance
      });

      const shouldWriteReport = Boolean(opts.open || opts.out);
      let writtenAudit: ReturnType<typeof writeAuditReportFiles> | undefined;
      if (shouldWriteReport) {
        const outDir = opts.out
          ? path.resolve(opts.out)
          : path.resolve(
              process.cwd(),
              'jlc-smt-loop-out',
              `${sanitizeDirSegment(report.projectName)}-audit`
            );
        writtenAudit = writeAuditReportFiles(report, outDir);
      }

      if (opts.json) {
        const payload = writtenAudit ? { ...report, reports: writtenAudit } : report;
        process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
        if (writtenAudit && opts.open) {
          await maybeOpenReport(writtenAudit.htmlPath, true, true);
        }
        return;
      }

      const sc = report.smtCost;
      const si = report.supplyInfo;
      console.log(`=== jlc-smt-loop AUDIT: ${report.projectName} ===`);
      console.log(`运行引擎模式 : ${report.engineInfo.modeLabel}`);
      console.log(
        `供应链数据源 : ${si.primarySource} (mode=${si.mode}, live=${si.liveHits}, cache=${si.cacheHits}, offline=${si.offlineHits})`
      );
      console.log(
        `格式校验     : ${report.formatValidation.ok ? 'PASS' : 'FAIL'} (${report.formatValidation.validator}, ${report.formatValidation.errorCount} err, ${report.formatValidation.warnCount} warn)`
      );
      console.log(
        `DRC 检查     : ${report.drc.errorCount} 项错误 (${report.drc.groups.map((g) => `${g.name}:${g.count}`).join(', ') || '0 违规'})`
      );
      console.log(
        `库存门禁     : ${
          sc.stockViolations.length === 0
            ? 'PASS (全部有货)'
            : `FAIL (${sc.outOfStockLines} 缺货, ${sc.lowStockLines} 低库存)`
        }`
      );
      for (const sv of sc.stockViolations) {
        console.log(`  ! [${sv.severity}] ${sv.message}`);
      }
      console.log(
        `BOM & 基础库 : ${sc.totalPartsCount} 颗 / ${sc.uniqueBomLines} 料站 | 基础库覆盖 ${sc.basicCoverageByPartsPct}% (按颗) / ${sc.basicCoverageByLinesPct}% (按料号)`
      );
      console.log(
        `打样账单(${boards}片): 需求 ${sc.totalRequiredQty} 颗 / 实购 ${sc.totalOrderQty} 颗 (MOQ 冗余 ${sc.totalMoqWasteQty} 颗)`
      );
      console.log(
        `综合到手价   : 扩展库 ${sc.extendedUniqueLines} 种 | 换料费 ¥${sc.extendedFeederFeeCny.toFixed(2)} + 物料采购费 ¥${sc.totalMaterialCostCny.toFixed(2)} = ¥${sc.totalLandedCostCny.toFixed(2)} (≈ $${sc.totalEstimatedOrderCostUsd.toFixed(2)})`
      );
      if (sc.consolidatableGroups.length > 0) {
        console.log(`可优化降本/避缺货组 : ${sc.consolidatableGroups.length} 组`);
        for (const grp of sc.consolidatableGroups) {
          console.log(
            `  - [${grp.designators.join(',')}] -> ${grp.recommendedPart.lcscPart}: ${grp.reason}`
          );
        }
      }
      if (writtenAudit) {
        console.log(`体检报告     : ${writtenAudit.markdownPath}`);
        console.log(`可视化报告   : ${writtenAudit.htmlPath}`);
        await maybeOpenReport(writtenAudit.htmlPath, Boolean(opts.open));
      } else {
        console.log(`提示         : 追加 --open 可直接生成可视化体检 report.html 并在默认浏览器查看`);
      }
    });

  program
    .command('fix')
    .description('启动有界自愈与供应链综合到手价寻优闭环（Snapshot -> Check -> Compress -> Patch -> Re-verify + Rollback Guard）')
    .argument('<projectDir>', '.eprj3 工程目录或 .eprj3 清单文件路径')
    .option('-m, --mode <mode>', 'EDA 引擎模式: auto | cli | sandbox', 'auto')
    .option('-a, --agent <agent>', '修复代理: rule | llm | auto', 'rule')
    .option('-g, --goal <goal>', '优化目标: all | drc | smt', 'all')
    .option('-i, --max-iterations <n>', '最大迭代轮次（有界保护）', '5')
    .option('-p, --pricing <tier>', '计费口径: economic | standard | private_reel', 'economic')
    .option('-b, --boards <n>', '打样板数', '5')
    .option('-q, --qty <n>', '打样板数别名（兼容旧参数）')
    .option('-s, --supply <mode>', '供应链模式: auto | live | offline', 'auto')
    .option('--no-cache', '忽略本地 .jlc-smt-cache.json 缓存强制在线刷新')
    .option('--min-clearance <mil>', '覆盖 DRC 最小安全间距规则（mil；默认优先读取 .epcb2 工程规则，兜底 4 mil）')
    .option('-o, --out <dir>', '报告与修复产物输出目录')
    .option('--open', '修复完成后自动用系统默认浏览器打开 report.html', false)
    .option('--in-place', '直接原地修改目标工程（默认输出到独立副本）', false)
    .option('--json', '输出完整 JSON 结果', false)
    .action(async (projectDir: string, opts) => {
      const absSrc = resolveProjectInput(projectDir).projectDir;
      const boards = Math.max(1, Number(opts.qty ?? opts.boards) || 5);
      const parsedMinClearance =
        opts.minClearance !== undefined && Number.isFinite(Number(opts.minClearance))
          ? Number(opts.minClearance)
          : undefined;
      const safeOut = resolveSafeFixOutDir(absSrc, opts.out);
      const outDir = safeOut.outDir;
      const workingDir = opts.inPlace ? undefined : path.join(outDir, 'fixed-project');

      const result = await runHealLoop(absSrc, {
        mode: opts.mode as AdapterMode,
        agent: opts.agent as 'rule' | 'llm' | 'auto',
        goal: opts.goal as LoopGoal,
        maxIterations: Number(opts.maxIterations) || 5,
        pricingTier: opts.pricing as PricingTier,
        boardQuantity: boards,
        supplyMode: opts.supply as SupplyMode,
        noCache: opts.cache === false,
        minClearanceMil: parsedMinClearance,
        inPlace: Boolean(opts.inPlace),
        workingDir
      });

      const written = writeReportFiles(result, outDir);

      if (opts.json) {
        process.stdout.write(`${JSON.stringify({ result, reports: written }, null, 2)}\n`);
        if (opts.open) {
          await maybeOpenReport(written.htmlPath, true, true);
        }
        return;
      }

      const d = result.summaryDelta;
      console.log(`=== jlc-smt-loop FIX: ${result.projectName} ===`);
      if (safeOut.relocated) {
        console.log(`输出目录避让 : 检测到与源工程路径重叠，已自动切换至 ${outDir}`);
      }
      console.log(`运行引擎模式 : ${result.engineInfo.modeLabel}`);
      console.log(`供应链数据源 : ${d.primarySupplySource} (${boards} 片打样)`);
      console.log(`修复代理     : ${result.agentInfo.name}`);
      console.log(
        `收敛结果     : ${result.converged ? 'CONVERGED ✅' : 'NOT CONVERGED ⚠️'} (${result.stopReason}) | 迭代 ${result.iterations.length}/${result.maxIterations} | 回滚拦截 ${result.rollbackCount} 次`
      );
      if ((d.baselineFormatErrors ?? 0) > 0 && (d.newFormatErrors ?? 0) === 0) {
        console.log(
          `格式回归门禁 : PASS（保留基线 ${d.baselineFormatErrors} 项历史格式错误，0 新增）`
        );
      }
      console.log(`DRC 变化     : ${d.drcBefore} -> ${d.drcAfter}`);
      console.log(
        `库存与 MOQ   : 缺货 ${d.outOfStockBefore} -> ${d.outOfStockAfter} | MOQ 冗余 ${d.moqWasteBefore} -> ${d.moqWasteAfter} 颗`
      );
      console.log(
        `基础库覆盖率 : ${d.basicCoverageBeforePct.toFixed(1)}% -> ${d.basicCoverageAfterPct.toFixed(1)}% (+${d.basicCoverageGainPct.toFixed(1)}%)`
      );
      console.log(
        `综合到手降本 : ¥${d.landedCostBeforeCny.toFixed(2)} -> ¥${d.landedCostAfterCny.toFixed(2)} (净省 ¥${d.landedCostSavedCny.toFixed(2)} | 换料费省 ¥${d.feederFeeSavedCny.toFixed(2)} | SCH↔PCB 同步: ${d.schPcbAllSynced ? 'OK' : 'MISMATCH'})`
      );
      console.log(
        `上下文压缩   : 平均 ${d.avgCompressionRatioPct.toFixed(1)}% (累计省 ${d.totalTokensSaved} tokens)`
      );
      console.log(`报告路径     : ${written.markdownPath}`);
      console.log(`可视化报告   : ${written.htmlPath}`);
      await maybeOpenReport(written.htmlPath, Boolean(opts.open));
    });

  program
    .command('report')
    .description('从 run-result.json 或 audit-result.json 生成 Markdown 与单文件可视化 HTML 报告')
    .argument('<resultJson>', 'run-result.json 或 audit-result.json 文件路径')
    .option('-o, --out <dir>', '报告输出目录（默认与 JSON 同目录）')
    .option('--open', '生成完成后自动用系统默认浏览器打开 report.html', false)
    .action(async (resultJson: string, opts) => {
      const absJson = path.resolve(resultJson);
      const raw = fs.readFileSync(absJson, 'utf8');
      const parsed = JSON.parse(raw) as LoopRunResult | CheckReport;
      const outDir = opts.out ? path.resolve(opts.out) : path.dirname(absJson);

      if ('iterations' in parsed && 'baseline' in parsed) {
        const written = writeReportFiles(parsed, outDir);
        console.log(`Generated Markdown report: ${written.markdownPath}`);
        console.log(`Generated HTML report    : ${written.htmlPath}`);
        await maybeOpenReport(written.htmlPath, Boolean(opts.open));
      } else {
        const written = writeAuditReportFiles(parsed, outDir);
        console.log(`Generated Audit Markdown report: ${written.markdownPath}`);
        console.log(`Generated Audit HTML report    : ${written.htmlPath}`);
        await maybeOpenReport(written.htmlPath, Boolean(opts.open));
      }
    });

  return program;
}

// Execute when invoked directly (including via npm workspace symlinks / npx)
function isDirectExecution(): boolean {
  if (!process.argv[1]) return false;
  try {
    const argvReal = fs.realpathSync(path.resolve(process.argv[1])).toLowerCase();
    const selfReal = fs.realpathSync(fileURLToPath(import.meta.url)).toLowerCase();
    return argvReal === selfReal;
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  createCliProgram()
    .parseAsync(process.argv)
    .catch((err) => {
      console.error(`jlc-smt-loop error: ${(err as Error).message}`);
      process.exit(1);
    });
}
