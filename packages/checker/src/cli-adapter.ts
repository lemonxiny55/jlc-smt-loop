import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  discoverProjectDocumentPaths,
  loadEprj3Project,
  loadManifest,
  normalizePosixPath,
  resolveProjectInput,
  validateProjectBuiltIn,
  type AdapterMode,
  type BasicLibraryPart,
  type BomItem,
  type CheckReport,
  type DrcCheckResult,
  type DrcViolation,
  type EasyEdaCliAdapter,
  type EngineInfo,
  type FormatProblem,
  type FormatValidationResult,
  type PricingTier,
  type SupplyMode
} from '@jlc-smt-loop/core';
import {
  findBasicCandidates,
  inferCategory,
  JLC_BASIC_LIBRARY,
  lookupBasicPartByLcsc,
  normalizePackage
} from './catalog/basic-library.js';
import { runDeterministicDrc } from './drc-engine.js';
import { calculateSmtCost, enrichBomWithSupply, extractBomFromDir, PRICING_RULES } from './smt-cost.js';
import {
  ResilientSupplyChainResolver,
  type SupplyChainProvider
} from './supply-chain.js';

const execFileAsync = promisify(execFile);

export type CliExecRunner = (
  command: string,
  args: string[],
  timeoutMs?: number
) => Promise<{ stdout: string; stderr: string }>;

const defaultExecRunner: CliExecRunner = async (command, args, timeoutMs = 20000) => {
  const { stdout, stderr } = await execFileAsync(command, args, {
    encoding: 'utf8',
    timeout: timeoutMs,
    windowsHide: true,
    maxBuffer: 10 * 1024 * 1024
  });
  return { stdout, stderr };
};

interface CliEnvelope<T = unknown> {
  ok: boolean;
  value?: T;
  error?: { code: string; message: string };
  logs?: string[];
  durationMs?: number;
}

interface CliDoctorValue {
  endpoint: string;
  connected: boolean;
  bridgeVersion: string | null;
  versionMatch: boolean | null;
}

interface CliFormatValidateValue {
  ok: boolean;
  summary?: { error?: number; warning?: number; info?: number };
  problems?: Array<{
    severity?: string;
    fileLine?: number;
    field?: string;
    message?: string;
    hint?: string;
  }>;
}

export interface DetectedCliInfo {
  found: boolean;
  distribution?: 'lceda-pro' | 'easyeda-pro';
  executable?: string;
  version?: string;
  bridgeConnected: boolean;
  versionMatch: boolean | null;
}

function parseJsonEnvelope<T>(stdout: string): CliEnvelope<T> {
  const trimmed = stdout.trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start === -1 || end === -1) {
    throw new Error(`CLI returned non-JSON output: ${trimmed.slice(0, 200)}`);
  }
  return JSON.parse(trimmed.slice(start, end + 1)) as CliEnvelope<T>;
}

export async function detectInstalledEasyEdaCli(
  options?: {
    preferredExecutable?: string;
    runner?: CliExecRunner;
  }
): Promise<DetectedCliInfo> {
  const runner = options?.runner ?? defaultExecRunner;
  const candidates: Array<{ exe: string; dist: 'lceda-pro' | 'easyeda-pro' }> = [];

  if (options?.preferredExecutable) {
    const dist = options.preferredExecutable.toLowerCase().includes('easyeda-pro')
      ? 'easyeda-pro'
      : 'lceda-pro';
    candidates.push({ exe: options.preferredExecutable, dist });
  } else {
    candidates.push(
      { exe: 'lceda-pro', dist: 'lceda-pro' },
      { exe: 'easyeda-pro', dist: 'easyeda-pro' }
    );
  }

  for (const cand of candidates) {
    try {
      const helpRes = await runner(cand.exe, ['--help'], 8000);
      const firstLine =
        helpRes.stdout
          .split(/\r?\n/)
          .map((l) => l.trim())
          .find((l) => l.length > 0) ?? '';
      const versionMatch = firstLine.match(/(\d+\.\d+\.\d+(?:\.[0-9a-f]+)?)/i);
      const version = versionMatch ? versionMatch[1] : '4.1.x';

      let bridgeConnected = false;
      let verMatch: boolean | null = null;
      try {
        const docRes = await runner(cand.exe, ['doctor'], 8000);
        const env = parseJsonEnvelope<CliDoctorValue>(docRes.stdout);
        if (env.ok && env.value) {
          bridgeConnected = Boolean(env.value.connected);
          verMatch = env.value.versionMatch ?? null;
        }
      } catch {
        bridgeConnected = false;
      }

      return {
        found: true,
        distribution: cand.dist,
        executable: cand.exe,
        version,
        bridgeConnected,
        versionMatch: verMatch
      };
    } catch {
      // Try next candidate
    }
  }

  return {
    found: false,
    bridgeConnected: false,
    versionMatch: null
  };
}

