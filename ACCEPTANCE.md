# `jlc-smt-loop` 赛事目标验收表（ACCEPTANCE）

本验收表逐项对照「嘉立创EDA AI驱动硬件开发—工具生态热身赛（AI Agent 赛道）」v1.0 核心目标、真实工程兼容性（含铺铜连通与工程安全间距规则）、v0.2.0 供应链实时寻优升级、CLI `--open` 交互体验与开源工程化标准，记录可复现的验证命令与实测结果。

- **验证环境**：Node.js `>= 20`（Windows PowerShell 与 Ubuntu CI 双平台验证） / 可选 `JLCEDA Pro v4.1.70+`
- **一键复验命令**：`npm run build && npm test && npm run verify`

---

## 一、 核心架构与约束验收清单

| 编号 | 验收项 | 验收标准 | 验证方式 / 证据路径 | 验收状态 |
| :---: | --- | --- | --- | :---: |
| **A1** | **Step 0 官方协议与格式核验** | 不凭空假设 CLI 参数、`.eprj3` 结构与在线供应链接口；已实查 `lceda-pro` CLI 协议、官方 `.eprj3` 日志格式（含 `POUR`/`FILL`/`VIA`/`RULE`）及 `cart.jlcpcb.com` / `wmsc.lcsc.com` / `jlcsearch.tscircuit.com` 公开 JSON 字段 | `packages/core/src/eprj3/parser.ts`、`packages/checker/src/cli-adapter.ts`、`packages/checker/src/supply-chain.ts` | ✅ PASS |
| **A2** | **双模式 `EasyEdaCliAdapter` 与模式可观测** | 同时提供 `RealCliAdapter` 与 `DeterministicSandboxAdapter`，在 CLI/报告/MCP 中明确输出 `Real CLI Bridge` / `Hybrid: lceda-pro format validate + Sandbox` / `Pure Sandbox` | `packages/checker/tests/checker.test.ts`（含 Real CLI Bridge 完整生命周期与 UTF-16LE BOM 解码单测） | ✅ PASS |
| **A3** | **三层容灾供应链与 N 片综合到手价模型** | 支持 `--supply auto\|live\|offline` 与 `--boards <N>`：Live API → `.jlc-smt-cache.json`（TTL 24h，`--no-cache`）→ Offline 56 颗目录；实现 `OUT_OF_STOCK`/`LOW_STOCK` 硬门禁、`moq`/`stepQty` 向上取整、阶梯单价匹配与综合到手价 `orderQty * tierUnitPrice + feederFee` 理性排序 | `packages/checker/src/supply-chain.ts`、`packages/checker/src/smt-cost.ts`、`packages/checker/tests/supply-chain.test.ts` | ✅ PASS |
| **A4** | **真实工程兼容、铺铜连通与安全间距规则** | 兼容目录与 `.eprj3` 文件路径双入口、多段 `DOCHEAD` 内嵌 `DEVICE` 继承、同网络 `POUR`/`FILL` 铺铜与 `VIA` 过孔连通性判定（消除安装孔飞线误报），并优先读取 `.epcb2` `RULE` 安全间距（支持 `--min-clearance`，兜底 `4 mil`）；`swap_bom_part` 同步更新 `.esch2` 与 `.epcb2` 且通过 `lceda-pro format validate` | `packages/core/src/eprj3/parser.ts`、`packages/checker/src/drc-engine.ts`、`packages/checker/tests/checker.test.ts` | ✅ PASS |
| **A5** | **极简上下文压缩器 (`RepairTicket`)** | 将冗长 `.eprj3` 源码与原始报错压缩为极简结构化修复工单，包含 `out_of_stock`/`high_moq_cost` 机会及 `stock`/`moq`/`orderQty`/`tierUnitPriceCny`/`landedCostDeltaCny` 字段，并输出压缩率统计 | `packages/compressor/src/compressor.ts`（四案例实测平均压缩率 **95.4% – 96.8%**） | ✅ PASS |
| **A6** | **有界自愈循环与真实几何 Rollback Guard** | 状态机 `Snapshot -> Check -> Compress -> Plan/Apply -> Re-verify`；`maxIterations` 硬上限保护；**真实障碍碰撞驱动回滚**并注入 `rollbackFeedback` 避障改向，同步守卫缺货数与综合到手价不恶化 | `packages/loop/src/engine.ts`、`packages/loop/src/rule-agent.ts`、`packages/loop/tests/loop.test.ts` | ✅ PASS |
| **A7** | **零 Key 可复现 + LLM 兼容接口** | 无需 API Key 即可通过内置 `DeterministicRuleAgent` 零成本跑通全部 4 个案例；同时提供 OpenAI/Gemini 兼容 `LlmRepairAgent` | `packages/loop/src/llm-agent.ts`、`packages/loop/tests/loop.test.ts` | ✅ PASS |
| **A8** | **可视化量化报告（闭环新旧对比 + 独立体检版 HTML）** | 自动生成闭环 `report.md`/`report.html`（替换清单含旧/新库存、MOQ、换料+料费到手价及净省）与 `audit` 独立体检版 `report.md`/`report.html`，均为零外部 CDN 单文件 HTML，内嵌无文字重叠 SVG 图表 | `packages/reporter/src/html.ts`、`packages/reporter/src/markdown.ts`、`packages/reporter/tests/reporter.test.ts` | ✅ PASS |
| **A9** | **CLI (`--open` / `--min-clearance`)、MCP 与开源 CI** | `audit`/`fix`/`report` 支持 `--boards`、`--supply`、`--no-cache`、`--min-clearance`、`--open`（Windows `start`/`explorer` 回退）；MCP 暴露 5 工具；根目录含 MIT `LICENSE`、完整 `.gitignore` 与 GitHub Actions `.github/workflows/ci.yml`，无本机路径残留 | `packages/cli/src/open-browser.ts`、`packages/cli/tests/cli.test.ts`、`.github/workflows/ci.yml`、`LICENSE` | ✅ PASS |

