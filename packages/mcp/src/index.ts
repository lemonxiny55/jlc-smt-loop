import fs from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type {
  AdapterMode,
  LoopGoal,
  LoopRunResult,
  PartCategory,
  PricingTier,
  SupplyMode
} from '@jlc-smt-loop/core';
import {
  checkProject,
  computeOrderQuantity,
  ResilientSupplyChainResolver,
  resolveTierUnitPrice,
  searchBasicCatalog
} from '@jlc-smt-loop/checker';
import { compressRepairTicket } from '@jlc-smt-loop/compressor';
import { runHealLoop } from '@jlc-smt-loop/loop';
import { writeReportFiles } from '@jlc-smt-loop/reporter';

export function createJlcSmtLoopMcpServer(): McpServer {
  const server = new McpServer({
    name: 'jlc-smt-loop',
    version: '0.2.0'
  });

  server.tool(
    'jlc_audit_project',
    '审计 .eprj3 工程：执行格式校验、DRC 检查、实时/缓存/离线库存与 MOQ 校验及 N 片打样综合到手价核算。',
    {
      projectDir: z.string().describe('.eprj3 工程目录或 .eprj3 文件路径'),
      mode: z.enum(['auto', 'cli', 'sandbox']).default('auto').describe('EDA 引擎模式'),
      pricingTier: z
        .enum(['economic', 'standard', 'private_reel'])
        .default('economic')
        .describe('嘉立创 SMT 计费口径'),
      boards: z.number().int().positive().default(5).describe('打样板数（默认 5 片）'),
      boardQuantity: z.number().int().positive().optional().describe('boards 兼容别名'),
      supplyMode: z
        .enum(['auto', 'live', 'offline'])
        .default('auto')
        .describe('供应链查询模式: auto | live | offline'),
      noCache: z.boolean().default(false).describe('是否跳过本地 .jlc-smt-cache.json 缓存'),
      minClearanceMil: z
        .number()
        .positive()
        .optional()
        .describe('覆盖 DRC 最小安全间距规则（mil；默认优先读取 .epcb2 规则，兜底 4 mil）')
    },
    async ({
      projectDir,
      mode,
      pricingTier,
      boards,
      boardQuantity,
      supplyMode,
      noCache,
      minClearanceMil
    }) => {
      const report = await checkProject(projectDir, {
        mode: mode as AdapterMode,
        pricingTier: pricingTier as PricingTier,
        boardQuantity: boardQuantity ?? boards,
        supplyMode: supplyMode as SupplyMode,
        noCache,
        minClearanceMil
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(report, null, 2) }]
      };
    }
  );

  server.tool(
    'jlc_compress_ticket',
    '将 .eprj3 工程与检查报错压缩为极简结构化 RepairTicket JSON（含缺货/高 MOQ 候选料与 Token 压缩统计）。',
    {
      projectDir: z.string().describe('.eprj3 工程目录或 .eprj3 文件路径'),
      goal: z.enum(['all', 'drc', 'smt']).default('all').describe('优化目标'),
      mode: z.enum(['auto', 'cli', 'sandbox']).default('auto').describe('EDA 引擎模式'),
      boards: z.number().int().positive().default(5).describe('打样板数'),
      supplyMode: z.enum(['auto', 'live', 'offline']).default('auto').describe('供应链查询模式'),
      neighborhoodRadiusMil: z.number().positive().default(180).describe('空间邻域裁剪半径（mil）')
    },
    async ({ projectDir, goal, mode, boards, supplyMode, neighborhoodRadiusMil }) => {
      const report = await checkProject(projectDir, {
        mode: mode as AdapterMode,
        boardQuantity: boards,
        supplyMode: supplyMode as SupplyMode
      });
      const ticket = compressRepairTicket(projectDir, report, {
        iteration: 1,
        goal: goal as LoopGoal,
        neighborhoodRadiusMil
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(ticket, null, 2) }]
      };
    }
  );

  server.tool(
    'jlc_run_heal_loop',
    '运行有界自愈与供应链综合到手价寻优闭环（含快照、Rollback Guard、缺货/高 MOQ 替换、SCH+PCB 同步与报告输出）。',
    {
      projectDir: z.string().describe('.eprj3 工程目录或 .eprj3 文件路径'),
      goal: z.enum(['all', 'drc', 'smt']).default('all').describe('优化目标'),
      mode: z.enum(['auto', 'cli', 'sandbox']).default('auto').describe('EDA 引擎模式'),
      agent: z.enum(['rule', 'llm', 'auto']).default('rule').describe('修复代理类型'),
      maxIterations: z.number().int().min(1).max(10).default(5).describe('最大迭代轮次'),
      pricingTier: z
        .enum(['economic', 'standard', 'private_reel'])
        .default('economic')
        .describe('计费口径'),
      boards: z.number().int().positive().default(5).describe('打样板数'),
      supplyMode: z.enum(['auto', 'live', 'offline']).default('auto').describe('供应链查询模式'),
      noCache: z.boolean().default(false).describe('是否跳过本地缓存'),
      minClearanceMil: z
        .number()
        .positive()
        .optional()
        .describe('覆盖 DRC 最小安全间距规则（mil）'),
      outDir: z.string().optional().describe('可选输出目录（保存修复后副本及 report.md/report.html）'),
      inPlace: z.boolean().default(false).describe('是否原地修改工程')
    },
    async ({
      projectDir,
      goal,
      mode,
      agent,
      maxIterations,
      pricingTier,
      boards,
      supplyMode,
      noCache,
      minClearanceMil,
      outDir,
      inPlace
    }) => {
      const workingDir =
        !inPlace && outDir ? path.join(path.resolve(outDir), 'fixed-project') : undefined;
      const result = await runHealLoop(projectDir, {
        goal: goal as LoopGoal,
        mode: mode as AdapterMode,
        agent,
        maxIterations,
        pricingTier: pricingTier as PricingTier,
        boardQuantity: boards,
        supplyMode: supplyMode as SupplyMode,
        noCache,
        minClearanceMil,
        inPlace,
        workingDir
      });
      const reports = outDir ? writeReportFiles(result, outDir) : undefined;
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                projectName: result.projectName,
                engineMode: result.engineInfo.modeLabel,
                supplySource: result.summaryDelta.primarySupplySource,
                boards,
                converged: result.converged,
                stopReason: result.stopReason,
                rollbackCount: result.rollbackCount,
                iterations: result.iterations.length,
                summaryDelta: result.summaryDelta,
                bomChangesCount: result.bomChanges.length,
                reports
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  server.tool(
    'jlc_generate_report',
    '从已保存的 run-result.json 重新生成 report.md 与单文件自包含 report.html。',
    {
      runResultJsonPath: z.string().describe('run-result.json 文件路径'),
      outDir: z.string().optional().describe('报告输出目录（默认与 JSON 同目录）')
    },
    async ({ runResultJsonPath, outDir }) => {
      const abs = path.resolve(runResultJsonPath);
      const data = JSON.parse(fs.readFileSync(abs, 'utf8')) as LoopRunResult;
      const written = writeReportFiles(data, outDir ? path.resolve(outDir) : path.dirname(abs));
      return {
        content: [{ type: 'text', text: JSON.stringify(written, null, 2) }]
      };
    }
  );

  server.tool(
    'jlc_lookup_basic_part',
    '查询嘉立创基础库与实时/缓存/离线供应链信息（返回库存、MOQ、阶梯价与按 N 片估算到手价）。',
    {
      lcscPart: z.string().optional().describe('精确 LCSC C 编号（如 C25804 / C49678）'),
      category: z
        .enum(['resistor', 'capacitor', 'ldo', 'mosfet', 'diode', 'led', 'ic', 'connector', 'other'])
        .optional()
        .describe('器件类别'),
      package: z.string().optional().describe('封装（如 0402, 0603, 0805, SOT-223, SOT-23）'),
      value: z.string().optional().describe('电气值或型号（如 10k, 100nF, AMS1117-3.3）'),
      keyword: z.string().optional().describe('模糊关键词'),
      boards: z.number().int().positive().default(5).describe('按 N 片打样计算参考采购量与到手价'),
      supplyMode: z.enum(['auto', 'live', 'offline']).default('auto').describe('供应链查询模式'),
      noCache: z.boolean().default(false).describe('是否跳过本地缓存')
    },
    async ({ lcscPart, category, package: pkg, value, keyword, boards, supplyMode, noCache }) => {
      const catalogMatches = searchBasicCatalog({
        lcscPart,
        category: category as PartCategory | undefined,
        package: pkg,
        value,
        keyword
      });
      const resolver = new ResilientSupplyChainResolver({
        mode: supplyMode as SupplyMode,
        noCache
      });
      const codes = lcscPart
        ? [lcscPart.toUpperCase(), ...catalogMatches.map((m) => m.lcscPart)]
        : catalogMatches.slice(0, 8).map((m) => m.lcscPart);
      const supplyMap = await resolver.lookupMany(codes);

      const enriched = catalogMatches.map((m) => {
        const sup = supplyMap.get(m.lcscPart.toUpperCase());
        const moq = sup?.moq ?? m.moq ?? 20;
        const stepQty = sup?.stepQty ?? m.stepQty ?? 10;
        const reqQty = boards;
        const orderQty = computeOrderQuantity(reqQty, moq, stepQty);
        const tierUnitPriceCny = resolveTierUnitPrice(orderQty, sup?.priceTiers, m.unitPriceCny);
        const feederFeeCny = sup?.libraryType === 'extended' ? 20 : 0;
        return {
          ...m,
          stock: sup?.stock,
          moq,
          stepQty,
          priceTiers: sup?.priceTiers,
          sampleForBoards: boards,
          orderQty,
          tierUnitPriceCny,
          estimatedLandedCostCny: Number((orderQty * tierUnitPriceCny + feederFeeCny).toFixed(2)),
          supplySource: sup?.source ?? 'Offline Catalog'
        };
      });

      const directSupply = lcscPart ? supplyMap.get(lcscPart.toUpperCase()) ?? null : null;

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                supplyInfo: resolver.getSupplyInfo(),
                directSupply,
                count: enriched.length,
                matches: enriched
              },
              null,
              2
            )
          }
        ]
      };
    }
  );

  return server;
}