/**
 * Decodes EasyEDA Pro CSV BOM (UTF-16LE with FF FE BOM, tab-separated) into BomItem[].
 */
export function parseEasyEdaBomTsv(
  rawBufferOrBase64: Buffer | string,
  catalog: BasicLibraryPart[] = JLC_BASIC_LIBRARY
): BomItem[] {
  const buf =
    typeof rawBufferOrBase64 === 'string'
      ? Buffer.from(rawBufferOrBase64, 'base64')
      : rawBufferOrBase64;
  const text =
    buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe
      ? buf.subarray(2).toString('utf16le')
      : buf.toString('utf8');

  const lines = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const headers = lines[0].split('\t').map((h) => h.trim().replace(/^"|"$/g, '').toLowerCase());
  const col = (...names: string[]) => headers.findIndex((h) => names.some((n) => h.includes(n)));

  const iDes = col('designator', '位号');
  const iVal = col('value', '值', 'comment', '规格');
  const iPkg = col('supplier footprint', 'footprint', 'package', '封装');
  const iLcsc = col('supplier part', 'lcsc', '立创', '商品编号', '供应商器件');
  const iMfr = col('manufacturer part', '型号', 'name', '器件');
  const iClass = col('jlcpcb part class', 'part class', '基础库', '库类型');

  const items: BomItem[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split('\t').map((c) => c.trim().replace(/^"|"$/g, ''));
    const desRaw = iDes >= 0 ? cells[iDes] ?? '' : '';
    const designators = desRaw
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const value = iVal >= 0 ? cells[iVal] ?? '' : '';
    const pkg = normalizePackage(iPkg >= 0 ? cells[iPkg] ?? '' : '');
    const lcscPart = (iLcsc >= 0 ? cells[iLcsc] ?? '' : '').toUpperCase();
    const mfrPart = iMfr >= 0 ? cells[iMfr] ?? '' : value;
    const jlcClass = (iClass >= 0 ? cells[iClass] ?? '' : '').toLowerCase();

    for (const des of designators) {
      const basic = lcscPart ? lookupBasicPartByLcsc(lcscPart, catalog) : undefined;
      const category = basic?.category ?? inferCategory(des, value, mfrPart);
      const libraryType: BomItem['libraryType'] = jlcClass.includes('basic') || jlcClass.includes('基础')
        ? 'basic'
        : jlcClass.includes('extended') || jlcClass.includes('扩展')
          ? 'extended'
          : basic
            ? 'basic'
            : lcscPart
              ? 'extended'
              : 'unknown';
      items.push({
        designator: des,
        componentId: des,
        name: mfrPart || value,
        value: value || mfrPart,
        package: pkg || basic?.package || 'UNKNOWN',
        lcscPart: lcscPart || 'UNASSIGNED',
        manufacturerPart: mfrPart,
        libraryType,
        category,
        unitPriceCny: basic?.unitPriceCny ?? 0.05,
        addIntoBom: true,
        schPcbSynced: true
      });
    }
  }
  return items;
}

