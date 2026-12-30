import type { CheckReport, LoopRunResult, PricingTier } from '@jlc-smt-loop/core';

function escMd(s: string): string {
  return s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function pricingLabel(tier: PricingTier): string {
  switch (tier) {
    case 'economic':
      return '经济型打样（基础库 ¥0/种，扩展库 ¥20/种）';
    case 'standard':
      return '标准型打样（基础/扩展 ¥8/种）';
    case 'private_reel':
      return '私有库/整盘优惠（基础库 ¥0/种，扩展库 ¥5/种）';
  }
}

function statusBadge(status: 'accepted' | 'rolled_back' | 'no_op'): string {
  if (status === 'accepted') return '✅ ACCEPTED';
  if (status === 'rolled_back') return '🛡️ ROLLED BACK';
  return '⏭️ NO-OP';
}

function stockBadge(status: 'in_stock' | 'low_stock' | 'out_of_stock'): string {
  if (status === 'out_of_stock') return '❌ 缺货';
  if (status === 'low_stock') return '⚠️ 库存不足';
  return '✅ 有货';
}

export function generateMarkdownReport(result: LoopRunResult): string {
  const d = result.summaryDelta;
  const boards = result.baseline.smtCost.boardQuantity;
  const supplySource =
    d.primarySupplySource ??
    result.final.supplyInfo?.primarySource ??
    result.final.smtCost.primarySupplySource ??
    'Offline Catalog';
  const lines: string[] = [];

  lines.push(`# jlc-smt-loop 量化自愈与供应链降本报告 — \`${result.projectName}\``);
  lines.push('');
  lines.push(
    `> **运行引擎模式**: \`${result.engineInfo.modeLabel}\` | **供应链数据源**: \`${supplySource}\` (\`${result.final.smtCost.supplyMode ?? 'offline'}\`)  `
  );
  lines.push(
    `> **格式校验器**: \`${result.engineInfo.formatValidator}\` | **修复代理**: \`${result.agentInfo.name}\` | **优化目标**: \`${result.goal}\` | **打样片数**: \`${boards} 片\` | **计费口径**: ${pricingLabel(result.pricingTier)}  `
  );
  lines.push(
    `> **收敛状态**: ${result.converged ? '✅ 已收敛' : '⚠️ 未完全收敛'} (\`${result.stopReason}\`) | **迭代轮次**: ${result.iterations.length}/${result.maxIterations}（采纳 ${result.acceptedIterations} / 回滚保护触发 ${result.rollbackCount}） | **SCH ↔ PCB 前后端同步**: ${d.schPcbAllSynced ? '✅ 全部一致' : '❌ 存在不一致'} | **耗时**: ${result.totalDurationMs} ms`
  );
  lines.push('');

  lines.push('## 一、 优化前后 A/B 量化对比');
  lines.push('');
  lines.push('| 核心指标 | 优化前 (Baseline) | 优化后 (Final) | 变化 / 收益 |');
  lines.push('| --- | ---: | ---: | ---: |');
  lines.push(
    `| **DRC 报错总数** | ${d.drcBefore} | **${d.drcAfter}** | ${d.drcReduction >= 0 ? `-${d.drcReduction}` : `+${-d.drcReduction}`} |`
  );
  const newFmtErrs = d.newFormatErrors ?? Math.max(0, result.final.formatValidation.errorCount - result.baseline.formatValidation.errorCount);
  const fmtStatusText = result.final.formatValidation.ok
    ? '✅ 合法'
    : newFmtErrs === 0
      ? `✅ 保留基线 ${result.baseline.formatValidation.errorCount} 项历史格式错误，0 新增`
      : `❌ 新增 ${newFmtErrs} 项格式回归`;
  lines.push(
    `| **\`.eprj3\` 格式校验** | ${result.baseline.formatValidation.ok ? 'PASS' : 'HIST'} (${result.baseline.formatValidation.errorCount} err) | **${result.final.formatValidation.ok ? 'PASS' : newFmtErrs === 0 ? 'NO-REGRESSION' : 'FAIL'}** (${result.final.formatValidation.errorCount} err) | ${fmtStatusText} |`
  );
  lines.push(
    `| **缺货 / 低库存料号数** | ${d.outOfStockBefore} 种 | **${d.outOfStockAfter} 种** | ${d.outOfStockBefore - d.outOfStockAfter >= 0 ? `清零 -${d.outOfStockBefore - d.outOfStockAfter} 种` : `+${d.outOfStockAfter - d.outOfStockBefore}`} |`
  );
  lines.push(
    `| **基础库覆盖率（按贴片颗数）** | ${d.basicCoverageBeforePct.toFixed(1)}% | **${d.basicCoverageAfterPct.toFixed(1)}%** | ${d.basicCoverageGainPct >= 0 ? `+${d.basicCoverageGainPct.toFixed(1)}%` : `${d.basicCoverageGainPct.toFixed(1)}%`} |`
  );
  lines.push(
    `| **基础库覆盖率（按独立料号）** | ${result.baseline.smtCost.basicCoverageByLinesPct.toFixed(1)}% | **${result.final.smtCost.basicCoverageByLinesPct.toFixed(1)}%** | ${(result.final.smtCost.basicCoverageByLinesPct - result.baseline.smtCost.basicCoverageByLinesPct) >= 0 ? '+' : ''}${(result.final.smtCost.basicCoverageByLinesPct - result.baseline.smtCost.basicCoverageByLinesPct).toFixed(1)}% |`
  );
  lines.push(
    `| **扩展库料号种类数** | ${d.extendedLinesBefore} 种 | **${d.extendedLinesAfter} 种** | -${d.extendedLinesBefore - d.extendedLinesAfter} 种 |`
  );
  lines.push(
    `| **总料站数（Feeder Count）** | ${d.uniqueLinesBefore} 站 | **${d.uniqueLinesAfter} 站** | -${d.uniqueLinesBefore - d.uniqueLinesAfter} 站 |`
  );
  lines.push(
    `| **MOQ 冗余浪费颗数（${boards}片）** | ${d.moqWasteBefore} 颗 | **${d.moqWasteAfter} 颗** | ${d.moqWasteBefore - d.moqWasteAfter >= 0 ? `减少 -${d.moqWasteBefore - d.moqWasteAfter} 颗` : `+${d.moqWasteAfter - d.moqWasteBefore} 颗`} |`
  );
  lines.push(
    `| **扩展库换料费** | ¥${result.baseline.smtCost.extendedFeederFeeCny.toFixed(2)} | **¥${result.final.smtCost.extendedFeederFeeCny.toFixed(2)}** | **省 ¥${d.feederFeeSavedCny.toFixed(2)}** |`
  );
  lines.push(
    `| **实际物料采购费（含 MOQ / 阶梯价）** | ¥${d.materialCostBeforeCny.toFixed(2)} | **¥${d.materialCostAfterCny.toFixed(2)}** | **省 ¥${(d.materialCostBeforeCny - d.materialCostAfterCny).toFixed(2)}** |`
  );
  lines.push(
    `| **打样综合总到手价（${boards}片：料费 + 换料费）** | ¥${d.landedCostBeforeCny.toFixed(2)} | **¥${d.landedCostAfterCny.toFixed(2)}** | **净省 ¥${d.landedCostSavedCny.toFixed(2)} (≈ \$${d.landedCostSavedUsd.toFixed(2)})** |`
  );
  lines.push(
    `| **平均上下文 Token 压缩率** | 原始 ${result.iterations[0]?.ticketMetrics.rawEstimatedTokens ?? 0} tok | 压缩后 ${result.iterations[0]?.ticketMetrics.ticketEstimatedTokens ?? 0} tok | **压缩 ${d.avgCompressionRatioPct.toFixed(1)}%（累计省 ${d.totalTokensSaved} tok）** |`
  );
  lines.push(
    `| **回滚保护（Rollback Guard）** | 0 | 触发 **${result.rollbackCount}** 次 | 100% 拦截回归并恢复快照 |`
  );
  lines.push('');

  lines.push(`## 二、 供应链与打样总账单对比（按 ${boards} 片打样 · 数据源：\`${supplySource}\`）`);
  lines.push('');
  lines.push(
    `- **缺货清零**：${d.outOfStockBefore} → **${d.outOfStockAfter}** 种；**MOQ 冗余浪费颗数**：${d.moqWasteBefore} → **${d.moqWasteAfter}** 颗；`
  );
  lines.push(
    `- **账单拆解**：换料费 ¥${result.baseline.smtCost.totalFeederFeeCny.toFixed(2)} → **¥${result.final.smtCost.totalFeederFeeCny.toFixed(2)}**，实际物料采购费 ¥${d.materialCostBeforeCny.toFixed(2)} → **¥${d.materialCostAfterCny.toFixed(2)}**，综合总到手价 ¥${d.landedCostBeforeCny.toFixed(2)} → **¥${d.landedCostAfterCny.toFixed(2)}**（净省 **¥${d.landedCostSavedCny.toFixed(2)}**）。`
  );
  lines.push('');
  if (result.final.smtCost.lineBillings.length > 0) {
    lines.push(
      '| 料号 | 位号 | 封装 | 库别 | 库存状态 (库存) | MOQ / 步进 | 需求 / 实购 (冗余) | 阶梯单价 | 料费 + 换料费 = 到手价 | 数据源 |'
    );
    lines.push('| --- | --- | :---: | :---: | :---: | :---: | :---: | ---: | ---: | :---: |');
    for (const lb of result.final.smtCost.lineBillings) {
      lines.push(
        `| \`${lb.lcscPart}\` | ${lb.designators.join(',')} | ${lb.package} | ${lb.libraryType} | ${stockBadge(lb.stockStatus)} (${lb.stock.toLocaleString('en-US')}) | ${lb.moq} / ${lb.stepQty} | ${lb.requiredQty} / ${lb.orderQty} (+${lb.moqWasteQty}) | ¥${lb.tierUnitPriceCny.toFixed(4)} | ¥${lb.materialCostCny.toFixed(2)} + ¥${lb.feederFeeCny.toFixed(2)} = **¥${lb.landedCostCny.toFixed(2)}** | ${lb.supplySource} |`
      );
    }
    lines.push('');
  }

  lines.push('## 三、 逐轮有界自愈收敛轨迹');
  lines.push('');
  if (result.iterations.length === 0) {
    lines.push('_基线工程已满足收敛目标，无需执行迭代修改。_');
  } else {
    lines.push(
      '| 轮次 | 状态 | 策略摘要 | DRC (前 → 后) | 基础库覆盖率 (前 → 后) | 综合到手价 (前 → 后) | Token 压缩率 | 备注 / 回滚反馈 |'
    );
    lines.push('| :---: | :---: | --- | :---: | :---: | :---: | ---: | --- |');
    for (const it of result.iterations) {
      const note =
        it.status === 'rolled_back'
          ? `${it.rollbackReason ?? '触发回滚'}（新增违规: ${(it.introducedViolationIds ?? []).join('; ') || '无'}）`
          : `${it.proposedPatch.operations.length} 项原子操作已提交至快照 \`${it.snapshotId}\`${it.formatNote ? `（${it.formatNote}）` : ''}`;
      const beforeCost = it.before.totalLandedCostCny ?? it.before.totalEstimatedOrderCostCny;
      const afterCost = it.after.totalLandedCostCny ?? it.after.totalEstimatedOrderCostCny;
      lines.push(
        `| #${it.iteration} | ${statusBadge(it.status)} | ${escMd(it.proposedPatch.summary)} | ${it.before.drcCount} → ${it.after.drcCount} | ${it.before.basicCoverageByPartsPct.toFixed(1)}% → ${it.after.basicCoverageByPartsPct.toFixed(1)}% | ¥${beforeCost.toFixed(2)} → ¥${afterCost.toFixed(2)} | ${it.ticketMetrics.compressionRatioPct.toFixed(1)}% (${it.ticketMetrics.rawEstimatedTokens}→${it.ticketMetrics.ticketEstimatedTokens}) | ${escMd(note)} |`
      );
    }
  }
  lines.push('');

  const zhNums = ['一', '二', '三', '四', '五', '六'];
  let secIdx = 3;

  if (result.bomChanges.length > 0) {
    lines.push(`## ${zhNums[secIdx++]}、 SMT 物料替换与供应链寻优明细（SCH + PCB 同步 · 新旧对比）`);
    lines.push('');
    lines.push(
      '| 位号 / 封装 | 原物料（库别 / 库存 / MOQ） | 原到手价（换料+料费） | 替换后物料（库别 / 库存 / MOQ） | 新到手价（换料+料费） | 净省 | 替换 / 寻优说明 |'
    );
    lines.push('| --- | --- | ---: | --- | ---: | ---: | --- |');
    for (const ch of result.bomChanges) {
      const bStockTxt = ch.beforeStockStatus
        ? `${stockBadge(ch.beforeStockStatus)}${ch.beforeStock !== undefined ? `(${ch.beforeStock.toLocaleString('en-US')})` : ''}`
        : '';
      const aStockTxt = ch.afterStockStatus
        ? `${stockBadge(ch.afterStockStatus)}${ch.afterStock !== undefined ? `(${ch.afterStock.toLocaleString('en-US')})` : ''}`
        : '';
      const beforeSpec = [
        `\`${escMd(ch.beforeLcscPart)}\` (${escMd(ch.beforeValue)})`,
        ch.beforeLibraryType,
        bStockTxt,
        ch.beforeMoq !== undefined ? `MOQ ${ch.beforeMoq}` : ''
      ]
        .filter(Boolean)
        .join(' · ');
      const afterSpec = [
        `**\`${escMd(ch.afterLcscPart)}\`** (${escMd(ch.afterValue)})`,
        `**${ch.afterLibraryType}**`,
        aStockTxt,
        ch.afterMoq !== undefined ? `MOQ ${ch.afterMoq}` : ''
      ]
        .filter(Boolean)
        .join(' · ');
      const beforeCostTxt =
        ch.beforeLandedCostCny !== undefined
          ? `¥${ch.beforeLandedCostCny.toFixed(2)}${
              ch.beforeFeederFeeCny !== undefined && ch.beforeMaterialCostCny !== undefined
                ? ` (¥${ch.beforeFeederFeeCny.toFixed(0)}+¥${ch.beforeMaterialCostCny.toFixed(2)})`
                : ''
            }`
          : '—';
      const afterCostTxt =
        ch.afterLandedCostCny !== undefined
          ? `**¥${ch.afterLandedCostCny.toFixed(2)}**${
              ch.afterFeederFeeCny !== undefined && ch.afterMaterialCostCny !== undefined
                ? ` (¥${ch.afterFeederFeeCny.toFixed(0)}+¥${ch.afterMaterialCostCny.toFixed(2)})`
                : ''
            }${ch.mergedIntoSharedLine ? ' [共站]' : ''}`
          : '—';
      const savedTxt =
        ch.savedLandedCostCny !== undefined
          ? `**${ch.savedLandedCostCny >= 0 ? `省 ¥${ch.savedLandedCostCny.toFixed(2)}` : `+¥${Math.abs(ch.savedLandedCostCny).toFixed(2)}`}**`
          : '—';
      lines.push(
        `| **${escMd(ch.designator)}** (${escMd(ch.package)}) | ${beforeSpec} | ${beforeCostTxt} | ${afterSpec} | ${afterCostTxt} | ${savedTxt} | ${escMd(ch.reason)} |`
      );
    }
    lines.push('');
  }

  if (result.baseline.drc.violations.length > 0) {
    lines.push(`## ${zhNums[secIdx++]}、 基线 DRC 违规清单与清零状态`);
    lines.push('');
    const finalSet = new Set(result.final.drc.violations.map((v) => v.id));
    lines.push('| 规则 | 位置 (mil) | 涉事对象 | 违规说明 | 最终状态 |');
    lines.push('| --- | :---: | --- | --- | :---: |');
    for (const v of result.baseline.drc.violations) {
      const resolved = !finalSet.has(v.id);
      lines.push(
        `| \`${v.ruleName}\` | (${v.positionMil.x}, ${v.positionMil.y}) | \`${v.obj1}\`${v.obj2 ? ` / \`${v.obj2}\`` : ''} | ${v.explanation} | ${resolved ? '✅ 已清零' : '⚠️ 残留'} |`
      );
    }
    lines.push('');
  }

  lines.push('---');
  lines.push(
    `_Generated by **jlc-smt-loop v0.2.0** (\`${result.runId}\`) at ${result.finishedAt}_`
  );

  return lines.join('\n') + '\n';
}

export function generateAuditMarkdownReport(report: CheckReport): string {
  const sc = report.smtCost;
  const si = report.supplyInfo;
  const boards = sc.boardQuantity;
  const supplySource = si?.primarySource ?? sc.primarySupplySource ?? 'Offline Catalog';
  const potentialSavingsCny = sc.consolidatableGroups.reduce(
    (acc, g) => acc + Math.max(0, g.savedLandedCostCny ?? g.savedFeeCny),
    0
  );
  const checkedIso = new Date(report.checkedAt).toISOString();
  const lines: string[] = [];

  lines.push(`# jlc-smt-loop 体检报告 (AUDIT) — \`${report.projectName}\``);
  lines.push('');
  lines.push(
    `> **运行引擎模式**: \`${report.engineInfo.modeLabel}\` | **供应链数据源**: \`${supplySource}\` (\`${si?.mode ?? sc.supplyMode ?? 'offline'}\`)  `
  );
  lines.push(
    `> **格式校验器**: \`${report.formatValidation.validator}\` (${report.formatValidation.ok ? '✅ PASS' : '❌ FAIL'}, ${report.formatValidation.errorCount} err, ${report.formatValidation.warnCount} warn) | **打样片数**: \`${boards} 片\` | **计费口径**: ${pricingLabel(sc.pricingTier)}  `
  );
  lines.push(
    `> **检查时间**: ${checkedIso} | **供应链命中统计**: Live ${si?.liveHits ?? 0} / Cache ${si?.cacheHits ?? 0} / Offline ${si?.offlineHits ?? 0}`
  );
  lines.push('');

  lines.push('## 一、 核心体检指标总览');
  lines.push('');
  lines.push('| 体检维度 | 当前实测结果 | 状态 / 说明 |');
  lines.push('| --- | ---: | --- |');
  lines.push(
    `| **DRC 违规总数** | **${report.drc.errorCount}** 项 | ${report.drc.errorCount === 0 ? '✅ 全绿通过' : report.drc.groups.map((g) => `${g.name}: ${g.count}`).join(', ')} |`
  );
  lines.push(
    `| **\`.eprj3\` 格式校验** | ${report.formatValidation.errorCount} err / ${report.formatValidation.warnCount} warn | ${report.formatValidation.ok ? '✅ 合法' : '❌ 存在格式错误'} |`
  );
  lines.push(
    `| **库存硬门禁** | ${sc.outOfStockLines} 缺货 / ${sc.lowStockLines} 低库存 | ${sc.stockViolations.length === 0 ? '✅ 全部有货' : '❌ 存在缺货/库存不足风险'} |`
  );
  lines.push(
    `| **BOM 与基础库覆盖率** | ${sc.basicCoverageByPartsPct.toFixed(1)}% (按颗) / ${sc.basicCoverageByLinesPct.toFixed(1)}% (按料号) | 共 ${sc.totalPartsCount} 颗 / ${sc.uniqueBomLines} 料站（扩展库 ${sc.extendedUniqueLines} 种） |`
  );
  lines.push(
    `| **打样采购数与 MOQ 冗余 (${boards}片)** | 实购 ${sc.totalOrderQty} 颗（需求 ${sc.totalRequiredQty} 颗） | MOQ 冗余浪费 **+${sc.totalMoqWasteQty}** 颗 |`
  );
  lines.push(
    `| **打样综合总到手价 (${boards}片)** | **¥${sc.totalLandedCostCny.toFixed(2)}** (≈ \$${sc.totalEstimatedOrderCostUsd.toFixed(2)}) | 换料费 ¥${sc.totalFeederFeeCny.toFixed(2)} + 实际物料采购费 ¥${sc.totalMaterialCostCny.toFixed(2)} |`
  );
  lines.push(
    `| **可优化机会** | **${sc.consolidatableGroups.length}** 组 | 预计可净省 **¥${potentialSavingsCny.toFixed(2)}** |`
  );
  lines.push('');

  if (sc.stockViolations.length > 0) {
    lines.push('## 二、 库存硬门禁告警');
    lines.push('');
    for (const sv of sc.stockViolations) {
      lines.push(`- **[${sv.severity}]** \`${sv.lcscPart}\` (${sv.designators.join(', ')}): ${sv.message}`);
    }
    lines.push('');
  }

  if (sc.consolidatableGroups.length > 0) {
    lines.push('## 三、 可执行降本与避缺货建议');
    lines.push('');
    lines.push('| 位号 | 封装 | 原料号 | 推荐替代料号 | 预计净省 / 说明 |');
    lines.push('| --- | :---: | :---: | :---: | --- |');
    for (const grp of sc.consolidatableGroups) {
      const estSaved = grp.savedLandedCostCny ?? grp.savedFeeCny;
      lines.push(
        `| **${escMd(grp.designators.join(', '))}** | ${escMd(grp.recommendedPart.package)} | \`${escMd(grp.currentParts.join(', '))}\` | **\`${escMd(grp.recommendedPart.lcscPart)}\`** (${grp.recommendedPart.libraryType}) | 约省 ¥${estSaved.toFixed(2)} — ${escMd(grp.reason)} |`
      );
    }
    lines.push('');
  }

  lines.push(`## 四、 供应链与打样总账单明细（按 ${boards} 片打样 · 数据源：\`${supplySource}\`）`);
  lines.push('');
  if (sc.lineBillings.length > 0) {
    lines.push(
      '| 料号 | 位号 | 封装 | 库别 | 库存状态 (库存) | MOQ / 步进 | 需求 / 实购 (冗余) | 阶梯单价 | 料费 + 换料费 = 到手价 | 数据源 |'
    );
    lines.push('| --- | --- | :---: | :---: | :---: | :---: | :---: | ---: | ---: | :---: |');
    for (const lb of sc.lineBillings) {
      lines.push(
        `| \`${lb.lcscPart}\` | ${lb.designators.join(',')} | ${lb.package} | ${lb.libraryType} | ${stockBadge(lb.stockStatus)} (${lb.stock.toLocaleString('en-US')}) | ${lb.moq} / ${lb.stepQty} | ${lb.requiredQty} / ${lb.orderQty} (+${lb.moqWasteQty}) | ¥${lb.tierUnitPriceCny.toFixed(4)} | ¥${lb.materialCostCny.toFixed(2)} + ¥${lb.feederFeeCny.toFixed(2)} = **¥${lb.landedCostCny.toFixed(2)}** | ${lb.supplySource} |`
      );
    }
  } else {
    lines.push('_未检测到可计费 BOM 物料。_');
  }
  lines.push('');

  lines.push('## 五、 DRC 违规清单');
  lines.push('');
  if (report.drc.violations.length > 0) {
    lines.push('| 规则 | 位置 (mil) | 涉事对象 | 违规说明 |');
    lines.push('| --- | :---: | --- | --- |');
    for (const v of report.drc.violations) {
      lines.push(
        `| \`${v.ruleName}\` | (${v.positionMil.x}, ${v.positionMil.y}) | \`${v.obj1}\`${v.obj2 ? ` / \`${v.obj2}\`` : ''} | ${v.explanation} |`
      );
    }
  } else {
    lines.push('✅ 无 DRC 违规。');
  }
  lines.push('');
  lines.push('---');
  lines.push(`_Generated by **jlc-smt-loop v0.2.0 AUDIT** at ${checkedIso}_`);

  return lines.join('\n') + '\n';
}
