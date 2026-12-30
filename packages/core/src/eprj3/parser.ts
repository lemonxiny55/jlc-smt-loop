import fs from 'node:fs';
import path from 'node:path';
import type {
  BoardBoundsMil,
  ComponentAttrEntry,
  DocHeadPayload,
  EmbeddedDeviceMeta,
  Eprj3LogRecord,
  Eprj3Manifest,
  FormatProblem,
  FormatValidationResult,
  ParsedEprj3Project,
  ParsedLogDocument,
  ParsedLogSection,
  PcbDeclaredDesignRules,
  PcbLine,
  PcbPad,
  PcbPoint2D,
  PcbPourRegion,
  PcbString,
  PcbVia,
  ResolvedComponent
} from '../types.js';

const CANVAS_DOC_TYPES = new Set([
  'SCH_PAGE',
  'SYMBOL',
  'SIMULATION',
  'PCB',
  'FOOTPRINT',
  'PANEL',
  'PANEL_LIB'
]);

const SKIP_SCAN_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  '.tmp',
  'artifacts',
  'mechanical',
  'video',
  'fab'
]);

const EDA_DESIGN_EXTS = new Set(['.eprj3', '.esch2', '.epcb2', '.epan2', '.ecfg', '.evar']);

const HEX16_OR_32_RE = /^(?:[0-9a-f]{16}|[0-9a-f]{32})$/;
const LCSC_CODE_RE = /^C\d{2,}$/i;

/**
 * EasyEDA Pro Eventual Consistency record winner comparison.
 * Higher ticket wins; if equal, lexicographically larger client wins.
 */
export function compareConsistencyRecords(
  a: Pick<Eprj3LogRecord, 'outer' | 'docClient'>,
  b: Pick<Eprj3LogRecord, 'outer' | 'docClient'>
): number {
  if (a.outer.ticket !== b.outer.ticket) {
    return a.outer.ticket - b.outer.ticket;
  }
  if (a.docClient === b.docClient) return 0;
  return a.docClient > b.docClient ? 1 : -1;
}

export function normalizePosixPath(p: string): string {
  return p.replace(/\\/g, '/');
}

export function stripRecordTerminator(line: string, isLastLine: boolean): string {
  if (!isLastLine) {
    return line.endsWith('|') ? line.slice(0, -1) : line;
  }
  if (line.endsWith('|||')) {
    return line.slice(0, -1);
  }
  if (line.endsWith('|') && !line.endsWith('||')) {
    return line.slice(0, -1);
  }
  return line;
}

/**
 * Accepts EITHER an .eprj3 project directory OR a direct path to a `.eprj3` manifest file
 * (or any file inside the project), returning the resolved project root directory and optional manifest path.
 */
export function resolveProjectInput(inputPath: string): {
  projectDir: string;
  manifestPath?: string;
} {
  const abs = path.resolve(inputPath);
  if (!fs.existsSync(abs)) {
    throw new Error(`Project path does not exist: ${abs}`);
  }
  const stat = fs.statSync(abs);
  if (stat.isFile()) {
    const projectDir = path.dirname(abs);
    if (abs.toLowerCase().endsWith('.eprj3')) {
      return { projectDir, manifestPath: abs };
    }
    return { projectDir, manifestPath: findManifestPathOptional(projectDir) };
  }
  return { projectDir: abs, manifestPath: findManifestPathOptional(abs) };
}

export function findManifestPathOptional(projectDir: string): string | undefined {
  const entries = fs.readdirSync(projectDir, { withFileTypes: true });
  const manifestFile = entries.find((e) => e.isFile() && e.name.toLowerCase().endsWith('.eprj3'));
  return manifestFile ? path.join(projectDir, manifestFile.name) : undefined;
}

export function findManifestPath(projectDir: string): string {
  const resolved = resolveProjectInput(projectDir);
  if (!resolved.manifestPath) {
    throw new Error(`No .eprj3 manifest found in directory: ${resolved.projectDir}`);
  }
  return resolved.manifestPath;
}

export function loadManifest(projectPathOrFile: string): {
  projectDir: string;
  manifestPath?: string;
  manifest: Eprj3Manifest;
} {
  const { projectDir, manifestPath } = resolveProjectInput(projectPathOrFile);
  if (!manifestPath || !fs.existsSync(manifestPath)) {
    return {
      projectDir,
      manifestPath: undefined,
      manifest: {
        name: path.basename(projectDir)
      }
    };
  }
  const raw = fs.readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, '');
  let manifest: Eprj3Manifest = {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      manifest = parsed as Eprj3Manifest;
    }
  } catch {
    manifest = { name: path.basename(projectDir) };
  }
  return { projectDir, manifestPath, manifest };
}

function scanDirectoryForEdaDocs(
  rootDir: string
): { schematics: string[]; pcbs: string[]; panels: string[] } {
  const schematics: string[] = [];
  const pcbs: string[] = [];
  const panels: string[] = [];

  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (SKIP_SCAN_DIRS.has(entry.name)) continue;
        walk(path.join(dir, entry.name));
      } else if (entry.isFile()) {
        const lower = entry.name.toLowerCase();
        const rel = normalizePosixPath(path.relative(rootDir, path.join(dir, entry.name)));
        if (lower.endsWith('.esch2')) {
          schematics.push(rel);
        } else if (lower.endsWith('.epcb2')) {
          pcbs.push(rel);
        } else if (lower.endsWith('.epan2')) {
          panels.push(rel);
        }
      }
    }
  };

  walk(rootDir);
  schematics.sort();
  pcbs.sort();
  panels.sort();
  return { schematics, pcbs, panels };
}