/**
 * Deterministic Sandbox Adapter:
 * - Operates directly on .eprj3 directories without GUI or EasyEDA client.
 * - Optionally uses local `lceda-pro format validate` when in Hybrid mode.
 */
export class DeterministicSandboxAdapter implements EasyEdaCliAdapter {
  readonly engineInfo: EngineInfo;
  private readonly cliExecutable?: string;
  private readonly cliDistribution?: 'lceda-pro' | 'easyeda-pro';
  private readonly runner: CliExecRunner;
  private readonly catalog: BasicLibraryPart[];
  private readonly minClearanceMil?: number;

  constructor(options?: {
    cliExecutable?: string;
    cliDistribution?: 'lceda-pro' | 'easyeda-pro';
    cliVersion?: string;
    runner?: CliExecRunner;
    catalog?: BasicLibraryPart[];
    minClearanceMil?: number;
  }) {
    this.cliExecutable = options?.cliExecutable;
    this.cliDistribution = options?.cliDistribution;
    this.runner = options?.runner ?? defaultExecRunner;
    this.catalog = options?.catalog ?? JLC_BASIC_LIBRARY;
    this.minClearanceMil = options?.minClearanceMil;

    const isHybrid = Boolean(this.cliExecutable && this.cliDistribution);
    const modeLabel = isHybrid
      ? this.cliDistribution === 'easyeda-pro'
        ? 'Hybrid: easyeda-pro format validate + Sandbox'
        : 'Hybrid: lceda-pro format validate + Sandbox'
      : 'Pure Sandbox';

    this.engineInfo = {
      modeLabel,
      adapterMode: 'sandbox',
      name: isHybrid
        ? `jlc-smt-loop Sandbox + ${this.cliDistribution}`
        : 'jlc-smt-loop Deterministic Sandbox',
      version: options?.cliVersion ?? '0.2.0',
      executable: this.cliExecutable,
      bridgeConnected: false,
      formatValidator: isHybrid ? this.cliDistribution! : 'builtin'
    };
  }

  async validateFormat(projectPathOrFile: string): Promise<FormatValidationResult> {
    if (!this.cliExecutable || !this.cliDistribution) {
      return validateProjectBuiltIn(projectPathOrFile);
    }

    const { projectDir, manifest } = loadManifest(projectPathOrFile);
    const discovered = discoverProjectDocumentPaths(projectDir, manifest);
    const relPaths = [...discovered.schematics, ...discovered.pcbs];

    const filesChecked: string[] = [];
    const problems: FormatProblem[] = [];
    let errorCount = 0;
    let warnCount = 0;

    for (const rel of relPaths) {
      const abs = normalizePosixPath(path.resolve(projectDir, rel));
      filesChecked.push(normalizePosixPath(rel));
      const { stdout } = await this.runner(this.cliExecutable, ['format', 'validate', '--file', abs]);
      const env = parseJsonEnvelope<CliFormatValidateValue>(stdout);
      if (!env.ok || !env.value) {
        errorCount += 1;
        problems.push({
          file: normalizePosixPath(rel),
          line: 0,
          severity: 'ERROR',
          message: env.error?.message ?? 'CLI format validate invocation failed'
        });
        continue;
      }

      const fileErrs = env.value.summary?.error ?? 0;
      const fileWarns = env.value.summary?.warning ?? 0;
      errorCount += fileErrs;
      warnCount += fileWarns;

      for (const p of env.value.problems ?? []) {
        const sev = (p.severity ?? 'error').toLowerCase();
        if (sev === 'info') continue;
        problems.push({
          file: normalizePosixPath(rel),
          line: p.fileLine ?? 0,
          severity: sev === 'warning' ? 'WARN' : 'ERROR',
          field: p.field,
          message: p.message ?? 'Format validation problem',
          hint: p.hint
        });
      }
    }

    return {
      ok: errorCount === 0,
      validator: this.cliDistribution,
      filesChecked,
      errorCount,
      warnCount,
      problems
    };
  }