---

## 二、 四大竞赛与供应链验收案例实测结果

执行命令：`npm run verify`（5 片经济型打样，离线确定性供应链模式 `Offline Catalog`）

| 案例目录 | 核心验收门禁 | 实测结果 | 产物路径 | 状态 |
| --- | --- | --- | --- | :---: |
| **`examples/case-1-dirty-drc-heal`** | 1. 基线含线距违规、未连线、丝印压焊盘（≥4 项）<br/>2. 真实几何碰撞触发 ≥1 次 Rollback Guard 并恢复快照<br/>3. 2–3 轮内收敛至 0 DRC 报错且格式合法 | 基线 **5** 项 DRC → 第 1 轮移线撞上 `C1.1 (VCC_3V3)` 焊盘触发真实回滚拦截 → 第 2 轮避障重规划降至 **2** → 第 3 轮丝印避让清零至 **0**；平均 Token 压缩 **95.7%**；`format validate` 0 error | `artifacts/verify/case-1-dirty-drc-heal/report.md`<br/>`artifacts/verify/case-1-dirty-drc-heal/report.html` | ✅ PASS |
| **`examples/case-2-smt-cost-down`** | 1. 混用 8 颗扩展库冷门阻容与常见芯片<br/>2. 自动替换为等价基础库并合并相近料号（料站数下降）<br/>3. 拉出清晰换料费与总到手价降本报告且 SCH↔PCB 100% 同步 | 2 轮完成 8 颗扩展料替换及 2 组合并；基础库覆盖率 **25.0% → 91.7%**；料站 **11 → 9**；MOQ 冗余 **75 → 45 颗**；5 片综合到手价 **¥204.18 → ¥40.93（净省 ¥163.25，其中换料费省 ¥160.00）**；平均 Token 压缩 **95.7%** | `artifacts/verify/case-2-smt-cost-down/report.md`<br/>`artifacts/verify/case-2-smt-cost-down/report.html` | ✅ PASS |
| **`examples/case-3-incremental-no-regression`** | 1. 在已通过校验的板子上增量加装状态 LED (`D_STAT`) + 限流电阻 (`R_STAT`)<br/>2. 修复增量 DRC 后最终为 0 报错<br/>3. 既有网络（`VCC_3V3`, `I2C_SCL`）与既有 6 颗器件零回归、基础库覆盖率不回退 | 3 轮完成 `LED_DRV` 补线、`D_STAT` 丝印避让及基础库升级（`C72043` + `C23138`）；DRC **2 → 0**；基础库覆盖率 **75.0% → 100.0%**；5 片综合到手价 **¥44.93 → ¥4.17（净省 ¥40.76）**；既有走线与器件坐标/C 编号逐项断言 0 变动 | `artifacts/verify/case-3-incremental-no-regression/report.md`<br/>`artifacts/verify/case-3-incremental-no-regression/report.html` | ✅ PASS |
| **`examples/case-4-stock-moq-optimize`** | 1. 含 1 颗库存为 0 的缺货料（`C2 / C980401`）+ 1 颗 50 颗起购高 MOQ 刺客料（`U1 / C980402`）+ 常规扩展料<br/>2. 缺货数清零 `1 → 0`<br/>3. MOQ 冗余与 5 片综合总到手价显著下降且 SCH↔PCB 100% 同步 | 1 轮收敛：缺货料 `C2 (C980401 → C14663)` 清零（**1 → 0**）；高 MOQ 刺客 `U1 (C980402 → C6186)` 与 `R2`/`Q1` 全部替换为低 MOQ 有货基础库；MOQ 冗余 **190 → 20 颗（-170 颗）**；料站 **7 → 5**；5 片综合到手价 **¥113.58 → ¥3.03（净省 ¥110.55，换料费省 ¥80.00 + 采购费省 ¥30.55）**；平均 Token 压缩 **95.4%** | `artifacts/verify/case-4-stock-moq-optimize/report.md`<br/>`artifacts/verify/case-4-stock-moq-optimize/report.html` | ✅ PASS |