/**
 * Discovers schematic (.esch2), PCB (.epcb2), and panel (.epan2) relative paths.
 * Supports:
 *   1. Official JLCEDA Pro `.eprj3` manifest (`profile.schematics` / `profile.sheets` / `profile.pcbs`)
 *   2. Legacy/structured `documents.{schematics,pcbs,panels}` manifest
 *   3. Automatic recursive directory fallback when fields are missing or incomplete
 */
export function discoverProjectDocumentPaths(
  projectDir: string,
  manifest?: Eprj3Manifest
): { schematics: string[]; pcbs: string[]; panels: string[] } {
  const schSet = new Set<string>();
  const pcbSet = new Set<string>();
  const panelSet = new Set<string>();

  const addIfExists = (rel: string, target: Set<string>) => {
    const norm = normalizePosixPath(rel);
    if (fs.existsSync(path.resolve(projectDir, norm))) {
      target.add(norm);
    }
  };

  // Schema A: structured `documents.{schematics, pcbs, panels}`
  if (manifest?.documents && typeof manifest.documents === 'object') {
    if (Array.isArray(manifest.documents.schematics)) {
      for (const s of manifest.documents.schematics) {
        if (s && typeof s.path === 'string') addIfExists(s.path, schSet);
      }
    }
    if (Array.isArray(manifest.documents.pcbs)) {
      for (const p of manifest.documents.pcbs) {
        if (p && typeof p.path === 'string') addIfExists(p.path, pcbSet);
      }
    }
    if (Array.isArray(manifest.documents.panels)) {
      for (const pn of manifest.documents.panels) {
        if (pn && typeof pn.path === 'string') addIfExists(pn.path, panelSet);
      }
    }
  }

  // Schema B: official JLCEDA Pro `.eprj3` `profile.{schematics, sheets, pcbs, panels}`
  if (manifest?.profile && typeof manifest.profile === 'object') {
    const prof = manifest.profile;
    const schNameByUuid = new Map<string, string>();
    if (prof.schematics && typeof prof.schematics === 'object') {
      for (const [uuid, sch] of Object.entries(prof.schematics)) {
        const folderName = sch?.name || sch?.title;
        if (folderName) schNameByUuid.set(sch.uuid || uuid, folderName);
      }
    }
    if (prof.sheets && typeof prof.sheets === 'object') {
      for (const sheet of Object.values(prof.sheets)) {
        if (!sheet?.title) continue;
        const schFolder = sheet.schematic_uuid ? schNameByUuid.get(sheet.schematic_uuid) : undefined;
        if (schFolder) {
          addIfExists(`sch/${schFolder}/${sheet.title}.esch2`, schSet);
        }
      }
    }
    if (prof.pcbs && typeof prof.pcbs === 'object') {
      for (const pcb of Object.values(prof.pcbs)) {
        if (pcb?.title) {
          addIfExists(`pcb/${pcb.title}.epcb2`, pcbSet);
        }
      }
    }
    if (prof.panels && typeof prof.panels === 'object') {
      for (const panel of Object.values(prof.panels)) {
        if (panel?.title) {
          addIfExists(`panel/${panel.title}.epan2`, panelSet);
        }
      }
    }
  }

  // Schema C: automatic recursive directory scan fallback whenever schematic or PCB discovery is empty
  if (schSet.size === 0 || pcbSet.size === 0) {
    const scanned = scanDirectoryForEdaDocs(projectDir);
    if (schSet.size === 0) {
      for (const s of scanned.schematics) schSet.add(s);
    }
    if (pcbSet.size === 0) {
      for (const p of scanned.pcbs) pcbSet.add(p);
    }
    if (panelSet.size === 0) {
      for (const pn of scanned.panels) panelSet.add(pn);
    }
  }

  return {
    schematics: Array.from(schSet).sort(),
    pcbs: Array.from(pcbSet).sort(),
    panels: Array.from(panelSet).sort()
  };
}

/**
 * Parses an EasyEDA Pro `.epcb2` / `.esch2` log document.
 * Properly handles multi-DOCHEAD files (embedded SYMBOL / FOOTPRINT / DEVICE / BLOB sections
 * alongside the primary PCB or SCH_PAGE section), resolving Eventual Consistency per section.
 */