  async runDrc(
    projectDir: string,
    options?: { minClearanceMil?: number }
  ): Promise<DrcCheckResult> {
    const minClearanceMil = options?.minClearanceMil ?? this.minClearanceMil;
    return runDeterministicDrc(
      projectDir,
      minClearanceMil !== undefined ? { minClearanceMil } : undefined
    );
  }

  async extractBom(projectDir: string): Promise<BomItem[]> {
    return extractBomFromDir(projectDir, this.catalog);
  }
}

/**
 * Real EasyEDA Pro / JLCEDA Pro CLI Bridge Adapter.
 * Executes official `lceda-pro` / `easyeda-pro` commands:
 *   open -> invoke (pcb_Drc.checkDetailed / sch_Drc.check / pcb_ManufactureData.getBomFile) -> session close --destroy
 */
export class RealCliAdapter implements EasyEdaCliAdapter {
  readonly engineInfo: EngineInfo;
  private readonly executable: string;
  private readonly distribution: 'lceda-pro' | 'easyeda-pro';
  private readonly runner: CliExecRunner;
  private readonly catalog: BasicLibraryPart[];
  private readonly readyTimeoutMs: number;

  constructor(options: {
    executable: string;
    distribution: 'lceda-pro' | 'easyeda-pro';
    version?: string;
    bridgeConnected?: boolean;
    runner?: CliExecRunner;
    catalog?: BasicLibraryPart[];
    readyTimeoutMs?: number;
  }) {
    this.executable = options.executable;
    this.distribution = options.distribution;
    this.runner = options.runner ?? defaultExecRunner;
    this.catalog = options.catalog ?? JLC_BASIC_LIBRARY;
    this.readyTimeoutMs = options.readyTimeoutMs ?? 30000;
    this.engineInfo = {
      modeLabel: 'Real CLI Bridge',
      adapterMode: 'cli',
      name: `${options.distribution} CLI Bridge`,
      version: options.version ?? '4.1.x',
      executable: options.executable,
      bridgeConnected: options.bridgeConnected ?? true,
      formatValidator: options.distribution
    };
  }

  private async withSession<T>(
    projectPathOrFile: string,
    fn: (sessionId: string) => Promise<T>
  ): Promise<T> {
    const { manifestPath, projectDir } = loadManifest(projectPathOrFile);
    if (!manifestPath) {
      throw new Error(`No .eprj3 manifest file found in ${projectDir} for CLI session open`);
    }
    const openRes = await this.runner(this.executable, [
      'open',
      '--path',
      normalizePosixPath(manifestPath),
      '--headless',
      'true'
    ]);
    const openEnv = parseJsonEnvelope<{ sessionId: string }>(openRes.stdout);
    if (!openEnv.ok || !openEnv.value?.sessionId) {
      throw new Error(
        `Failed to open EasyEDA session: ${openEnv.error?.code ?? 'UNKNOWN'} ${openEnv.error?.message ?? ''}`
      );
    }

    const sessionId = openEnv.value.sessionId;
    try {
      return await fn(sessionId);
    } finally {
      await this.runner(this.executable, [
        'session',
        'close',
        '--session',
        sessionId,
        '--destroy'
      ]).catch(() => undefined);
    }
  }

