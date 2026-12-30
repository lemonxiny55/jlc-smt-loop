import type { CheckReport, LoopRunResult } from '@jlc-smt-loop/core';

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildDrcConvergenceSvg(result: LoopRunResult): string {
  const width = 540;
  const height = 240;
  const padL = 48;
  const padR = 24;
  const padT = 26;
  const padB = 42;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  interface Point {
    label: string;
    acceptedY: number;
    attemptedY?: number;
    rolledBack: boolean;
  }

  const points: Point[] = [
    { label: 'Iter 0', acceptedY: result.baseline.drc.errorCount, rolledBack: false }
  ];
  for (const it of result.iterations) {
    if (it.status === 'rolled_back') {
      points.push({
        label: `Iter ${it.iteration}`,
        acceptedY: it.before.drcCount,
        attemptedY: it.after.drcCount,
        rolledBack: true
      });
    } else {
      points.push({
        label: `Iter ${it.iteration}`,
        acceptedY: it.after.drcCount,
        rolledBack: false
      });
    }
  }

  const maxY = Math.max(
    4,
    ...points.map((p) => Math.max(p.acceptedY, p.attemptedY ?? 0))
  );
  const stepX = points.length > 1 ? plotW / (points.length - 1) : plotW;
  const mapX = (i: number) => padL + i * stepX;
  const mapY = (v: number) => padT + plotH - (v / maxY) * plotH;

  const gridLines: string[] = [];
  const yTicks = 4;
  for (let i = 0; i <= yTicks; i++) {
    const val = Math.round((maxY / yTicks) * i);
    const y = mapY(val);
    gridLines.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="#334155" stroke-dasharray="3,3" stroke-width="1"/>` +
        `<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-size="11">${val}</text>`
    );
  }

  const polyPoints = points
    .map((p, i) => `${mapX(i).toFixed(1)},${mapY(p.acceptedY).toFixed(1)}`)
    .join(' ');

  const markers: string[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const x = mapX(i);
    const y = mapY(p.acceptedY);

    if (p.rolledBack && p.attemptedY !== undefined) {
      const prevX = mapX(i - 1);
      const prevY = mapY(points[i - 1].acceptedY);
      const attY = mapY(p.attemptedY);
      markers.push(
        `<line x1="${prevX.toFixed(1)}" y1="${prevY.toFixed(1)}" x2="${x.toFixed(1)}" y2="${attY.toFixed(1)}" stroke="#f59e0b" stroke-width="2" stroke-dasharray="5,3"/>`,
        `<line x1="${x.toFixed(1)}" y1="${attY.toFixed(1)}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#ef4444" stroke-width="1.5" stroke-dasharray="2,2"/>`,
        `<circle cx="${x.toFixed(1)}" cy="${attY.toFixed(1)}" r="5.5" fill="#ef4444" stroke="#0f172a" stroke-width="2"/>`,
        `<text x="${x.toFixed(1)}" y="${(attY - 10).toFixed(1)}" text-anchor="middle" fill="#fbbf24" font-size="10" font-weight="600">回滚拦截 (${p.attemptedY})</text>`
      );
    }

    markers.push(
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5" fill="${p.acceptedY === 0 ? '#10b981' : '#38bdf8'}" stroke="#0f172a" stroke-width="2"/>`,
      `<text x="${x.toFixed(1)}" y="${(y + (p.rolledBack ? 16 : -10)).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" font-size="11" font-weight="600">${p.acceptedY}</text>`,
      `<text x="${x.toFixed(1)}" y="${height - 14}" text-anchor="middle" fill="#94a3b8" font-size="11">${esc(p.label)}</text>`
    );
  }

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <rect x="0" y="0" width="${width}" height="${height}" rx="10" fill="#0f172a"/>
    ${gridLines.join('\n')}
    <polyline fill="none" stroke="#38bdf8" stroke-width="2.8" points="${polyPoints}"/>
    ${markers.join('\n')}
  </svg>`;
}

function buildTokenCompressionSvg(result: LoopRunResult): string {
  const width = 540;
  const height = 240;
  const padL = 56;
  const padR = 24;
  const padT = 28;
  const padB = 42;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const first = result.iterations[0]?.ticketMetrics;
  const rawTok = first?.rawEstimatedTokens ?? 0;
  const compTok = first?.ticketEstimatedTokens ?? 0;
  const maxVal = Math.max(100, rawTok);

  const bars = [
    { label: '原始 .eprj3 + 报错全量', value: rawTok, color: '#64748b' },
    { label: 'RepairTicket 极简工单', value: compTok, color: '#10b981' }
  ];

  const barW = 96;
  const gap = (plotW - barW * bars.length) / (bars.length + 1);

  const svgBars = bars.map((b, idx) => {
    const x = padL + gap * (idx + 1) + barW * idx;
    const h = Math.max(4, (b.value / maxVal) * plotH);
    const y = padT + plotH - h;
    return `
      <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW}" height="${h.toFixed(1)}" rx="6" fill="${b.color}"/>
      <text x="${(x + barW / 2).toFixed(1)}" y="${(y - 8).toFixed(1)}" text-anchor="middle" fill="#f8fafc" font-size="12" font-weight="700">${b.value} tok</text>
      <text x="${(x + barW / 2).toFixed(1)}" y="${height - 14}" text-anchor="middle" fill="#cbd5e1" font-size="11">${esc(b.label)}</text>
    `;
  });

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <rect x="0" y="0" width="${width}" height="${height}" rx="10" fill="#0f172a"/>
    <line x1="${padL}" y1="${padT + plotH}" x2="${width - padR}" y2="${padT + plotH}" stroke="#334155" stroke-width="1"/>
    ${svgBars.join('\n')}
    <text x="${width - padR}" y="20" text-anchor="end" fill="#34d399" font-size="12" font-weight="700">平均压缩率: ${result.summaryDelta.avgCompressionRatioPct.toFixed(1)}%</text>
  </svg>`;
}