export function parseLogDocumentText(
  content: string,
  filePath: string,
  relativePath: string
): ParsedLogDocument {
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const rawLines = normalized.split('\n').filter((line) => line.trim().length > 0);
  if (rawLines.length === 0) {
    throw new Error(`Empty EasyEDA log document: ${filePath}`);
  }

  interface MutableSection {
    docHead: DocHeadPayload;
    records: Eprj3LogRecord[];
    winnerById: Map<string, Eprj3LogRecord>;
    maxTicket: number;
  }

  const mutableSections: MutableSection[] = [];
  let currentSection: MutableSection | null = null;
  const allRecords: Eprj3LogRecord[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    const lineNumber = i + 1;
    const isLast = i === rawLines.length - 1;
    const line = stripRecordTerminator(rawLines[i], isLast);

    const sepIdx = line.indexOf('||');
    if (sepIdx === -1) {
      throw new Error(`Malformed log line (missing '||') at ${filePath}:${lineNumber}`);
    }

    const outerStr = line.slice(0, sepIdx).trim();
    const innerStr = line.slice(sepIdx + 2);

    let outer: { type: string; id?: string; ticket: number };
    try {
      outer = JSON.parse(outerStr) as { type: string; id?: string; ticket: number };
    } catch (err) {
      throw new Error(
        `Invalid outer JSON at ${filePath}:${lineNumber}: ${(err as Error).message}`
      );
    }

    const isDeleted = innerStr.trim().length === 0;
    let inner: Record<string, unknown> | null = null;
    if (!isDeleted) {
      try {
        inner = JSON.parse(innerStr) as Record<string, unknown>;
      } catch (err) {
        throw new Error(
          `Invalid inner JSON at ${filePath}:${lineNumber}: ${(err as Error).message}`
        );
      }
    }

    if (outer.type === 'DOCHEAD') {
      if (!inner) {
        throw new Error(`DOCHEAD missing payload at ${filePath}:${lineNumber}`);
      }
      const docHead = inner as unknown as DocHeadPayload;
      const headRec: Eprj3LogRecord = {
        outer,
        inner,
        rawInner: innerStr,
        isDeleted: false,
        lineNumber,
        docType: docHead.docType,
        docClient: docHead.client ?? '',
        docUuid: docHead.uuid ?? ''
      };
      currentSection = {
        docHead,
        records: [headRec],
        winnerById: new Map(),
        maxTicket: typeof outer.ticket === 'number' ? outer.ticket : 0
      };
      mutableSections.push(currentSection);
      allRecords.push(headRec);
      continue;
    }

    if (!currentSection) {
      if (outer.type === 'EDIT_HEAD') continue;
      throw new Error(`Record before DOCHEAD at ${filePath}:${lineNumber}`);
    }

    if (typeof outer.ticket === 'number' && outer.ticket > currentSection.maxTicket) {
      currentSection.maxTicket = outer.ticket;
    }

    const rec: Eprj3LogRecord = {
      outer,
      inner,
      rawInner: innerStr,
      isDeleted,
      lineNumber,
      docType: currentSection.docHead.docType,
      docClient: currentSection.docHead.client ?? '',
      docUuid: currentSection.docHead.uuid ?? ''
    };
    currentSection.records.push(rec);
    allRecords.push(rec);

    const recordId = outer.id ?? outer.type;
    const prev = currentSection.winnerById.get(recordId);
    if (!prev || compareConsistencyRecords(rec, prev) >= 0) {
      currentSection.winnerById.set(recordId, rec);
    }
  }

  if (mutableSections.length === 0) {
    throw new Error(`Missing DOCHEAD in ${filePath}`);
  }

  const sections: ParsedLogSection[] = mutableSections.map((sec) => {
    const activeById = new Map<string, Eprj3LogRecord>();
    for (const [id, rec] of sec.winnerById.entries()) {
      if (!rec.isDeleted && rec.inner !== null) {
        activeById.set(id, rec);
      }
    }
    return {
      docHead: sec.docHead,
      records: sec.records,
      activeById,
      maxTicket: sec.maxTicket
    };
  });

  // Extract all embedded DEVICE sections (docType === 'DEVICE')
  const devicesByUuid = new Map<string, EmbeddedDeviceMeta>();
  for (const sec of sections) {
    if (sec.docHead.docType !== 'DEVICE') continue;
    const metaRec = sec.activeById.get('META');
    if (!metaRec?.inner) continue;
    const rawAttrs = metaRec.inner.attributes;
    const attributes: Record<string, string> = {};
    if (rawAttrs && typeof rawAttrs === 'object' && !Array.isArray(rawAttrs)) {
      for (const [k, v] of Object.entries(rawAttrs as Record<string, unknown>)) {
        if (v !== null && v !== undefined) {
          attributes[k] = String(v);
        }
      }
    }
    devicesByUuid.set(sec.docHead.uuid, {
      uuid: sec.docHead.uuid,
      title: String(metaRec.inner.title ?? ''),
      attributes
    });
  }

  // Primary section: PCB or SCH_PAGE (prefer last matching section if multiple)
  const mainSection =
    [...sections]
      .reverse()
      .find((s) => s.docHead.docType === 'PCB' || s.docHead.docType === 'SCH_PAGE') ??
    sections[sections.length - 1];

  return {
    filePath,
    relativePath,
    docHead: mainSection.docHead,
    records: allRecords,
    activeById: mainSection.activeById,
    maxTicket: mainSection.maxTicket,
    sections,
    devicesByUuid
  };
}