  private async invokeScript<T>(
    sessionId: string,
    scriptSource: string,
    args?: Record<string, unknown>,
    timeoutMs = 60000
  ): Promise<T> {
    const tmpFile = path.join(
      os.tmpdir(),
      `jlc-smt-loop-invoke-${Date.now()}-${Math.random().toString(16).slice(2)}.js`
    );
    fs.writeFileSync(tmpFile, scriptSource, 'utf8');
    try {
      const cliArgs = [
        'invoke',
        '--session',
        sessionId,
        '--code-file',
        normalizePosixPath(tmpFile),
        '--timeout',
        String(timeoutMs)
      ];
      if (args) {
        cliArgs.push('--args', JSON.stringify(args));
      }
      const res = await this.runner(this.executable, cliArgs, timeoutMs + 5000);
      const env = parseJsonEnvelope<T>(res.stdout);
      if (!env.ok) {
        throw new Error(
          `EasyEDA invoke failed: ${env.error?.code ?? 'UNKNOWN'} ${env.error?.message ?? ''}`
        );
      }
      return env.value as T;
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  }

  async validateFormat(projectDir: string): Promise<FormatValidationResult> {
    const delegate = new DeterministicSandboxAdapter({
      cliExecutable: this.executable,
      cliDistribution: this.distribution,
      cliVersion: this.engineInfo.version,
      runner: this.runner,
      catalog: this.catalog
    });
    return delegate.validateFormat(projectDir);
  }

  async runDrc(projectDir: string): Promise<DrcCheckResult> {
    return this.withSession(projectDir, async (sessionId) => {
      const script = `
        await eda.dmt_Project.waitForReady(undefined, ${this.readyTimeoutMs});
        const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
        if (!pcbs || pcbs.length === 0) {
          throw new Error('NO_PCB_DOCUMENT_OPEN: No PCB document discovered by JLCEDA editor in this .eprj3 project');
        }
        const tabId = await eda.dmt_EditorControl.openDocument(pcbs[0].uuid);
        if (!tabId || !(await eda.dmt_EditorControl.waitForDocumentReady(tabId, ${this.readyTimeoutMs}))) {
          throw new Error('PCB_CANVAS_NOT_READY: Failed to activate PCB canvas tab');
        }
        const pcbResult = await eda.pcb_Drc.checkDetailed({ includeGroups: true });
        return { pcbResult };
      `;
      interface RawPcbViolation {
        ruleName: string;
        errorType: string;
        layerIds: number[];
        position: { x: number; y: number };
        obj1: string;
        obj1Type: string;
        obj2?: string;
        obj2Type?: string;
        explanation: string;
        minDistance?: number;
        clearance?: number;
        globalIndex: string;
      }
      interface RawPcbResult {
        state: 'passed' | 'failed' | 'incomplete';
        totalCount: number;
        failedItems: number;
        violations: RawPcbViolation[];
        groups?: Array<{ name: string; count: number }>;
        checkedAt?: number;
      }

      const payload = await this.invokeScript<{ pcbResult: RawPcbResult }>(sessionId, script);
      const raw = payload.pcbResult;

      // Note: EasyEDA IPCB_DrcViolation reports minDistance & clearance in 10 mil units.
      const violations: DrcViolation[] = (raw.violations ?? []).map((v) => ({
        id: `${v.ruleName}:${v.globalIndex}:${v.obj1}:${v.obj2 ?? ''}`,
        ruleName: v.ruleName,
        errorType: v.errorType,
        severity: 'error',
        layerIds: v.layerIds ?? [],
        positionMil: v.position ?? { x: 0, y: 0 },
        obj1: v.obj1,
        obj1Type: v.obj1Type,
        obj2: v.obj2,
        obj2Type: v.obj2Type,
        measuredMil: v.minDistance !== undefined ? v.minDistance * 10 : undefined,
        requiredMil: v.clearance !== undefined ? v.clearance * 10 : undefined,
        explanation: v.explanation
      }));

      return {
        state: raw.state === 'passed' && violations.length === 0 ? 'passed' : raw.state,
        totalCount: violations.length,
        errorCount: violations.length,
        warnCount: 0,
        failedItems: raw.failedItems ?? 0,
        violations,
        groups: raw.groups ?? [],
        checkedAt: raw.checkedAt ?? Date.now()
      };
    });
  }

  async extractBom(projectDir: string): Promise<BomItem[]> {
    return this.withSession(projectDir, async (sessionId) => {
      const script = `
        await eda.dmt_Project.waitForReady(undefined, 30000);
        const bomFile = await eda.pcb_ManufactureData.getBomFile(
          'jlc_loop_bom',
          'csv',
          undefined,
          [{ property: 'Add into BOM', includeValue: 'yes' }]
        );
        if (!bomFile) return { base64: '' };
        const b64 = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
          reader.readAsDataURL(bomFile);
        });
        return { base64: b64 };
      `;
      const payload = await this.invokeScript<{ base64: string }>(sessionId, script);
      if (!payload.base64) {
        return extractBomFromDir(projectDir, this.catalog);
      }
      return parseEasyEdaBomTsv(payload.base64, this.catalog);
    });
  }
}

/**
 * Resilient Auto Adapter:
 * When CLI bridge is connected in `--mode auto`, attempts Real CLI Bridge first;
 * if an offline .eprj3 project cannot activate an editor PCB canvas headlessly,
 * transparently switches to Hybrid (real `lceda-pro format validate` + Sandbox)
 * and updates `engineInfo.modeLabel` accurately so reports reflect real execution.
 */
class AutoResilientCliAdapter implements EasyEdaCliAdapter {
  private activeAdapter: EasyEdaCliAdapter;
  private readonly fallbackAdapter: DeterministicSandboxAdapter;
  private downgraded = false;

