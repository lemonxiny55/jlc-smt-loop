# `jlc-smt-loop`

[![CI](https://img.shields.io/github/actions/workflow/status/lemonxiny55/jlc-smt-loop/ci.yml?branch=main&label=CI)](.github/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-339933.svg?logo=node.js&logoColor=white)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6.svg?logo=typescript&logoColor=white)](tsconfig.base.json)
[![JLCEDA Pro](https://img.shields.io/badge/JLCEDA%20Pro-CLI%20%26%20.eprj3-orange.svg)](#三-运行引擎模式与供应链数据源可观测性)
[![Bilibili Demo](https://img.shields.io/badge/Bilibili-1080p%20Demo-FB7299.svg?logo=bilibili&logoColor=white)](https://b23.tv/gZisx6F)

🎬 **1080p 演示视频（Bilibili）**：[省掉110块SMT换料费！嘉立创EDA AI自动降本+DRC自愈闭环工具 jlc-smt-loop](https://b23.tv/gZisx6F)

**面向嘉立创EDA CLI 与 `.eprj3` 的 SMT 实时供应链寻优、打样综合降本与有界 DRC 自愈闭环引擎（v0.2.0）**

> 参赛项目：「嘉立创EDA AI驱动硬件开发—工具生态热身赛（AI Agent 赛道）」

### ⚡ 30 秒首屏快速体验

```bash
npm install && npm run build

# 1. 一键体检任意 .eprj3 工程（自动生成单文件体检版 report.html 并弹出系统浏览器，全程只读不改原工程）
npx jlc-smt-loop audit examples/case-4-stock-moq-optimize --boards 5 --supply offline --open

# 2. 一键运行「缺货清零 + 高 MOQ 降本」有界自愈闭环并自动打开可视化对比报告
npx jlc-smt-loop fix examples/case-4-stock-moq-optimize --goal smt --boards 5 --supply offline --open

# 3. 一键跑通全量单元测试 + 全部 4 个竞赛验收案例
npm test && npm run verify
```

### 🖼️ 实测可视化报告预览

| 真实 35 器件工程一键闭环修复（`99.9%` Token 压缩 · `51.4% → 68.6%` 基础库 · 净省 `¥16.95`） |
| :---: |
| ![真实工程一键闭环修复可视化报告](docs/assets/real-board-fix.png) |

| 极端供应链场景 `case-4` 缺货清零与高 MOQ 寻优（缺货 `1 → 0` · MOQ 冗余 `190 → 20` 颗 · 净省 `¥110.55`） |
| :---: |
| ![Case 4 缺货清零与高 MOQ 寻优替换清单](docs/assets/case4-supply-optimize.png) |

---

现有 AI 画板工具往往一次性吐出“一堆 DRC 报错 + 缺货料/高 MOQ 刺客料 + 全是高价扩展库物料”的不可投产工程，直接拿去打样轻则停线缺货、重则白交高额扩展库换料费（¥20/种）与 MOQ 冗余采购费。

**`jlc-smt-loop` v0.2.0** 构建了一条**确定性校验 → 三层容灾实时供应链寻优 → 极简上下文压缩 → AI/规则增量修复 → 复验与回滚保护（Rollback Guard）**的有界自愈闭环：

- **v0.2.0 三层容灾实时供应链引擎（`--supply auto|live|offline`）**：
  - **Live API 层**：免登录直连嘉立创/立创公开物料接口（`cart.jlcpcb.com` 主查询 + `wmsc.lcsc.com` 容灾回退 + `jlcsearch.tscircuit.com` 参数化检索），实查实时库存（`stock`）、阶梯价（`priceTiers`）、起订量（`moq`）、包装步进（`stepQty`）与基础/扩展库别；
  - **Local Cache 层**：自动缓存至当前工作目录 `.jlc-smt-cache.json`（默认 TTL 24h，`--no-cache` 强制刷新，绝不向被审计工程目录写入任何文件）；
  - **Offline Catalog 层**：断网、超时（>4s）或 CI 环境下自动无缝回退至内置 56 颗实查基础库目录，并在终端与报告中显式标注数据源（`Live API` / `Local Cache` / `Offline Catalog`）。
- **真实 N 片打样综合到手价寻优模型（`--boards <N>`）**：
  - 核算 `requiredQty = qtyPerBoard * boards + attritionQty`、`orderQty = ceil_step(max(requiredQty, moq))`、阶梯单价与综合到手价 `landedCostCny = orderQty * tierUnitPrice + feederFeeCny`；
  - **库存硬门禁**：`stock < requiredQty` 直接标记 `OUT_OF_STOCK` / `LOW_STOCK` 并在候选推荐中硬过滤淘汰；
  - **理性综合总价排序**：按 **`有货 > 电气/封装兼容 > 综合到手价最低`** 决策（避免高 MOQ 基础库反超低 MOQ 扩展库的“伪省钱”陷阱），且 `swap_bom_part` **同步追加更新原理图（`.esch2`）与 PCB（`.epcb2`）**。
- **贴近真实工程的确定性几何 DRC**：
  - 支持解析 `.epcb2` 同网络铺铜多边形（`POUR` / `FILL`）与过孔（`VIA`）连通性，消除安装孔/地平面焊盘落入铺铜区域的 `UNROUTED_NET` 误报；
  - `CLEARANCE` 优先读取 `.epcb2` 工程自身声明的 `RULE`（`SAFE` 安全间距矩阵），支持 `--min-clearance <mil>` 覆盖，兜底对齐嘉立创常规 `4 mil` 工艺下限。
- **真实几何驱动的回滚保护（Rollback Guard）**：每次补丁均基于 `.eprj3` 追加写最终一致性日志，经复验发现**格式损坏、DRC 上升、引入新增违规、缺货回退或综合到手价恶化**时，立即逐字节回滚至上一合法快照并注入 `RollbackFeedback` 驱动下一轮避障改向。
- **极简上下文压缩**：将整份冗长的 `.eprj3` 源码与全量检查结果压缩为结构化 `RepairTicket JSON`，实测上下文 Token 压缩率 **95.4% – 96.8%**。
- **一键可视化体检与闭环对比报告（`--open`）**：零外链 CDN 单文件 `report.html` 内嵌 SVG 曲线与堆叠柱状图，替换清单直观展示旧/新库存、MOQ、换料费+料费及单站净省；`audit --open` 无需先跑 `fix` 即可弹出系统默认浏览器（Windows 兼容 `cmd /c start` 与 `explorer.exe` 自动回退，macOS `open`，Linux `xdg-open`）。

---

## 一、 闭环工作流架构

```mermaid
flowchart LR
  Input[".eprj3 工程目录或清单文件<br/>(.eprj3 + .esch2 + .epcb2)"] --> Snap["Snapshot Manager<br/>目录快照与逐字节回滚"]
  Snap --> Adapter{"EasyEdaCliAdapter<br/>(auto / cli / sandbox)"}
  Adapter --> RealCLI["RealCliAdapter<br/>lceda-pro / easyeda-pro<br/>(format validate / pcb_Drc / getBomFile)"]
  Adapter --> Sandbox["DeterministicSandboxAdapter<br/>离线几何 DRC (含 POUR/VIA/RULE) + DEVICE BOM"]
  RealCLI --> Supply["SupplyChainResolver<br/>Live API -> Local Cache -> Offline Catalog"]
  Sandbox --> Supply
  Supply --> Check["packages/checker<br/>格式校验 + DRC + 库存硬门禁 + N片综合到手价"]
  Check --> AuditHTML["audit --open<br/>独立单文件体检 report.html"]
  Check --> Gate{"DRC = 0 且无缺货<br/>且综合成本收敛?"}
  Gate -- "是" --> Report["packages/reporter<br/>report.md + 单文件 SVG report.html (--open)"]
  Gate -- "否 & 轮次未满" --> Comp["packages/compressor<br/>RepairTicket 极简工单 + Token 压缩率"]
  Comp --> Agent{"RepairAgent<br/>(内置零 Key 策略器 / OpenAI-Gemini API)"}
  Agent --> Apply["packages/core Patch Applier<br/>追加写 .eprj3 日志（SCH + PCB 同步）"]
  Apply --> ReCheck["Re-verify 复验"]
  ReCheck --> Guard{"Rollback Guard<br/>新违规 / 报错上升 / 格式错误 / 缺货或总价恶化?"}
  Guard -- "触发回滚" --> Rollback["逐字节恢复上一快照<br/>注入 RollbackFeedback"]
  Rollback --> Comp
  Guard -- "合法收敛" --> Commit["提交新快照 -> 下一轮"]
  Commit --> Gate
```

---

## 二、 实测量化 A/B 对比结果（`npm run verify` 实跑数据）

以下数据由 `npm run verify`（运行引擎模式 `Hybrid: lceda-pro format validate + Sandbox`，供应链模式 `Offline Catalog`，经济型打样 5 片）一键实测生成，所有修改前后 `.esch2` / `.epcb2` 均经真实 `lceda-pro format validate` 校验 **0 error / 0 warning**：

| 测试案例 | 优化目标 | DRC (前 → 后) | 缺货料号 (前 → 后) | MOQ 冗余 (前 → 后) | 基础库覆盖率 (按颗) | 料站数 (Feeder) | 5片综合总到手价 (换料费+料费) | 平均 Token 压缩率 | 轮次 / 回滚 | SCH↔PCB |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | ---: | :---: | :---: |
| **`case-1-dirty-drc-heal`**<br/>脏板自愈 + 真实几何障碍回滚 | `drc` | **5 → 0** | 0 → 0 | 30 → 30 颗 | 100.0% → 100.0% | 6 → 6 | ¥2.97 → ¥2.97 | **95.7%** | 3 / **1 次** | ✅ 100% |
| **`case-2-smt-cost-down`**<br/>8 颗扩展库冷门阻容/芯片降本合并 | `smt` | **0 → 0** | 0 → 0 | **75 → 45 颗** | **25.0% → 91.7%** | **11 → 9** | **¥204.18 → ¥40.93**<br/>(**净省 ¥163.25**，换料费省 ¥160) | **95.7%** | 2 / 0 | ✅ 100% |
| **`case-3-incremental-no-regression`**<br/>增量加装 LED + 限流电阻零回归 | `all` | **2 → 0** | 0 → 0 | 45 → 45 颗 | **75.0% → 100.0%** | 7 → 7 | **¥44.93 → ¥4.17**<br/>(**净省 ¥40.76**，换料费省 ¥40) | **96.8%** | 3 / 0 | ✅ 100% |
| **`case-4-stock-moq-optimize`**<br/>1 缺货料 + 50 颗高 MOQ 刺客料寻优 | `smt` | **0 → 0** | **1 → 0** | **190 → 20 颗**<br/>(-170 颗) | **42.9% → 100.0%** | **7 → 5** | **¥113.58 → ¥3.03**<br/>(**净省 ¥110.55**，换料费省 ¥80 + 料费省 ¥30.55) | **95.4%** | 1 / 0 | ✅ 100% |

> **真实商业多器件工程只读在线实测（35 颗器件 / 17 料站 USB 键盘工程，`--boards 5 --supply auto`）**：
> - 解析双面 `GND` 铺铜（`POUR`）与工程内声明的 `4.0157 mil` `SAFE` 安全间距规则后，实现 **0 项 DRC 误报**；
> - 首轮 `--no-cache` 实时命中 `Live API` **19/19** 颗真实 C 编号，拦截真实缺货项 `C400225`（库存 `0 < 需求 25 颗`），核算 5 片综合总到手价 ¥464.95（换料费 ¥160.00 + 采购费 ¥304.95，MOQ 冗余 18 颗），并给出 `C1711 → C49678`（基础库 MLCC，综合净省 ¥16.95）寻优建议；
> - 次轮复跑自动 19/19 命中 `Local Cache` 并通过 `--open` 一键输出独立体检版 `report.html`，原工程目录 `git status` 零改动。

---

## 三、 运行引擎模式与供应链数据源可观测性

CLI 控制台、JSON 输出、`report.md` 及 `report.html` 均同时显式标注 **EDA 引擎模式** 与 **供应链数据源**，绝不静默伪装：

| 运行模式标签 (`engineInfo.modeLabel`) | 触发条件 | 实际执行链路 |
| --- | --- | --- |
| **`Real CLI Bridge`** | `--mode cli`（或 `--mode auto` 且桌面桥接在线且工程可激活 PCB 画布） | 调用 `lceda-pro` / `easyeda-pro`：`open --headless true` → `invoke`（`eda.pcb_Drc.checkDetailed`、`getBomFile` UTF-16LE TSV 解码）→ `session close --destroy` + `format validate` |
| **`Hybrid: lceda-pro format validate + Sandbox`** | `--mode auto` 且本机已安装 `lceda-pro`（无活跃 GUI 画布或离线示例工程） | 真机 `lceda-pro format validate --file` 逐文件校验 `.esch2`/`.epcb2` + 内置确定性几何 DRC 与供应链引擎 |
| **`Pure Sandbox`** | `--mode sandbox` 或无嘉立创客户端的 CI 环境 | 零外部依赖运行内置格式校验器 + 确定性几何 DRC + 供应链成本引擎 |

| 供应链数据源标签 (`supplyInfo.primarySource`) | 触发条件 | 说明 |
| --- | --- | --- |
| **`Live API`** | `--supply auto`（缓存未命中/`--no-cache`）或 `--supply live` | 免登录直连 `cart.jlcpcb.com` / `wmsc.lcsc.com` / `jlcsearch.tscircuit.com` 实时查询库存、MOQ 与阶梯价 |
| **`Local Cache`** | `--supply auto` 且本地 `.jlc-smt-cache.json` 命中有效 TTL（24h） | 零网络延迟复用已查询的实时供应链快照 |
| **`Offline Catalog`** | `--supply offline` 或断网/超时/CI 自动容灾降级 | 回退至内置 56 颗基础库及离线参考库存/MOQ/阶梯价目录，确保 100% 确定性复现 |

---

## 四、 模块架构与目录说明

```text
jlc-smt-loop/
├── packages/
│   ├── core/          # 类型契约、.eprj3 日志解析（支持目录/.eprj3双入口、多段 DEVICE 继承、POUR/FILL/VIA/RULE）、SCH+PCB 同步写、快照回滚
│   ├── checker/       # EasyEdaCliAdapter、三层容灾 SupplyChainResolver、2D 几何 DRC（含铺铜连通与规则读取）、56 颗基础库目录、N 片综合到手价模型
│   ├── compressor/    # RepairTicket 极简工单压缩器（含缺货/高 MOQ 候选与到手价差）、邻域裁剪、Token 压缩统计
│   ├── loop/          # 有界自愈循环引擎、Rollback Guard（DRC+格式+缺货+总价守卫）、RuleAgent、OpenAI/Gemini LlmAgent
│   ├── reporter/      # 闭环 report.md/report.html（含新旧对比替换表）+ 独立体检版 audit report.md/report.html（零外链内嵌 SVG 图表）
│   ├── cli/           # `jlc-smt-loop` 命令行（audit / fix / report，支持 --boards / --supply / --no-cache / --min-clearance / --open）
│   └── mcp/           # 标准 stdio MCP Server（jlc-smt-loop-mcp，暴露 5 个工具并透传 boards / supplyMode / minClearanceMil）
├── examples/
│   ├── case-1-dirty-drc-heal/
│   ├── case-2-smt-cost-down/
│   ├── case-3-incremental-no-regression/
│   └── case-4-stock-moq-optimize/
├── scripts/
│   ├── generate-examples.ts   # 可复现生成全部 4 个规范 .eprj3 案例工程
│   └── verify.ts              # `npm run verify` 一键跑通并断言 4 案例全门禁
├── .github/workflows/ci.yml   # GitHub Actions 跨平台自动构建、单测与 4 案例验收
├── LICENSE
├── README.md
└── ACCEPTANCE.md
```

---

## 五、 CLI 与 MCP 接入指南

### 1. 环境要求与本地构建
- Node.js `>= 20.0.0`（完整兼容 Windows PowerShell、macOS、Linux）
- 可选：嘉立创EDA专业版桌面客户端 `v4.1.70+`（`lceda-pro` 或 `easyeda-pro`）

```bash
npm install
npm run build
npm test
npm run verify
```

### 2. CLI 常用命令（支持 `npx jlc-smt-loop`）

```bash
# 1. 一键可视化体检真实工程（支持传工程目录或 .eprj3 清单文件，绝不改动原工程目录）
npx jlc-smt-loop audit ./path/to/my-board --boards 5 --supply auto --open
npx jlc-smt-loop audit ./path/to/my-board/my-board.eprj3 --boards 5 --supply auto --no-cache

# 2. 自定义最小安全间距覆盖（mil；不传时优先读取 .epcb2 工程内 RULE，兜底 4 mil）
npx jlc-smt-loop audit ./path/to/my-board --min-clearance 6 --supply auto

# 3. 运行有界自愈与供应链降本闭环（默认生成 report.html，追加 --open 自动弹出浏览器）
npx jlc-smt-loop fix examples/case-1-dirty-drc-heal --goal drc --max-iterations 5 --supply offline --open
npx jlc-smt-loop fix examples/case-2-smt-cost-down --goal smt --boards 5 --supply offline --out ./out/case2 --open
npx jlc-smt-loop fix examples/case-3-incremental-no-regression --goal all --supply offline --out ./out/case3
npx jlc-smt-loop fix examples/case-4-stock-moq-optimize --goal smt --boards 5 --supply offline --out ./out/case4 --open

# 4. 强制走真实桌面桥接（需打开嘉立创EDA专业版客户端且工程含有效 PCB）
npx jlc-smt-loop audit ./path/to/my-board --mode cli

# 5. 使用 OpenAI / Gemini 兼容大模型驱动修复规划
# PowerShell:
#   $env:JLC_LOOP_API_KEY="sk-..."
#   $env:JLC_LOOP_BASE_URL="https://api.openai.com/v1"   # 或 Gemini OpenAI 兼容端点
#   $env:JLC_LOOP_MODEL="gpt-4o-mini"                     # 或 gemini-2.5-flash
npx jlc-smt-loop fix examples/case-1-dirty-drc-heal --agent llm --out ./out/llm-run --open

# 6. 从已有 run-result.json 或 audit-result.json 重新渲染可视化报告并打开
npx jlc-smt-loop report ./out/case4/run-result.json --open
```

> **CI / 无头环境提示**：设置环境变量 `JLC_LOOP_NO_BROWSER=1` 可在传入 `--open` 时正常生成 `report.html` 但跳过弹出系统浏览器窗口。

### 3. MCP Server 接入指南（Antigravity / Claude Code / Cursor）

构建后可直接通过 stdio 启动 `jlc-smt-loop` MCP Server，将以下片段加入 AI 助手的 MCP 配置文件：

```json
{
  "mcpServers": {
    "jlc-smt-loop": {
      "command": "node",
      "args": ["<repo-abs-path>/packages/mcp/dist/server.js"]
    }
  }
}
```

暴露的 5 个标准 MCP 工具（均支持 `boards`、`supplyMode` 及 `minClearanceMil` 透传）：

| MCP 工具名 | 功能说明 |
| --- | --- |
| `jlc_audit_project` | 对 `.eprj3` 工程执行格式校验、DRC（含铺铜导通与规则读取）、实时/缓存/离线库存门禁与 N 片综合到手价审计 |
| `jlc_compress_ticket` | 输出极简结构化 `RepairTicket JSON`（含缺货/高 MOQ 候选与到手价差）及 Token 压缩统计 |
| `jlc_run_heal_loop` | 执行有界自愈与供应链综合寻优闭环（含 Rollback Guard、SCH+PCB 同步与报告落盘） |
| `jlc_generate_report` | 从 `run-result.json` 生成 `report.md` 与单文件可视化 `report.html` |
| `jlc_lookup_basic_part` | 按 C 编号、封装、阻容值或型号查询基础库/实时库存、MOQ、阶梯价与 N 片到手价明细 |

---

## 六、 许可证

本项目采用 [MIT License](LICENSE) 开源。