export function validateLogDocumentSource(
  content: string,
  filePath: string
): FormatProblem[] {
  const problems: FormatProblem[] = [];
  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const rawLines = normalized.split('\n').filter((line) => line.trim().length > 0);

  if (rawLines.length === 0) {
    problems.push({
      file: filePath,
      line: 1,
      severity: 'ERROR',
      message: 'Empty EasyEDA source file',
      hint: 'File must start with DOCHEAD record'
    });
    return problems;
  }

  interface SecState {
    docType: string;
    startLine: number;
    hasCanvas: boolean;
    atomIds: Map<string, string>;
    activeRecords: Array<{
      line: number;
      type: string;
      id: string;
      inner: Record<string, unknown>;
    }>;
  }

  const sections: SecState[] = [];
  let cur: SecState | null = null;

  for (let i = 0; i < rawLines.length; i++) {
    const lineNumber = i + 1;
    const isLast = i === rawLines.length - 1;
    if (!isLast && !rawLines[i].endsWith('|')) {
      problems.push({
        file: filePath,
        line: lineNumber,
        severity: 'ERROR',
        message: 'Non-final record line must terminate with "|" delimiter',
        hint: 'Append "|" before LF on every line except the last line'
      });
    }
    const line = stripRecordTerminator(rawLines[i], isLast);

    const sepIdx = line.indexOf('||');
    if (sepIdx === -1) {
      problems.push({
        file: filePath,
        line: lineNumber,
        severity: 'ERROR',
        message: 'Missing "||" outer/inner separator'
      });
      continue;
    }

    let outer: { type?: string; id?: string; ticket?: number };
    try {
      outer = JSON.parse(line.slice(0, sepIdx));
    } catch (err) {
      problems.push({
        file: filePath,
        line: lineNumber,
        severity: 'ERROR',
        message: `Invalid outer JSON: ${(err as Error).message}`
      });
      continue;
    }

    if (!outer.type || typeof outer.ticket !== 'number') {
      problems.push({
        file: filePath,
        line: lineNumber,
        severity: 'ERROR',
        field: 'outer',
        message: 'Outer envelope requires string "type" and numeric "ticket"'
      });
      continue;
    }

    const innerStr = line.slice(sepIdx + 2);
    if (innerStr.trim().length === 0) {
      if (outer.type === 'META' || outer.type === 'DELETE_DOC') {
        problems.push({
          file: filePath,
          line: lineNumber,
          severity: 'ERROR',
          field: outer.type,
          message: `${outer.type} cannot use empty string deletion payload`
        });
      }
      if (cur && outer.id) {
        cur.atomIds.delete(outer.id);
      }
      continue;
    }

    let inner: Record<string, unknown>;
    try {
      inner = JSON.parse(innerStr);
    } catch (err) {
      problems.push({
        file: filePath,
        line: lineNumber,
        severity: 'ERROR',
        message: `Invalid inner JSON: ${(err as Error).message}`
      });
      continue;
    }

    if (outer.type === 'DOCHEAD') {
      const docType = String(inner.docType ?? '');
      if (!docType) {
        problems.push({
          file: filePath,
          line: lineNumber,
          severity: 'ERROR',
          field: 'docType',
          message: 'DOCHEAD missing docType'
        });
      }
      if (inner.client && !HEX16_OR_32_RE.test(String(inner.client))) {
        problems.push({
          file: filePath,
          line: lineNumber,
          severity: 'WARN',
          field: 'client',
          message: 'DOCHEAD client is not 16/32 lowercase hex chars'
        });
      }
      if (!inner.uuid || !HEX16_OR_32_RE.test(String(inner.uuid))) {
        problems.push({
          file: filePath,
          line: lineNumber,
          severity: 'ERROR',
          field: 'uuid',
          message: 'DOCHEAD uuid must be 16 or 32 lowercase hex chars'
        });
      }
      cur = {
        docType,
        startLine: lineNumber,
        hasCanvas: false,
        atomIds: new Map(),
        activeRecords: []
      };
      sections.push(cur);
      continue;
    }

    if (!cur) {
      if (outer.type === 'EDIT_HEAD') continue;
      problems.push({
        file: filePath,
        line: lineNumber,
        severity: 'ERROR',
        field: 'type',
        message: 'Record appeared before first DOCHEAD'
      });
      continue;
    }

    if (outer.type === 'CANVAS') {
      cur.hasCanvas = true;
      if (!CANVAS_DOC_TYPES.has(cur.docType)) {
        problems.push({
          file: filePath,
          line: lineNumber,
          severity: 'ERROR',
          field: 'CANVAS',
          message: `DocType ${cur.docType} must not contain CANVAS`
        });
      }
      continue;
    }

    if (outer.id) {
      cur.atomIds.set(outer.id, outer.type);
      cur.activeRecords.push({ line: lineNumber, type: outer.type, id: outer.id, inner });
    }
  }

  for (const sec of sections) {
    if (CANVAS_DOC_TYPES.has(sec.docType) && !sec.hasCanvas) {
      problems.push({
        file: filePath,
        line: sec.startLine,
        severity: 'WARN',
        field: 'CANVAS',
        message: `DocType ${sec.docType} missing explicit CANVAS record`
      });
    }

    // Per-section cross-atom checks (only check PCB LINE geometry and non-empty ATTR keys)
    for (const rec of sec.activeRecords) {
      if (rec.type === 'ATTR' && sec.docType === 'PCB') {
        const parentId = String(rec.inner.parentId ?? '');
        if (parentId && parentId !== '$$root' && !sec.atomIds.has(parentId)) {
          // Only flag if parent was never active in this section
          problems.push({
            file: filePath,
            line: rec.line,
            severity: 'WARN',
            field: 'parentId',
            message: `ATTR ${rec.id} references parentId "${parentId}" not currently active`
          });
        }
      }
      if (sec.docType === 'PCB' && rec.type === 'LINE') {
        const sx = Number(rec.inner.startX);
        const sy = Number(rec.inner.startY);
        const ex = Number(rec.inner.endX);
        const ey = Number(rec.inner.endY);
        const w = Number(rec.inner.width);
        if (Number.isNaN(sx) || Number.isNaN(sy) || Number.isNaN(ex) || Number.isNaN(ey) || w <= 0) {
          problems.push({
            file: filePath,
            line: rec.line,
            severity: 'ERROR',
            field: 'LINE',
            message: `PCB LINE ${rec.id} has invalid coordinates or width <= 0`
          });
        }
      }
    }
  }

  return problems;
}

export function validateProjectBuiltIn(projectPathOrFile: string): FormatValidationResult {
  const { projectDir, manifest, manifestPath } = loadManifest(projectPathOrFile);
  const discovered = discoverProjectDocumentPaths(projectDir, manifest);
  const filesChecked: string[] = [];
  const problems: FormatProblem[] = [];

  const docPaths: string[] = [...discovered.schematics, ...discovered.pcbs];

  for (const rel of docPaths) {
    const abs = path.resolve(projectDir, rel);
    filesChecked.push(normalizePosixPath(rel));
    if (!fs.existsSync(abs)) {
      problems.push({
        file: normalizePosixPath(rel),
        line: 0,
        severity: 'ERROR',
        message: `Referenced document file not found: ${rel}`
      });
      continue;
    }
    const text = fs.readFileSync(abs, 'utf8');
    problems.push(...validateLogDocumentSource(text, normalizePosixPath(rel)));
  }

  if (filesChecked.length === 0) {
    problems.push({
      file: manifestPath ? normalizePosixPath(path.relative(projectDir, manifestPath)) : '.',
      line: 1,
      severity: 'ERROR',
      message: 'Project contains no discoverable .esch2 or .epcb2 documents'
    });
  }

  const errorCount = problems.filter((p) => p.severity === 'ERROR').length;
  const warnCount = problems.filter((p) => p.severity === 'WARN').length;

  return {
    ok: errorCount === 0,
    validator: 'builtin',
    filesChecked,
    errorCount,
    warnCount,
    problems
  };
}