  constructor(realAdapter: RealCliAdapter, fallbackAdapter: DeterministicSandboxAdapter) {
    this.activeAdapter = realAdapter;
    this.fallbackAdapter = fallbackAdapter;
  }

  get engineInfo(): EngineInfo {
    return this.activeAdapter.engineInfo;
  }

  async validateFormat(projectDir: string): Promise<FormatValidationResult> {
    return this.activeAdapter.validateFormat(projectDir);
  }

  async runDrc(
    projectDir: string,
    options?: { minClearanceMil?: number }
  ): Promise<DrcCheckResult> {
    if (this.downgraded) {
      return this.fallbackAdapter.runDrc(projectDir, options);
    }
    try {
      return await this.activeAdapter.runDrc(projectDir, options);
    } catch {
      this.downgraded = true;
      this.activeAdapter = this.fallbackAdapter;
      return this.fallbackAdapter.runDrc(projectDir, options);
    }
  }

  async extractBom(projectDir: string): Promise<BomItem[]> {
    if (this.downgraded) {
      return this.fallbackAdapter.extractBom(projectDir);
    }
    try {
      return await this.activeAdapter.extractBom(projectDir);
    } catch {
      this.downgraded = true;
      this.activeAdapter = this.fallbackAdapter;
      return this.fallbackAdapter.extractBom(projectDir);
    }
  }
}

export async function createEasyEdaAdapter(options?: {
  mode?: AdapterMode;
  cliExecutable?: string;
  runner?: CliExecRunner;
  catalog?: BasicLibraryPart[];
  minClearanceMil?: number;
}): Promise<EasyEdaCliAdapter> {
  const mode: AdapterMode = options?.mode ?? 'auto';
  const runner = options?.runner ?? defaultExecRunner;
  const catalog = options?.catalog ?? JLC_BASIC_LIBRARY;
  const minClearanceMil = options?.minClearanceMil;

  if (mode === 'sandbox') {
    return new DeterministicSandboxAdapter({ runner, catalog, minClearanceMil });
  }

  const detected = await detectInstalledEasyEdaCli({
    preferredExecutable: options?.cliExecutable,
    runner
  });

  if (mode === 'cli') {
    if (!detected.found || !detected.executable || !detected.distribution) {
      throw new Error(
        'Requested --mode cli, but neither lceda-pro nor easyeda-pro (>= 4.1.70) was detected on PATH.'
      );
    }
    if (!detected.bridgeConnected) {
      throw new Error(
        `Detected ${detected.distribution} ${detected.version}, but GUI bridge is not connected (doctor.connected=false). Open the desktop client or use --mode auto / --mode sandbox.`
      );
    }
    return new RealCliAdapter({
      executable: detected.executable,
      distribution: detected.distribution,
      version: detected.version,
      bridgeConnected: true,
      runner,
      catalog
    });
  }

  // mode === 'auto'
  if (detected.found && detected.executable && detected.distribution) {
    const hybridFallback = new DeterministicSandboxAdapter({
      cliExecutable: detected.executable,
      cliDistribution: detected.distribution,
      cliVersion: detected.version,
      runner,
      catalog,
      minClearanceMil
    });
    if (detected.bridgeConnected) {
      const realCli = new RealCliAdapter({
        executable: detected.executable,
        distribution: detected.distribution,
        version: detected.version,
        bridgeConnected: true,
        runner,
        catalog,
        readyTimeoutMs: 4000
      });
      return new AutoResilientCliAdapter(realCli, hybridFallback);
    }
    return hybridFallback;
  }

  return new DeterministicSandboxAdapter({ runner, catalog, minClearanceMil });
}

export async function checkProject(
  projectPathOrFile: string,
  options?: {
    adapter?: EasyEdaCliAdapter;
    mode?: AdapterMode;
    pricingTier?: PricingTier;
    boardQuantity?: number;
    passiveAttritionQty?: number;
    supplyMode?: SupplyMode;
    noCache?: boolean;
    cachePath?: string;
    liveProvider?: SupplyChainProvider;
    supplyResolver?: ResilientSupplyChainResolver;
    catalog?: BasicLibraryPart[];
    minClearanceMil?: number;
  }
): Promise<CheckReport> {
  const catalog = options?.catalog ?? JLC_BASIC_LIBRARY;
  const pricingTier: PricingTier = options?.pricingTier ?? 'economic';
  const boardQuantity = Math.max(1, options?.boardQuantity ?? 5);
  const supplyMode: SupplyMode = options?.supplyMode ?? 'offline';

  const adapter =
    options?.adapter ??
    (await createEasyEdaAdapter({
      mode: options?.mode ?? 'auto',
      catalog,
      minClearanceMil: options?.minClearanceMil
    }));

  const { projectDir: absDir } = resolveProjectInput(projectPathOrFile);
  const project = loadEprj3Project(absDir);

  // Execute sequentially to avoid concurrent CLI session contention on the same .eprj3 project
  const formatValidation = await adapter.validateFormat(absDir);
  const drc = await adapter.runDrc(
    absDir,
    options?.minClearanceMil !== undefined
      ? { minClearanceMil: options.minClearanceMil }
      : undefined
  );
  const rawBom = await adapter.extractBom(absDir);

  // Resolve real-time / cached / offline supply data for all BOM parts + candidate replacements
  const resolver =
    options?.supplyResolver ??
    new ResilientSupplyChainResolver({
      mode: supplyMode,
      noCache: options?.noCache,
      cachePath: options?.cachePath,
      liveProvider: options?.liveProvider,
      catalog,
      supplyHints: project.manifest.supplyHints
    });

  const partsToLookup = new Set<string>();
  for (const item of rawBom) {
    if (item.lcscPart && item.lcscPart !== 'UNASSIGNED') {
      partsToLookup.add(item.lcscPart.toUpperCase());
    }
    const cands = findBasicCandidates(item, PRICING_RULES[pricingTier].feederFeePerExtendedCny, catalog);
    for (const c of cands) {
      partsToLookup.add(c.lcscPart.toUpperCase());
    }
  }

  const supplyRecords = await resolver.lookupMany(Array.from(partsToLookup));
  const bom = enrichBomWithSupply(rawBom, supplyRecords, catalog);

  const smtCost = calculateSmtCost(bom, {
    pricingTier,
    boardQuantity,
    passiveAttritionQty: options?.passiveAttritionQty,
    supplyMode,
    supplyRecords,
    catalog
  });

  const supplyInfo = resolver.getSupplyInfo();

  return {
    projectName: project.projectName,
    projectDir: absDir,
    engineInfo: adapter.engineInfo,
    supplyInfo,
    formatValidation,
    drc,
    bom,
    smtCost,
    checkedAt: Date.now()
  };
}