/**
 * Stacked Bar Chart comparing Total Landed Cost (Feeder Fee + Actual Material Purchase Cost incl. MOQ)
 */
function buildLandedCostStackedSvg(result: LoopRunResult): string {
  const width = 540;
  const height = 268;
  const padL = 56;
  const padR = 24;
  const padT = 64;
  const padB = 44;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const feederBefore = result.baseline.smtCost.totalFeederFeeCny;
  const matBefore = result.summaryDelta.materialCostBeforeCny ?? 0;
  const totalBefore = result.summaryDelta.landedCostBeforeCny ?? feederBefore + matBefore;

  const feederAfter = result.final.smtCost.totalFeederFeeCny;
  const matAfter = result.summaryDelta.materialCostAfterCny ?? 0;
  const totalAfter = result.summaryDelta.landedCostAfterCny ?? feederAfter + matAfter;

  const maxV = Math.max(40, totalBefore, totalAfter);
  const bw = 96;
  const x1 = padL + plotW * 0.25 - bw / 2;
  const x2 = padL + plotW * 0.75 - bw / 2;
  const baseY = padT + plotH;

  const drawStack = (x: number, mat: number, feeder: number, total: number, label: string) => {
    const hMat = (mat / maxV) * plotH;
    const hFee = (feeder / maxV) * plotH;
    const yMat = baseY - hMat;
    const yFee = yMat - hFee;
    const topY = Math.min(yMat, yFee);
    return `
      ${hMat > 0.5 ? `<rect x="${x.toFixed(1)}" y="${yMat.toFixed(1)}" width="${bw}" height="${Math.max(2, hMat).toFixed(1)}" rx="3" fill="#38bdf8"/>` : ''}
      ${hFee > 0.5 ? `<rect x="${x.toFixed(1)}" y="${yFee.toFixed(1)}" width="${bw}" height="${Math.max(2, hFee).toFixed(1)}" rx="3" fill="#f97316"/>` : ''}
      <text x="${(x + bw / 2).toFixed(1)}" y="${(topY - 10).toFixed(1)}" text-anchor="middle" fill="#f8fafc" font-size="12" font-weight="700">¥${total.toFixed(2)}</text>
      <text x="${(x + bw / 2).toFixed(1)}" y="${height - 14}" text-anchor="middle" fill="#cbd5e1" font-size="11">${esc(label)}</text>
    `;
  };

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <rect x="0" y="0" width="${width}" height="${height}" rx="10" fill="#0f172a"/>
    <rect x="${padL}" y="14" width="10" height="10" rx="2" fill="#f97316"/>
    <text x="${padL + 15}" y="23" fill="#94a3b8" font-size="10">扩展库换料费</text>
    <rect x="${padL + 92}" y="14" width="10" height="10" rx="2" fill="#38bdf8"/>
    <text x="${padL + 107}" y="23" fill="#94a3b8" font-size="10">实际物料采购费(含MOQ)</text>
    <text x="${width - padR}" y="23" text-anchor="end" fill="#4ade80" font-size="12" font-weight="700">合计净省 ¥${(result.summaryDelta.landedCostSavedCny ?? result.summaryDelta.totalOrderSavedCny).toFixed(2)}</text>
    <line x1="${padL}" y1="36" x2="${width - padR}" y2="36" stroke="#1e293b" stroke-width="1"/>
    <line x1="${padL}" y1="${baseY}" x2="${width - padR}" y2="${baseY}" stroke="#334155" stroke-width="1"/>
    ${drawStack(x1, matBefore, feederBefore, totalBefore, `优化前 (${result.baseline.smtCost.boardQuantity}片)`)}
    ${drawStack(x2, matAfter, feederAfter, totalAfter, `优化后 (${result.final.smtCost.boardQuantity}片)`)}
  </svg>`;
}

/**
 * Generates a single-file, zero-external-dependency HTML report with embedded SVG charts.
 */
export function generateHtmlReport(result: LoopRunResult): string {
  const d = result.summaryDelta;
  const boards = result.baseline.smtCost.boardQuantity;
  const supplySource =
    d.primarySupplySource ??
    result.final.supplyInfo?.primarySource ??
    result.final.smtCost.primarySupplySource ??
    'Offline Catalog';

  const iterRows = result.iterations
    .map((it) => {
      const badgeClass =
        it.status === 'accepted'
          ? 'badge-ok'
          : it.status === 'rolled_back'
            ? 'badge-warn'
            : 'badge-muted';
      const statusText =
        it.status === 'accepted'
          ? 'ACCEPTED'
          : it.status === 'rolled_back'
            ? 'ROLLED BACK'
            : 'NO-OP';
      const opsHtml = it.proposedPatch.operations
        .map((op) => `<li><code>${esc(op.op)}</code>: ${esc(op.reason)}</li>`)
        .join('');
      const rbHtml =
        it.status === 'rolled_back'
          ? `<div class="rb-note">🛡️ ${esc(it.rollbackReason ?? '回滚保护已恢复快照')}${
              it.introducedViolationIds?.length
                ? `<br/>拦截新违规: <code>${esc(it.introducedViolationIds.join(', '))}</code>`
                : ''
            }</div>`
          : it.formatNote
            ? `<div class="muted" style="margin-top:4px">ℹ️ ${esc(it.formatNote)}</div>`
            : '';
      const beforeCost = it.before.totalLandedCostCny ?? it.before.totalEstimatedOrderCostCny;
      const afterCost = it.after.totalLandedCostCny ?? it.after.totalEstimatedOrderCostCny;
      return `<tr>
        <td><strong>#${it.iteration}</strong></td>
        <td><span class="badge ${badgeClass}">${statusText}</span></td>
        <td>
          <div><strong>${esc(it.proposedPatch.summary)}</strong></div>
          <ul class="op-list">${opsHtml}</ul>
          ${rbHtml}
        </td>
        <td class="num">${it.before.drcCount} → <strong>${it.after.drcCount}</strong></td>
        <td class="num">${it.before.basicCoverageByPartsPct.toFixed(1)}% → <strong>${it.after.basicCoverageByPartsPct.toFixed(1)}%</strong></td>
        <td class="num">¥${beforeCost.toFixed(2)} → <strong>¥${afterCost.toFixed(2)}</strong></td>
        <td class="num">${it.ticketMetrics.compressionRatioPct.toFixed(1)}%<br/><span class="muted">${it.ticketMetrics.rawEstimatedTokens}→${it.ticketMetrics.ticketEstimatedTokens}</span></td>
      </tr>`;
    })
    .join('\n');

  const billingRows = (result.final.smtCost.lineBillings ?? [])
    .map((lb) => {
      const stCls =
        lb.stockStatus === 'in_stock'
          ? 'badge-ok'
          : lb.stockStatus === 'low_stock'
            ? 'badge-warn'
            : 'badge-err';
      const stText =
        lb.stockStatus === 'in_stock'
          ? '有货'
          : lb.stockStatus === 'low_stock'
            ? '低库存'
            : '缺货';
      return `<tr>
        <td><code class="${lb.libraryType === 'basic' ? 'basic-code' : ''}">${esc(lb.lcscPart)}</code></td>
        <td><strong>${esc(lb.designators.join(','))}</strong></td>
        <td>${esc(lb.package)}</td>
        <td><span class="badge ${lb.libraryType === 'basic' ? 'badge-ok' : 'badge-muted'}">${esc(lb.libraryType)}</span></td>
        <td><span class="badge ${stCls}">${stText}</span> <span class="muted">${lb.stock.toLocaleString('en-US')}</span></td>
        <td class="num">${lb.moq} / ${lb.stepQty}</td>
        <td class="num">${lb.requiredQty} / <strong>${lb.orderQty}</strong> <span class="muted">(+${lb.moqWasteQty})</span></td>
        <td class="num">¥${lb.tierUnitPriceCny.toFixed(4)}</td>
        <td class="num">¥${lb.materialCostCny.toFixed(2)} + ¥${lb.feederFeeCny.toFixed(2)} = <strong>¥${lb.landedCostCny.toFixed(2)}</strong></td>
        <td><span class="muted">${esc(lb.supplySource)}</span></td>
      </tr>`;
    })
    .join('\n');

  const stockPillHtml = (status?: 'in_stock' | 'low_stock' | 'out_of_stock', stock?: number) => {
    if (!status && stock === undefined) return '';
    const cls =
      status === 'out_of_stock'
        ? 'badge-err'
        : status === 'low_stock'
          ? 'badge-warn'
          : 'badge-ok';
    const label =
      status === 'out_of_stock' ? '缺货' : status === 'low_stock' ? '低库存' : '有货';
    const stockTxt = stock !== undefined ? ` (${stock.toLocaleString('en-US')})` : '';
    return `<span class="badge ${cls}">${label}</span><span class="muted">${stockTxt}</span>`;
  };

  const formatCostCell = (
    landed?: number,
    feeder?: number,
    mat?: number,
    sharedNote?: boolean
  ) => {
    if (landed === undefined) return '<span class="muted">—</span>';
    const parts: string[] = [];
    if (feeder !== undefined) parts.push(`换料 ¥${feeder.toFixed(2)}`);
    if (mat !== undefined) parts.push(`料 ¥${mat.toFixed(2)}`);
    return `<strong>¥${landed.toFixed(2)}</strong>${
      parts.length > 0 ? `<br/><span class="muted">${parts.join(' + ')}</span>` : ''
    }${sharedNote ? `<br/><span class="muted">(并入共站全行)</span>` : ''}`;
  };

  const bomRows = result.bomChanges
    .map((c) => {
      const beforeMeta: string[] = [];
      const bStock = stockPillHtml(c.beforeStockStatus, c.beforeStock);
      if (bStock) beforeMeta.push(bStock);
      if (c.beforeMoq !== undefined) beforeMeta.push(`<span class="muted">MOQ ${c.beforeMoq}</span>`);

      const afterMeta: string[] = [];
      const aStock = stockPillHtml(c.afterStockStatus, c.afterStock);
      if (aStock) afterMeta.push(aStock);
      if (c.afterMoq !== undefined) afterMeta.push(`<span class="muted">MOQ ${c.afterMoq}</span>`);

      const savedHtml =
        c.savedLandedCostCny !== undefined
          ? `<span class="badge ${c.savedLandedCostCny >= 0 ? 'badge-ok' : 'badge-warn'}">${
              c.savedLandedCostCny >= 0
                ? `省 ¥${c.savedLandedCostCny.toFixed(2)}`
                : `+¥${Math.abs(c.savedLandedCostCny).toFixed(2)}`
            }</span>`
          : '<span class="muted">—</span>';

      return `<tr>
      <td><strong>${esc(c.designator)}</strong><br/><span class="muted">${esc(c.package)}</span></td>
      <td>
        <div><code>${esc(c.beforeLcscPart)}</code> (${esc(c.beforeValue)}) <span class="badge badge-muted">${esc(c.beforeLibraryType)}</span></div>
        ${beforeMeta.length > 0 ? `<div style="margin-top:4px">${beforeMeta.join(' · ')}</div>` : ''}
      </td>
      <td class="num">${formatCostCell(c.beforeLandedCostCny, c.beforeFeederFeeCny, c.beforeMaterialCostCny)}</td>
      <td>
        <div><code class="basic-code">${esc(c.afterLcscPart)}</code> (${esc(c.afterValue)}) <span class="badge badge-ok">${esc(c.afterLibraryType)}</span></div>
        ${afterMeta.length > 0 ? `<div style="margin-top:4px">${afterMeta.join(' · ')}</div>` : ''}
      </td>
      <td class="num">${formatCostCell(c.afterLandedCostCny, c.afterFeederFeeCny, c.afterMaterialCostCny, c.mergedIntoSharedLine)}</td>
      <td class="num">${savedHtml}</td>
      <td>${esc(c.reason)}</td>
    </tr>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>jlc-smt-loop Report — ${esc(result.projectName)}</title>
  <style>
    :root {
      --bg: #020617;
      --panel: #0f172a;
      --panel-2: #1e293b;
      --border: #334155;
      --text: #f8fafc;
      --muted: #94a3b8;
      --accent: #38bdf8;
      --ok: #10b981;
      --warn: #f59e0b;
      --err: #ef4444;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px 20px 56px;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      line-height: 1.55;
    }
    .container { max-width: 1220px; margin: 0 auto; }
    header {
      background: linear-gradient(135deg, #0f172a 0%, #172554 100%);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 22px 26px;
      margin-bottom: 22px;
    }
    h1 { margin: 0 0 10px; font-size: 24px; letter-spacing: -0.02em; }
    h2 { margin: 28px 0 12px; font-size: 18px; color: #e2e8f0; }
    .meta-strip { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 8px; }
    .pill {
      display: inline-flex; align-items: center; gap: 6px;
      background: rgba(15, 23, 42, 0.78); border: 1px solid var(--border);
      border-radius: 999px; padding: 4px 12px; font-size: 12px; color: #cbd5e1;
    }
    .pill strong { color: var(--accent); }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 14px;
      margin-bottom: 22px;
    }
    .kpi {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px 18px;
    }
    .kpi .label { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .kpi .val { font-size: 24px; font-weight: 800; margin: 6px 0 2px; }
    .kpi .sub { font-size: 12px; color: #cbd5e1; }
    .ok-text { color: var(--ok); }
    .accent-text { color: var(--accent); }
    .warn-text { color: var(--warn); }
    .charts-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
      gap: 16px;
      margin-bottom: 24px;
    }
    .card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px;
    }
    .card h3 { margin: 0 0 10px; font-size: 14px; color: #cbd5e1; }
    table {
      width: 100%;
      border-collapse: collapse;
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
      font-size: 13px;
    }
    th, td {
      padding: 10px 12px;
      border-bottom: 1px solid #1e293b;
      text-align: left;
      vertical-align: top;
    }
    th { background: var(--panel-2); color: #cbd5e1; font-weight: 600; }
    td.num { text-align: right; white-space: nowrap; }
    .muted { color: var(--muted); font-size: 11px; }
    .badge {
      display: inline-block; padding: 2px 8px; border-radius: 6px;
      font-size: 11px; font-weight: 700;
    }
    .badge-ok { background: rgba(16,185,129,0.18); color: #34d399; border: 1px solid rgba(16,185,129,0.4); }
    .badge-warn { background: rgba(245,158,11,0.18); color: #fbbf24; border: 1px solid rgba(245,158,11,0.4); }
    .badge-err { background: rgba(239,68,68,0.18); color: #f87171; border: 1px solid rgba(239,68,68,0.4); }
    .badge-muted { background: rgba(148,163,184,0.15); color: #cbd5e1; }
    .op-list { margin: 6px 0 0; padding-left: 18px; color: #cbd5e1; font-size: 12px; }
    .rb-note {
      margin-top: 8px; padding: 8px 10px; border-radius: 8px;
      background: rgba(239,68,68,0.12); border: 1px solid rgba(239,68,68,0.35);
      color: #fca5a5; font-size: 12px;
    }
    code {
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      background: #1e293b; padding: 1px 5px; border-radius: 4px; font-size: 12px;
    }
    .basic-code { color: #34d399; }
    footer { margin-top: 32px; text-align: center; color: var(--muted); font-size: 12px; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>jlc-smt-loop v0.2.0 — ${esc(result.projectName)}</h1>
      <div class="meta-strip">
        <span class="pill">运行引擎模式: <strong>${esc(result.engineInfo.modeLabel)}</strong></span>
        <span class="pill">供应链数据源: <strong>${esc(supplySource)}</strong></span>
        <span class="pill">打样片数: <strong>${boards} 片</strong></span>
        <span class="pill">格式校验器: <strong>${esc(result.engineInfo.formatValidator)}</strong></span>
        <span class="pill">SCH↔PCB 同步: <strong>${d.schPcbAllSynced ? '✅ 100% 一致' : '❌ 异常'}</strong></span>
        <span class="pill">收敛状态: <strong>${result.converged ? '✅ 已收敛' : '⚠️ 未收敛'} (${esc(result.stopReason)})</strong></span>
      </div>
    </header>

    <section class="kpi-grid">
      <div class="kpi">
        <div class="label">DRC 报错收敛</div>
        <div class="val ${d.drcAfter === 0 ? 'ok-text' : 'warn-text'}">${d.drcBefore} → ${d.drcAfter}</div>
        <div class="sub">减少 ${d.drcReduction} 项 | 回滚拦截 ${result.rollbackCount} 次</div>
      </div>
      <div class="kpi">
        <div class="label">缺货风险与 MOQ 冗余</div>
        <div class="val ${d.outOfStockAfter === 0 ? 'ok-text' : 'warn-text'}">缺货 ${d.outOfStockBefore} → ${d.outOfStockAfter}</div>
        <div class="sub">MOQ 冗余浪费 ${d.moqWasteBefore} → ${d.moqWasteAfter} 颗</div>
      </div>
      <div class="kpi">
        <div class="label">打样综合总到手价 (${boards}片)</div>
        <div class="val ok-text">省 ¥${(d.landedCostSavedCny ?? d.totalOrderSavedCny).toFixed(2)}</div>
        <div class="sub">¥${(d.landedCostBeforeCny ?? 0).toFixed(2)} → ¥${(d.landedCostAfterCny ?? 0).toFixed(2)}（换料费省 ¥${d.feederFeeSavedCny.toFixed(2)}）</div>
      </div>
      <div class="kpi">
        <div class="label">基础库覆盖 &amp; Token 压缩</div>
        <div class="val accent-text">${d.basicCoverageBeforePct.toFixed(1)}% → ${d.basicCoverageAfterPct.toFixed(1)}%</div>
        <div class="sub">上下文压缩 ${d.avgCompressionRatioPct.toFixed(1)}% | 料站 ${d.uniqueLinesBefore} → ${d.uniqueLinesAfter}</div>
      </div>
    </section>

    <section class="charts-grid">
      <div class="card">
        <h3>📉 DRC 报错逐轮收敛曲线（含回滚拦截轨迹）</h3>
        ${buildDrcConvergenceSvg(result)}
      </div>
      <div class="card">
        <h3>💰 供应链与打样总账单对比（换料费 + 实际物料采购费）</h3>
        ${buildLandedCostStackedSvg(result)}
      </div>
      <div class="card">
        <h3>🗜️ RepairTicket 上下文 Token 压缩对比</h3>
        ${buildTokenCompressionSvg(result)}
      </div>
    </section>

    <h2>供应链与打样总账单明细（按 ${boards} 片打样 · ${esc(supplySource)}）</h2>
    <table>
      <thead>
        <tr>
          <th>料号</th>
          <th>位号</th>
          <th>封装</th>
          <th>库别</th>
          <th>库存状态</th>
          <th style="text-align:right">MOQ / 步进</th>
          <th style="text-align:right">需求 / 实购 (冗余)</th>
          <th style="text-align:right">阶梯单价</th>
          <th style="text-align:right">料费 + 换料费 = 到手价</th>
          <th>数据源</th>
        </tr>
      </thead>
      <tbody>
        ${billingRows || '<tr><td colspan="10" class="muted">无 BOM 计费项。</td></tr>'}
      </tbody>
    </table>

    <h2>逐轮迭代与回滚保护审计日志</h2>
    <table>
      <thead>
        <tr>
          <th>轮次</th>
          <th>状态</th>
          <th>补丁策略与原子操作</th>
          <th style="text-align:right">DRC</th>
          <th style="text-align:right">基础库覆盖</th>
          <th style="text-align:right">综合到手价</th>
          <th style="text-align:right">Token 压缩</th>
        </tr>
      </thead>
      <tbody>
        ${iterRows || '<tr><td colspan="7" class="muted">基线已收敛，无需迭代。</td></tr>'}
      </tbody>
    </table>

    ${
      result.bomChanges.length > 0
        ? `<h2>SMT 物料替换与供应链寻优清单（SCH + PCB 同步更新 · 新旧对比）</h2>
    <table>
      <thead>
        <tr>
          <th>位号 / 封装</th>
          <th>原物料（库存 / MOQ）</th>
          <th style="text-align:right">原到手价</th>
          <th>替换后物料（库存 / MOQ）</th>
          <th style="text-align:right">新到手价</th>
          <th style="text-align:right">净省</th>
          <th>降本 / 避缺货说明</th>
        </tr>
      </thead>
      <tbody>${bomRows}</tbody>
    </table>`
        : ''
    }

    <footer>
      jlc-smt-loop v0.2.0 (${esc(result.runId)}) • Engine: ${esc(result.engineInfo.modeLabel)} • Supply: ${esc(supplySource)} • Total time: ${result.totalDurationMs} ms • ${esc(result.finishedAt)}
    </footer>
  </div>
</body>
</html>
`;
}

function buildAuditCostProjectionSvg(report: CheckReport): string {
  const width = 540;
  const height = 268;
  const padL = 56;
  const padR = 24;
  const padT = 64;
  const padB = 44;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const sc = report.smtCost;
  const curFeeder = sc.totalFeederFeeCny;
  const curMat = sc.totalMaterialCostCny;
  const curTotal = sc.totalLandedCostCny;

  const potentialSavings = Math.min(
    curTotal,
    sc.consolidatableGroups.reduce(
      (acc, g) => acc + Math.max(0, g.savedLandedCostCny ?? g.savedFeeCny),
      0
    )
  );
  const projectedTotal = Math.max(0, Number((curTotal - potentialSavings).toFixed(2)));
  const estFeederSaved = Math.min(curFeeder, potentialSavings);
  const projFeeder = Math.max(0, curFeeder - estFeederSaved);
  const projMat = Math.max(0, projectedTotal - projFeeder);

  const maxV = Math.max(40, curTotal, projectedTotal);
  const bw = 96;
  const x1 = padL + plotW * 0.25 - bw / 2;
  const x2 = padL + plotW * 0.75 - bw / 2;
  const baseY = padT + plotH;

  const drawStack = (x: number, mat: number, feeder: number, total: number, label: string) => {
    const hMat = (mat / maxV) * plotH;
    const hFee = (feeder / maxV) * plotH;
    const yMat = baseY - hMat;
    const yFee = yMat - hFee;
    const topY = Math.min(yMat, yFee);
    return `
      ${hMat > 0.5 ? `<rect x="${x.toFixed(1)}" y="${yMat.toFixed(1)}" width="${bw}" height="${Math.max(2, hMat).toFixed(1)}" rx="3" fill="#38bdf8"/>` : ''}
      ${hFee > 0.5 ? `<rect x="${x.toFixed(1)}" y="${yFee.toFixed(1)}" width="${bw}" height="${Math.max(2, hFee).toFixed(1)}" rx="3" fill="#f97316"/>` : ''}
      <text x="${(x + bw / 2).toFixed(1)}" y="${(topY - 10).toFixed(1)}" text-anchor="middle" fill="#f8fafc" font-size="12" font-weight="700">¥${total.toFixed(2)}</text>
      <text x="${(x + bw / 2).toFixed(1)}" y="${height - 14}" text-anchor="middle" fill="#cbd5e1" font-size="11">${esc(label)}</text>
    `;
  };

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <rect x="0" y="0" width="${width}" height="${height}" rx="10" fill="#0f172a"/>
    <rect x="${padL}" y="14" width="10" height="10" rx="2" fill="#f97316"/>
    <text x="${padL + 15}" y="23" fill="#94a3b8" font-size="10">扩展库换料费</text>
    <rect x="${padL + 92}" y="14" width="10" height="10" rx="2" fill="#38bdf8"/>
    <text x="${padL + 107}" y="23" fill="#94a3b8" font-size="10">实际物料采购费(含MOQ)</text>
    <text x="${width - padR}" y="23" text-anchor="end" fill="${potentialSavings > 0 ? '#4ade80' : '#94a3b8'}" font-size="12" font-weight="700">${potentialSavings > 0 ? `预计可省 ¥${potentialSavings.toFixed(2)}` : '当前已是较优组合'}</text>
    <line x1="${padL}" y1="36" x2="${width - padR}" y2="36" stroke="#1e293b" stroke-width="1"/>
    <line x1="${padL}" y1="${baseY}" x2="${width - padR}" y2="${baseY}" stroke="#334155" stroke-width="1"/>
    ${drawStack(x1, curMat, curFeeder, curTotal, `当前账单 (${sc.boardQuantity}片)`)}
    ${drawStack(x2, projMat, projFeeder, projectedTotal, '寻优预估账单')}
  </svg>`;
}

function buildAuditHealthBarsSvg(report: CheckReport): string {
  const width = 540;
  const height = 240;
  const padL = 118;
  const padR = 54;
  const padT = 26;
  const sc = report.smtCost;
  const inStockLines = Math.max(0, sc.uniqueBomLines - sc.outOfStockLines - sc.lowStockLines);
  const stockRiskLines = sc.outOfStockLines + sc.lowStockLines;

  const rows = [
    { label: '基础库料站', value: sc.basicUniqueLines, color: '#10b981' },
    { label: '扩展库料站', value: sc.extendedUniqueLines, color: '#f97316' },
    { label: '库存充足料站', value: inStockLines, color: '#38bdf8' },
    { label: '缺货/低库存料站', value: stockRiskLines, color: stockRiskLines > 0 ? '#ef4444' : '#334155' },
    { label: 'DRC 违规项', value: report.drc.errorCount, color: report.drc.errorCount > 0 ? '#f59e0b' : '#10b981' }
  ];

  const maxV = Math.max(4, ...rows.map((r) => r.value));
  const barMaxW = width - padL - padR;
  const rowGap = 38;
  const barH = 20;

  const bars = rows
    .map((r, i) => {
      const y = padT + i * rowGap;
      const w = r.value > 0 ? Math.max(6, (r.value / maxV) * barMaxW) : 2;
      return `
        <text x="${padL - 10}" y="${y + 14}" text-anchor="end" fill="#cbd5e1" font-size="12">${esc(r.label)}</text>
        <rect x="${padL}" y="${y}" width="${barMaxW}" height="${barH}" rx="5" fill="#1e293b"/>
        <rect x="${padL}" y="${y}" width="${w.toFixed(1)}" height="${barH}" rx="5" fill="${r.color}"/>
        <text x="${padL + barMaxW + 10}" y="${y + 14}" text-anchor="start" fill="#f8fafc" font-size="12" font-weight="700">${r.value}</text>
      `;
    })
    .join('\n');

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <rect x="0" y="0" width="${width}" height="${height}" rx="10" fill="#0f172a"/>
    ${bars}
  </svg>`;
}

/**
 * Generates a standalone single-file, zero-external-CDN HTML health-check report directly from `audit` (`CheckReport`).
 */
export function generateAuditHtmlReport(report: CheckReport): string {
  const sc = report.smtCost;
  const si = report.supplyInfo;
  const boards = sc.boardQuantity;
  const supplySource = si?.primarySource ?? sc.primarySupplySource ?? 'Offline Catalog';
  const potentialSavingsCny = sc.consolidatableGroups.reduce(
    (acc, g) => acc + Math.max(0, g.savedLandedCostCny ?? g.savedFeeCny),
    0
  );
  const checkedIso = new Date(report.checkedAt).toISOString();

  const stockAlertsHtml =
    sc.stockViolations.length > 0
      ? `<div class="alert-box">
          <strong>⚠️ 库存硬门禁拦截（${sc.outOfStockLines} 缺货 / ${sc.lowStockLines} 低库存）</strong>
          <ul>${sc.stockViolations
            .map(
              (sv) =>
                `<li><code>${esc(sv.lcscPart)}</code> (${esc(sv.designators.join(', '))}): ${esc(sv.message)}</li>`
            )
            .join('')}</ul>
        </div>`
      : '';

  const outOfStockDesSet = new Set(sc.outOfStockDesignators);
  const oppRows = sc.consolidatableGroups
    .map((grp) => {
      const isStockoutFix = grp.designators.some((d) => outOfStockDesSet.has(d));
      const estSaved = grp.savedLandedCostCny ?? grp.savedFeeCny;
      const badgeCls = isStockoutFix ? 'badge-err' : estSaved >= 20 ? 'badge-ok' : 'badge-warn';
      const issueLabel = isStockoutFix
        ? '避缺货替换'
        : grp.savedFeederCount > 0
          ? `换料/合并 (-${grp.savedFeederCount}站)`
          : '综合降本';
      return `<tr>
        <td><strong>${esc(grp.designators.join(', '))}</strong></td>
        <td>${esc(grp.recommendedPart.package)}</td>
        <td><span class="badge ${badgeCls}">${esc(issueLabel)}</span> <code class="muted">${esc(grp.currentParts.join(','))}</code></td>
        <td><code class="basic-code">${esc(grp.recommendedPart.lcscPart)}</code> <span class="muted">(${esc(grp.recommendedPart.libraryType)})</span></td>
        <td class="num"><strong class="ok-text">约省 ¥${estSaved.toFixed(2)}</strong></td>
        <td>${esc(grp.reason)}</td>
      </tr>`;
    })
    .join('\n');

  const drcRows = report.drc.violations
    .map(
      (v) => `<tr>
      <td><code>${esc(v.ruleName)}</code></td>
      <td><span class="badge ${v.severity === 'error' ? 'badge-err' : 'badge-warn'}">${esc(v.severity)}</span></td>
      <td class="num">(${v.positionMil.x}, ${v.positionMil.y})</td>
      <td><code>${esc(v.obj1)}</code>${v.obj2 ? ` / <code>${esc(v.obj2)}</code>` : ''}</td>
      <td>${esc(v.explanation)}</td>
    </tr>`
    )
    .join('\n');

  const billingRows = (sc.lineBillings ?? [])
    .map((lb) => {
      const stCls =
        lb.stockStatus === 'in_stock'
          ? 'badge-ok'
          : lb.stockStatus === 'low_stock'
            ? 'badge-warn'
            : 'badge-err';
      const stText =
        lb.stockStatus === 'in_stock'
          ? '有货'
          : lb.stockStatus === 'low_stock'
            ? '低库存'
            : '缺货';
      return `<tr>
        <td><code class="${lb.libraryType === 'basic' ? 'basic-code' : ''}">${esc(lb.lcscPart)}</code></td>
        <td><strong>${esc(lb.designators.join(','))}</strong></td>
        <td>${esc(lb.package)}</td>
        <td><span class="badge ${lb.libraryType === 'basic' ? 'badge-ok' : 'badge-muted'}">${esc(lb.libraryType)}</span></td>
        <td><span class="badge ${stCls}">${stText}</span> <span class="muted">${lb.stock.toLocaleString('en-US')}</span></td>
        <td class="num">${lb.moq} / ${lb.stepQty}</td>
        <td class="num">${lb.requiredQty} / <strong>${lb.orderQty}</strong> <span class="muted">(+${lb.moqWasteQty})</span></td>
        <td class="num">¥${lb.tierUnitPriceCny.toFixed(4)}</td>
        <td class="num">¥${lb.materialCostCny.toFixed(2)} + ¥${lb.feederFeeCny.toFixed(2)} = <strong>¥${lb.landedCostCny.toFixed(2)}</strong></td>
        <td><span class="muted">${esc(lb.supplySource)}</span></td>
      </tr>`;
    })
    .join('\n');

  const fixCmd = `npx jlc-smt-loop fix "${report.projectDir}" --boards ${boards} --supply ${si?.mode ?? sc.supplyMode ?? 'auto'} --open`;

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>jlc-smt-loop 体检报告 — ${esc(report.projectName)}</title>
  <style>
    :root {
      --bg: #020617;
      --panel: #0f172a;
      --panel-2: #1e293b;
      --border: #334155;
      --text: #f8fafc;
      --muted: #94a3b8;
      --accent: #38bdf8;
      --ok: #10b981;
      --warn: #f59e0b;
      --err: #ef4444;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px 20px 56px;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      line-height: 1.55;
    }
    .container { max-width: 1220px; margin: 0 auto; }
    header {
      background: linear-gradient(135deg, #0f172a 0%, #1e1b4b 100%);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 22px 26px;
      margin-bottom: 22px;
    }
    h1 { margin: 0 0 10px; font-size: 24px; letter-spacing: -0.02em; }
    h2 { margin: 28px 0 12px; font-size: 18px; color: #e2e8f0; }
    .meta-strip { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 8px; }
    .pill {
      display: inline-flex; align-items: center; gap: 6px;
      background: rgba(15, 23, 42, 0.78); border: 1px solid var(--border);
      border-radius: 999px; padding: 4px 12px; font-size: 12px; color: #cbd5e1;
    }
    .pill strong { color: var(--accent); }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 14px;
      margin-bottom: 20px;
    }
    .kpi {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px 18px;
    }
    .kpi .label { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .kpi .val { font-size: 24px; font-weight: 800; margin: 6px 0 2px; }
    .kpi .sub { font-size: 12px; color: #cbd5e1; }
    .ok-text { color: var(--ok); }
    .accent-text { color: var(--accent); }
    .warn-text { color: var(--warn); }
    .err-text { color: var(--err); }
    .alert-box {
      background: rgba(239,68,68,0.12);
      border: 1px solid rgba(239,68,68,0.45);
      border-radius: 12px;
      padding: 14px 18px;
      margin-bottom: 20px;
      color: #fecaca;
      font-size: 13px;
    }
    .alert-box ul { margin: 8px 0 0; padding-left: 18px; }
    .hint-bar {
      background: rgba(56,189,248,0.08);
      border: 1px solid rgba(56,189,248,0.3);
      border-radius: 10px;
      padding: 12px 16px;
      margin: 14px 0 20px;
      font-size: 13px;
      color: #cbd5e1;
      overflow-x: auto;
    }
    .charts-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
      gap: 16px;
      margin-bottom: 24px;
    }
    .card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px;
    }
    .card h3 { margin: 0 0 10px; font-size: 14px; color: #cbd5e1; }
    table {
      width: 100%;
      border-collapse: collapse;
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
      font-size: 13px;
    }
    th, td {
      padding: 10px 12px;
      border-bottom: 1px solid #1e293b;
      text-align: left;
      vertical-align: top;
    }
    th { background: var(--panel-2); color: #cbd5e1; font-weight: 600; }
    td.num { text-align: right; white-space: nowrap; }
    .muted { color: var(--muted); font-size: 11px; }
    .badge {
      display: inline-block; padding: 2px 8px; border-radius: 6px;
      font-size: 11px; font-weight: 700;
    }
    .badge-ok { background: rgba(16,185,129,0.18); color: #34d399; border: 1px solid rgba(16,185,129,0.4); }
    .badge-warn { background: rgba(245,158,11,0.18); color: #fbbf24; border: 1px solid rgba(245,158,11,0.4); }
    .badge-err { background: rgba(239,68,68,0.18); color: #f87171; border: 1px solid rgba(239,68,68,0.4); }
    .badge-muted { background: rgba(148,163,184,0.15); color: #cbd5e1; }
    code {
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      background: #1e293b; padding: 1px 5px; border-radius: 4px; font-size: 12px;
    }
    .basic-code { color: #34d399; }
    footer { margin-top: 32px; text-align: center; color: var(--muted); font-size: 12px; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>jlc-smt-loop v0.2.0 体检报告 (AUDIT) — ${esc(report.projectName)}</h1>
      <div class="meta-strip">
        <span class="pill">运行引擎模式: <strong>${esc(report.engineInfo.modeLabel)}</strong></span>
        <span class="pill">供应链数据源: <strong>${esc(supplySource)}</strong> (Live ${si?.liveHits ?? 0} / Cache ${si?.cacheHits ?? 0} / Offline ${si?.offlineHits ?? 0})</span>
        <span class="pill">打样片数: <strong>${boards} 片</strong></span>
        <span class="pill">格式校验: <strong>${report.formatValidation.ok ? '✅ PASS' : '❌ FAIL'}</strong> (${esc(report.formatValidation.validator)}, ${report.formatValidation.errorCount} err)</span>
        <span class="pill">计费口径: <strong>${esc(sc.pricingTier)}</strong></span>
      </div>
    </header>

    ${stockAlertsHtml}

    <section class="kpi-grid">
      <div class="kpi">
        <div class="label">DRC 体检结论</div>
        <div class="val ${report.drc.errorCount === 0 ? 'ok-text' : 'warn-text'}">${report.drc.errorCount} 项违规</div>
        <div class="sub">${report.drc.groups.map((g) => `${esc(g.name)}:${g.count}`).join(' | ') || '✅ 0 项 DRC 报错'}</div>
      </div>
      <div class="kpi">
        <div class="label">库存门禁与 MOQ 冗余</div>
        <div class="val ${sc.stockViolations.length === 0 ? 'ok-text' : 'err-text'}">${sc.stockViolations.length === 0 ? '✅ 全部有货' : `❌ ${sc.outOfStockLines}缺货 / ${sc.lowStockLines}低库`}</div>
        <div class="sub">需求 ${sc.totalRequiredQty} 颗 / 实购 ${sc.totalOrderQty} 颗 (MOQ 冗余 +${sc.totalMoqWasteQty} 颗)</div>
      </div>
      <div class="kpi">
        <div class="label">打样综合总到手价 (${boards}片)</div>
        <div class="val accent-text">¥${sc.totalLandedCostCny.toFixed(2)}</div>
        <div class="sub">换料费 ¥${sc.totalFeederFeeCny.toFixed(2)} + 料费 ¥${sc.totalMaterialCostCny.toFixed(2)} (≈ $${sc.totalEstimatedOrderCostUsd.toFixed(2)})</div>
      </div>
      <div class="kpi">
        <div class="label">基础库覆盖 &amp; 潜在降本</div>
        <div class="val ${potentialSavingsCny > 0 ? 'ok-text' : 'accent-text'}">${sc.basicCoverageByPartsPct.toFixed(1)}%</div>
        <div class="sub">料号覆盖 ${sc.basicCoverageByLinesPct.toFixed(1)}% | ${sc.consolidatableGroups.length} 组机会（约可省 ¥${potentialSavingsCny.toFixed(2)}）</div>
      </div>
    </section>

    <section class="charts-grid">
      <div class="card">
        <h3>💰 打样总账单拆解 vs 寻优预估（${boards} 片）</h3>
        ${buildAuditCostProjectionSvg(report)}
      </div>
      <div class="card">
        <h3>📊 BOM 库别、库存健康与 DRC 分布</h3>
        ${buildAuditHealthBarsSvg(report)}
      </div>
    </section>

    ${
      sc.consolidatableGroups.length > 0 || report.drc.errorCount > 0
        ? `<div class="hint-bar">💡 一键启动自动闭环修复与寻优：<code>${esc(fixCmd)}</code></div>`
        : ''
    }

    <h2>可执行供应链降本与避缺货建议（${sc.consolidatableGroups.length} 组）</h2>
    <table>
      <thead>
        <tr>
          <th>位号</th>
          <th>封装</th>
          <th>问题 / 优化类型</th>
          <th>推荐替代料号</th>
          <th style="text-align:right">预计收益</th>
          <th>算账与避缺货说明</th>
        </tr>
      </thead>
      <tbody>
        ${oppRows || '<tr><td colspan="6" class="muted">当前 BOM 已无明显可降本或缺货替代项。</td></tr>'}
      </tbody>
    </table>

    <h2>供应链与打样总账单明细（按 ${boards} 片打样 · ${esc(supplySource)}）</h2>
    <table>
      <thead>
        <tr>
          <th>料号</th>
          <th>位号</th>
          <th>封装</th>
          <th>库别</th>
          <th>库存状态</th>
          <th style="text-align:right">MOQ / 步进</th>
          <th style="text-align:right">需求 / 实购 (冗余)</th>
          <th style="text-align:right">阶梯单价</th>
          <th style="text-align:right">料费 + 换料费 = 到手价</th>
          <th>数据源</th>
        </tr>
      </thead>
      <tbody>
        ${billingRows || '<tr><td colspan="10" class="muted">无 BOM 计费项。</td></tr>'}
      </tbody>
    </table>

    <h2>DRC 违规明细（${report.drc.errorCount} 项）</h2>
    <table>
      <thead>
        <tr>
          <th>规则</th>
          <th>严重程度</th>
          <th style="text-align:right">坐标 (mil)</th>
          <th>涉事对象</th>
          <th>违规说明</th>
        </tr>
      </thead>
      <tbody>
        ${drcRows || '<tr><td colspan="5" class="ok-text">✅ DRC 检查全绿，无违规项。</td></tr>'}
      </tbody>
    </table>

    <footer>
      jlc-smt-loop v0.2.0 AUDIT • Engine: ${esc(report.engineInfo.modeLabel)} • Supply: ${esc(supplySource)} • Checked at: ${esc(checkedIso)}
    </footer>
  </div>
</body>
</html>
`;
}