function evaluateAttributeFormula(
  raw: string,
  lookup: (key: string) => string
): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^=\{\s*([^}]+?)\s*\}$/);
  if (!match) return trimmed;
  const resolved = lookup(match[1].trim());
  return resolved && !resolved.startsWith('={') ? resolved : trimmed;
}

function extractFootprintNameJson(raw: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed) as { name?: string };
      return obj.name ?? '';
    } catch {
      return '';
    }
  }
  return trimmed;
}

function resolveComponentsFromDoc(
  doc: ParsedLogDocument,
  domain: 'PCB' | 'SCH_PAGE'
): ResolvedComponent[] {
  const components = new Map<string, Eprj3LogRecord>();
  const attrsByParent = new Map<string, Map<string, ComponentAttrEntry>>();

  for (const rec of doc.activeById.values()) {
    if (!rec.inner) continue;
    const id = rec.outer.id ?? '';
    if (rec.outer.type === 'COMPONENT') {
      components.set(id, rec);
    } else if (rec.outer.type === 'ATTR') {
      const parentId = String(rec.inner.parentId ?? '');
      const key = String(rec.inner.key ?? '');
      if (!parentId || !key) continue;
      let attrMap = attrsByParent.get(parentId);
      if (!attrMap) {
        attrMap = new Map();
        attrsByParent.set(parentId, attrMap);
      }
      attrMap.set(key, {
        recordId: id,
        key,
        value: rec.inner.value === null || rec.inner.value === undefined ? '' : String(rec.inner.value),
        layerId: typeof rec.inner.layerId === 'number' ? rec.inner.layerId : undefined,
        x: typeof rec.inner.x === 'number' ? rec.inner.x : null,
        y: typeof rec.inner.y === 'number' ? rec.inner.y : null,
        fontSize: typeof rec.inner.fontSize === 'number' ? rec.inner.fontSize : null,
        valueVisible: Boolean(rec.inner.valueVisible),
        raw: rec.inner
      });
    }
  }

  const results: ResolvedComponent[] = [];
  for (const [componentId, rec] of components.entries()) {
    const inner = rec.inner!;
    const attrs = attrsByParent.get(componentId) ?? new Map<string, ComponentAttrEntry>();

    // Link embedded DEVICE metadata (official JLCEDA Pro stores Supplier Part / Manufacturer Part /
    // Supplier Footprint / JLCPCB Part Class / Value inside DEVICE section META.attributes)
    const deviceUuid = attrs.get('Device')?.value ?? '';
    const deviceMeta = deviceUuid ? doc.devicesByUuid.get(deviceUuid) : undefined;
    const deviceAttrs = deviceMeta?.attributes ?? {};

    const getMerged = (k: string): string => {
      const inst = attrs.get(k)?.value;
      if (inst !== undefined && inst.trim().length > 0) return inst.trim();
      const devVal = deviceAttrs[k];
      if (devVal !== undefined && devVal.trim().length > 0) return devVal.trim();
      return '';
    };

    const rawDesignator = attrs.get('Designator')?.value?.trim() ?? '';
    const hasGlobalNet = attrs.has('Global Net Name') || 'Global Net Name' in deviceAttrs;
    const hasTitleBlock =
      attrs.has('Title Block') ||
      'Title Block' in deviceAttrs ||
      (deviceMeta?.title ?? '').startsWith('Drawing-Symbol');

    const addIntoBomRaw = getMerged('Add into BOM').toLowerCase();
    const explicitExclude = addIntoBomRaw === 'no' || addIntoBomRaw === 'false';
    const isNonBomSchematicSymbol =
      domain === 'SCH_PAGE' && (!rawDesignator || hasGlobalNet || hasTitleBlock);
    const addIntoBom = !explicitExclude && !isNonBomSchematicSymbol && rawDesignator.length > 0;

    // Skip schematic-only non-BOM symbols (title block, GND/3V3 net flags)
    if (isNonBomSchematicSymbol) continue;

    const designator = rawDesignator || componentId;

    const pickLcsc = (): { lcsc: string; fromInstance: boolean } => {
      for (const k of ['Supplier Part', 'LCSC Part', 'LCSC', 'LCSC Part Name']) {
        const instVal = attrs.get(k)?.value?.trim() ?? '';
        if (instVal && (k !== 'LCSC Part Name' || LCSC_CODE_RE.test(instVal))) {
          return { lcsc: instVal, fromInstance: true };
        }
      }
      for (const k of ['Supplier Part', 'LCSC Part', 'LCSC', 'LCSC Part Name']) {
        const devVal = deviceAttrs[k]?.trim() ?? '';
        if (devVal && (k !== 'LCSC Part Name' || LCSC_CODE_RE.test(devVal))) {
          return { lcsc: devVal, fromInstance: false };
        }
      }
      return { lcsc: '', fromInstance: false };
    };

    const { lcsc: lcscPart, fromInstance: hasInstanceLcscOverride } = pickLcsc();
    const manufacturerPart =
      getMerged('Manufacturer Part') || getMerged('MFR Part') || deviceMeta?.title || '';

    const rawValue =
      getMerged('Value') ||
      getMerged('Resistance') ||
      getMerged('Capacitance') ||
      getMerged('Inductance') ||
      getMerged('Frequency') ||
      getMerged('Comment') ||
      getMerged('Name') ||
      manufacturerPart;
    const value = evaluateAttributeFormula(rawValue, getMerged) || manufacturerPart;

    const rawName = getMerged('Name') || manufacturerPart || value;
    const name = evaluateAttributeFormula(rawName, getMerged) || manufacturerPart || value;

    const packageName =
      getMerged('Supplier Footprint') ||
      getMerged('Origin Footprint') ||
      getMerged('Package') ||
      extractFootprintNameJson(getMerged('FootprintName')) ||
      getMerged('Footprint') ||
      '';

    const jlcpcbPartClass = getMerged('JLCPCB Part Class') || undefined;

    results.push({
      domain,
      filePath: doc.filePath,
      componentId,
      designator,
      uniqueId: getMerged('Unique ID') || designator,
      value,
      name,
      lcscPart,
      manufacturerPart: manufacturerPart || name,
      packageName,
      jlcpcbPartClass,
      hasInstanceLcscOverride,
      addIntoBom,
      x: Number(inner.x ?? 0),
      y: Number(inner.y ?? 0),
      layerId: Number(inner.layerId ?? 1),
      attrs,
      rawComponent: inner
    });
  }

  results.sort((a, b) => a.designator.localeCompare(b.designator, 'en', { numeric: true }));
  return results;
}