---

## 三、 真实商业工程只读在线审计验收

使用真实 35 颗器件 / 17 料站 USB 键盘 `.eprj3` 工程执行只读审计：`npx jlc-smt-loop audit <projectDir> --boards 5 --supply auto [--no-cache | --open]`

- **DRC 误报清零**：解析双面 `GND` 铺铜 `POUR`（含多焊盘安装孔 `MH1~MH4`）与工程内声明的 `4.0157 mil` `SAFE` 安全间距规则后，`MH1~MH3` 飞线误报与 `4.2 mil` 走线间距误报全部消除（**DRC 0 项错误**）；
- **在线命中与缓存切换**：首轮 `--no-cache` 实时命中 `Live API` **19/19**；次轮自动复用 `.jlc-smt-cache.json` 命中 `Local Cache` **19/19**；
- **真实风险与降本发现**：检出 1 处真实缺货门禁（`C400225` 库存 `0 < 需求 25` 颗），核算 5 片综合总到手价 **¥464.95**（换料费 ¥160.00 + 物料采购费 ¥304.95，MOQ 冗余 18 颗），识别 `C1711 → C49678` 综合净省 ¥16.95；
- **只读安全性校验**：审计前后目标工程目录 `git status --short` 完全一致，零文件写入。

---

## 四、 单元测试覆盖总览

执行命令：`npm test`（Vitest，8 个测试文件 / 21 项测试用例全部通过）

- `packages/core/tests/eprj3.test.ts` (3 tests)：最终一致性归约、SCH+PCB 同步 `swap_bom_part`、`lceda-pro format validate` 0 error、目录快照逐字节回滚、`.eprj3` 文件/目录双入口与多段 `DOCHEAD` 内嵌 `DEVICE` 继承。
- `packages/checker/tests/checker.test.ts` (5 tests)：电气值解析与基础库候选排序、4 类几何 DRC 检出与合并降本核算、`RealCliAdapter` 桥接协议与 UTF-16LE TSV 解码、`Hybrid` 模式自动降级、**铺铜 `POUR`/`FILL` 与 `VIA` 连通性防误报 + `.epcb2` `RULE` 规则读取与 `minClearanceMil` 覆盖**。
- `packages/checker/tests/supply-chain.test.ts` (4 tests)：MOQ/`stepQty` 向上取整与阶梯单价匹配、缺货硬过滤淘汰与高 MOQ 基础库 vs 低 MOQ 扩展库综合总价理性排序、Live → Local Cache → Offline 三层容灾回退与 `--no-cache` 强制刷新。
- `packages/compressor/tests/compressor.test.ts` (1 test)：多器件工程 `RepairTicket` 邻域裁剪与高压缩率统计。
- `packages/loop/tests/loop.test.ts` (3 tests)：真实几何障碍触发 Rollback Guard 与反馈避障收敛、`maxIterations` 硬上限保护、`LlmRepairAgent` OpenAI/Gemini JSON 补丁解析。
- `packages/reporter/tests/reporter.test.ts` (2 tests)：闭环 Markdown/SVG HTML 报告（含新旧对比替换表字段校验）与 `audit` 独立单文件体检版报告渲染（零外链、柱顶标签与图例防重叠坐标断言）。
- `packages/cli/tests/cli.test.ts` (2 tests)：Windows 环境下 `audit` / `audit --open` / `fix --open` / `report`（兼容 `run-result.json` 与 `audit-result.json`）端到端命令行执行，以及跨平台浏览器启动命令构造。
- `packages/mcp/tests/mcp.test.ts` (1 test)：标准 MCP 传输层 `tools/list`（5 工具）与 `tools/call` 全闭环验证（含 `boards`/`supplyMode`/`minClearanceMil` 透传）。