function computeDesignFilesBytes(dir: string): number {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_SCAN_DIRS.has(entry.name)) continue;
      total += computeDesignFilesBytes(path.join(dir, entry.name));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (EDA_DESIGN_EXTS.has(ext)) {
        total += fs.statSync(path.join(dir, entry.name)).size;
      }
    }
  }
  return total;
}

function parseSingleSubPath(
  sub: unknown,
  yAxisDirection: 'up' | 'down'
): PcbPoint2D[] {
  if (!Array.isArray(sub) || sub.length === 0) return [];

  // Array of { x, y } point objects
  if (typeof sub[0] === 'object' && sub[0] !== null && !Array.isArray(sub[0])) {
    const pts: PcbPoint2D[] = [];
    for (const item of sub) {
      const obj = item as Record<string, unknown>;
      if (typeof obj.x === 'number' && typeof obj.y === 'number') {
        pts.push({ x: obj.x, y: obj.y });
      }
    }
    return pts;
  }

  // Array of [x, y] coordinate pairs
  if (Array.isArray(sub[0]) && typeof sub[0][0] === 'number' && typeof sub[0][1] === 'number') {
    const pts: PcbPoint2D[] = [];
    for (const pair of sub) {
      if (Array.isArray(pair) && typeof pair[0] === 'number' && typeof pair[1] === 'number') {
        pts.push({ x: pair[0], y: pair[1] });
      }
    }
    return pts;
  }

  // EasyEDA Pro rectangle command: ["R", x, y, width, height, rotationDeg?, cornerRadius?]
  if (sub[0] === 'R' && sub.length >= 5) {
    const x = Number(sub[1]);
    const y = Number(sub[2]);
    const w = Number(sub[3]);
    const h = Number(sub[4]);
    const rotDeg = Number(sub[5] ?? 0) || 0;
    if ([x, y, w, h].some((v) => Number.isNaN(v))) return [];
    const dy = yAxisDirection === 'down' ? h : -h;
    const rawCorners: PcbPoint2D[] = [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + dy },
      { x, y: y + dy }
    ];
    if (Math.abs(rotDeg) < 1e-6) return rawCorners;
    const rad = (rotDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return rawCorners.map((pt) => {
      const rx = pt.x - x;
      const ry = pt.y - y;
      return {
        x: x + rx * cos - ry * sin,
        y: y + rx * sin + ry * cos
      };
    });
  }

  // EasyEDA Pro circle command: ["CIRCLE", cx, cy, r]
  if (sub[0] === 'CIRCLE' && sub.length >= 4) {
    const cx = Number(sub[1]);
    const cy = Number(sub[2]);
    const r = Number(sub[3]);
    if ([cx, cy, r].some((v) => Number.isNaN(v)) || r <= 0) return [];
    const segments = 24;
    const pts: PcbPoint2D[] = [];
    for (let i = 0; i < segments; i++) {
      const a = (2 * Math.PI * i) / segments;
      pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
    }
    return pts;
  }

  // General EasyEDA Pro path command list: [x0, y0, "L", x1, y1, "ARC", angle, x2, y2, ...]
  const pts: PcbPoint2D[] = [];
  let i = 0;
  while (i < sub.length) {
    const tok = sub[i];
    if (typeof tok === 'string') {
      const upper = tok.toUpperCase();
      if (upper === 'ARC') {
        // ["ARC", sweepAngle, endX, endY]
        i += 2;
        if (i + 1 < sub.length && typeof sub[i] === 'number' && typeof sub[i + 1] === 'number') {
          pts.push({ x: sub[i] as number, y: sub[i + 1] as number });
          i += 2;
        }
        continue;
      }
      if (upper === 'R' && i + 4 < sub.length) {
        return parseSingleSubPath(sub.slice(i), yAxisDirection);
      }
      if (upper === 'CIRCLE' && i + 3 < sub.length) {
        return parseSingleSubPath(sub.slice(i), yAxisDirection);
      }
      i += 1;
      continue;
    }
    if (typeof tok === 'number' && i + 1 < sub.length && typeof sub[i + 1] === 'number') {
      pts.push({ x: tok, y: sub[i + 1] as number });
      i += 2;
    } else {
      i += 1;
    }
  }
  return pts;
}

export function extractPolygonsFromEasyEdaPath(
  rawPath: unknown,
  yAxisDirection: 'up' | 'down' = 'up'
): PcbPoint2D[][] {
  if (!Array.isArray(rawPath) || rawPath.length === 0) return [];
  const polygons: PcbPoint2D[][] = [];

  // Nested subpaths (official EasyEDA POUR/FILL format: [["R", ...]] or [[x0, y0, "L", ...]])
  if (Array.isArray(rawPath[0]) && typeof rawPath[0][0] !== 'undefined') {
    // Distinguish array-of-points [[x1,y1],[x2,y2],[x3,y3]] vs array-of-subpaths [["R",...]]
    const looksLikeSinglePointList =
      rawPath.length >= 3 &&
      rawPath.every(
        (el) => Array.isArray(el) && el.length === 2 && typeof el[0] === 'number' && typeof el[1] === 'number'
      );
    if (looksLikeSinglePointList) {
      const poly = parseSingleSubPath(rawPath, yAxisDirection);
      if (poly.length >= 3) polygons.push(poly);
      return polygons;
    }
    for (const sub of rawPath) {
      const poly = parseSingleSubPath(sub, yAxisDirection);
      if (poly.length >= 3) polygons.push(poly);
    }
    return polygons;
  }

  const single = parseSingleSubPath(rawPath, yAxisDirection);
  if (single.length >= 3) polygons.push(single);
  return polygons;
}

function computePolygonsBbox(polygons: PcbPoint2D[][]): BoardBoundsMil | undefined {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let found = false;
  for (const poly of polygons) {
    for (const pt of poly) {
      found = true;
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
  }
  return found ? { minX, minY, maxX, maxY } : undefined;
}

function extractPcbDeclaredRules(doc: ParsedLogDocument): PcbDeclaredDesignRules | undefined {
  let bestSafePriority = -1;
  let minClearanceMil: number | undefined;
  let clearanceSource: string | undefined;

  let bestTrackPriority = -1;
  let minTrackWidthMil: number | undefined;

  for (const rec of doc.activeById.values()) {
    if (rec.outer.type !== 'RULE' || !rec.inner) continue;
    const ruleState = String(rec.inner.ruleState ?? '').toUpperCase();
    const priority = ruleState === 'DEFAULT' ? 2 : ruleState === 'ACTIVE' ? 1 : 0;
    const ctx = rec.inner.ruleContext as Record<string, unknown> | undefined;
    if (!ctx || typeof ctx !== 'object') continue;

    // SAFE clearance rule: safeSpacing[*].content[0][0] is Track-to-Track minimum clearance (in mil)
    if (Array.isArray(ctx.safeSpacing) && priority >= bestSafePriority) {
      let candidateMin = Infinity;
      for (const entry of ctx.safeSpacing) {
        if (!entry || typeof entry !== 'object') continue;
        const e = entry as Record<string, unknown>;
        if (e.isOpen === false) continue;
        const content = e.content;
        if (Array.isArray(content) && Array.isArray(content[0]) && typeof content[0][0] === 'number') {
          const val = content[0][0];
          if (Number.isFinite(val) && val > 0 && val < candidateMin) {
            candidateMin = val;
          }
        }
      }
      if (Number.isFinite(candidateMin) && candidateMin < Infinity) {
        bestSafePriority = priority;
        minClearanceMil = Math.round(candidateMin * 10000) / 10000;
        clearanceSource = rec.outer.id ?? 'RULE:SAFE';
      }
    }

    // TRACK width rule: track.content[*].stroMin (in mil)
    const trackObj = ctx.track as Record<string, unknown> | undefined;
    if (trackObj && Array.isArray(trackObj.content) && priority >= bestTrackPriority) {
      let candidateTrack = Infinity;
      for (const entry of trackObj.content) {
        if (!entry || typeof entry !== 'object') continue;
        const stroMin = (entry as Record<string, unknown>).stroMin;
        if (typeof stroMin === 'number' && Number.isFinite(stroMin) && stroMin > 0 && stroMin < candidateTrack) {
          candidateTrack = stroMin;
        }
      }
      if (Number.isFinite(candidateTrack) && candidateTrack < Infinity) {
        bestTrackPriority = priority;
        minTrackWidthMil = Math.round(candidateTrack * 10000) / 10000;
      }
    }
  }

  if (minClearanceMil === undefined && minTrackWidthMil === undefined) {
    return undefined;
  }
  return {
    minClearanceMil,
    minTrackWidthMil,
    source: clearanceSource
  };
}

export function loadEprj3Project(projectPathOrFile: string): ParsedEprj3Project {
  const { projectDir, manifestPath, manifest } = loadManifest(projectPathOrFile);
  const resolvedDocumentPaths = discoverProjectDocumentPaths(projectDir, manifest);

  const schDocuments: ParsedLogDocument[] = [];
  for (const rel of resolvedDocumentPaths.schematics) {
    const absPath = path.resolve(projectDir, rel);
    const content = fs.readFileSync(absPath, 'utf8');
    schDocuments.push(parseLogDocumentText(content, absPath, normalizePosixPath(rel)));
  }

  const pcbDocuments: ParsedLogDocument[] = [];
  for (const rel of resolvedDocumentPaths.pcbs) {
    const absPath = path.resolve(projectDir, rel);
    const content = fs.readFileSync(absPath, 'utf8');
    pcbDocuments.push(parseLogDocumentText(content, absPath, normalizePosixPath(rel)));
  }

  const pcbLines: PcbLine[] = [];
  const pcbPads: PcbPad[] = [];
  const pcbStrings: PcbString[] = [];
  const pcbPours: PcbPourRegion[] = [];
  const pcbVias: PcbVia[] = [];
  let pcbDeclaredRules: PcbDeclaredDesignRules | undefined;
  const pcbComponents: ResolvedComponent[] = [];
  const schComponents: ResolvedComponent[] = [];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let hasOutline = false;

  for (const doc of schDocuments) {
    schComponents.push(...resolveComponentsFromDoc(doc, 'SCH_PAGE'));
  }

  for (const doc of pcbDocuments) {
    pcbComponents.push(...resolveComponentsFromDoc(doc, 'PCB'));
    const canvasRec = doc.activeById.get('CANVAS');
    const yAxisDirection: 'up' | 'down' =
      canvasRec?.inner?.yAxisDirection === 'down' ? 'down' : 'up';

    if (!pcbDeclaredRules) {
      pcbDeclaredRules = extractPcbDeclaredRules(doc);
    }

    for (const rec of doc.activeById.values()) {
      if (!rec.inner) continue;
      const id = rec.outer.id ?? '';
      if (rec.outer.type === 'LINE') {
        const line: PcbLine = {
          id,
          netName: String(rec.inner.netName ?? ''),
          layerId: Number(rec.inner.layerId ?? 1),
          startX: Number(rec.inner.startX ?? 0),
          startY: Number(rec.inner.startY ?? 0),
          endX: Number(rec.inner.endX ?? 0),
          endY: Number(rec.inner.endY ?? 0),
          width: Number(rec.inner.width ?? 10),
          locked: Boolean(rec.inner.locked),
          zIndex: typeof rec.inner.zIndex === 'number' ? rec.inner.zIndex : -1,
          groupId: (rec.inner.groupId as string | number) ?? '0',
          partitionId: (rec.inner.partitionId as string | null | undefined) ?? ''
        };
        pcbLines.push(line);

        if (line.layerId === 11) {
          hasOutline = true;
          minX = Math.min(minX, line.startX, line.endX);
          minY = Math.min(minY, line.startY, line.endY);
          maxX = Math.max(maxX, line.startX, line.endX);
          maxY = Math.max(maxY, line.startY, line.endY);
        }
      } else if (rec.outer.type === 'PAD') {
        const defaultPad = (rec.inner.defaultPad as Record<string, unknown> | undefined) ?? {};
        const attrsMap = (rec.inner.attrsMap as Record<string, unknown> | undefined) ?? {};
        pcbPads.push({
          id,
          netName: String(rec.inner.netName ?? ''),
          layerId: Number(rec.inner.layerId ?? 1),
          num: String(rec.inner.num ?? '1'),
          centerX: Number(rec.inner.centerX ?? 0),
          centerY: Number(rec.inner.centerY ?? 0),
          padAngle: Number(rec.inner.padAngle ?? 0),
          width: Number(defaultPad.width ?? 40),
          height: Number(defaultPad.height ?? 40),
          padShape: String(defaultPad.padType ?? 'RECT'),
          componentRef: typeof attrsMap.componentRef === 'string' ? attrsMap.componentRef : undefined,
          raw: rec.inner
        });
      } else if (rec.outer.type === 'STRING') {
        pcbStrings.push({
          id,
          layerId: Number(rec.inner.layerId ?? 3),
          x: Number(rec.inner.x ?? 0),
          y: Number(rec.inner.y ?? 0),
          text: String(rec.inner.text ?? ''),
          fontSize: Number(rec.inner.fontSize ?? 45),
          strokeWidth: Number(rec.inner.strokeWidth ?? 6),
          origin: String(rec.inner.origin ?? 'LEFT_BOTTOM'),
          angle: Number(rec.inner.angle ?? 0),
          raw: rec.inner
        });
      } else if (rec.outer.type === 'POUR' || rec.outer.type === 'FILL') {
        const netName = String(rec.inner.netName ?? '').trim();
        const layerId = Number(rec.inner.layerId ?? 1);
        const polygons = extractPolygonsFromEasyEdaPath(rec.inner.path, yAxisDirection);
        if (netName && polygons.length > 0 && (layerId === 1 || layerId === 2 || layerId === 12)) {
          pcbPours.push({
            id,
            type: rec.outer.type,
            netName,
            layerId,
            name: typeof rec.inner.name === 'string' ? rec.inner.name : undefined,
            polygons,
            bbox: computePolygonsBbox(polygons)
          });
        }
      } else if (rec.outer.type === 'VIA') {
        const netName = String(rec.inner.netName ?? '').trim();
        if (netName) {
          pcbVias.push({
            id,
            netName,
            centerX: Number(rec.inner.centerX ?? 0),
            centerY: Number(rec.inner.centerY ?? 0),
            holeDiameter: Number(rec.inner.holeDiameter ?? 12),
            viaDiameter: Number(rec.inner.viaDiameter ?? 24)
          });
        }
      }
    }
  }

  const boardOutline: BoardBoundsMil | undefined = hasOutline
    ? { minX, minY, maxX, maxY }
    : undefined;

  const projectName =
    manifest.meta?.projectName ||
    manifest.name ||
    (manifestPath ? path.basename(manifestPath, '.eprj3') : path.basename(projectDir));

  return {
    projectName,
    projectDir,
    manifestPath,
    manifest,
    resolvedDocumentPaths,
    schDocuments,
    pcbDocuments,
    pcbLines,
    pcbPads,
    pcbStrings,
    pcbPours,
    pcbVias,
    pcbDeclaredRules,
    pcbComponents,
    schComponents,
    boardOutline,
    rawProjectBytes: computeDesignFilesBytes(projectDir)
  };
}
