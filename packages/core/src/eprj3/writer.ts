import crypto from 'node:crypto';
import fs from 'node:fs';
import type {
  DocHeadPayload,
  LogRecordOuter,
  ParsedLogDocument,
  PatchOperation
} from '../types.js';
import { loadEprj3Project, stripRecordTerminator } from './parser.js';

export interface SerializedRecordEntry {
  outer: LogRecordOuter;
  inner: Record<string, unknown> | null;
}

export function deterministicHex16(seed: string): string {
  return crypto.createHash('sha256').update(seed).digest('hex').slice(0, 16);
}

export function formatRecordLine(outer: LogRecordOuter, inner: Record<string, unknown> | null): string {
  const outerJson = JSON.stringify(outer);
  if (inner === null) {
    return `${outerJson}||`;
  }
  return `${outerJson}||${JSON.stringify(inner)}`;
}

/**
 * Serialize a complete EasyEDA Pro log document:
 * - LF line endings
 * - Trailing "|" on every line EXCEPT the final line
 */
export function serializeLogDocument(entries: SerializedRecordEntry[]): string {
  const lines = entries.map((e) => formatRecordLine(e.outer, e.inner));
  return lines
    .map((line, idx) => (idx < lines.length - 1 ? `${line}|` : line))
    .join('\n') + '\n';
}

export function appendRecordsToLogFile(
  filePath: string,
  newEntries: SerializedRecordEntry[]
): void {
  if (newEntries.length === 0) return;
  const existingRaw = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
  const existingLines = existingRaw
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .map((l, idx, arr) => stripRecordTerminator(l, idx === arr.length - 1));

  const appendedLines = newEntries.map((e) => formatRecordLine(e.outer, e.inner));
  const allLines = [...existingLines, ...appendedLines];
  const output =
    allLines
      .map((line, idx) => (idx < allLines.length - 1 ? `${line}|` : line))
      .join('\n') + '\n';

  fs.writeFileSync(filePath, output, 'utf8');
}

// --- Schema-compliant record builders (verified against easyeda-format & lceda-pro format validate) ---

export function createDocHeadRecord(payload: DocHeadPayload, ticket = 1): SerializedRecordEntry {
  return {
    outer: { type: 'DOCHEAD', ticket },
    inner: {
      docType: payload.docType,
      client: payload.client,
      uuid: payload.uuid,
      updateTime: payload.updateTime ?? 1767000000000,
      version: payload.version ?? String(payload.updateTime ?? 1767000000000)
    }
  };
}

export function createPcbCanvasRecord(ticket = 1): SerializedRecordEntry {
  return {
    outer: { type: 'CANVAS', ticket, id: 'CANVAS' },
    inner: {
      originX: 0,
      originY: 0,
      unit: 'mil',
      gridXSize: 10,
      gridYSize: 10,
      snapXSize: 1,
      snapYSize: 1,
      altSnapXSize: 0.1,
      altSnapYSize: 0.1,
      gridType: 'NONE',
      multiGridType: 'NONE',
      multiGridRatio: 10,
      highlightValue: 0.5,
      layerBrightness: 'NORMAL'
    }
  };
}

export function createSchCanvasRecord(ticket = 1): SerializedRecordEntry {
  return {
    outer: { type: 'CANVAS', ticket, id: 'CANVAS' },
    inner: {
      originX: 0,
      originY: 0
    }
  };
}

export function createPcbMetaRecord(
  title: string,
  boardUuid: string,
  ticket = 2
): SerializedRecordEntry {
  return {
    outer: { type: 'META', ticket, id: 'META' },
    inner: {
      board: boardUuid,
      parent: '',
      title,
      source: '',
      zIndex: null,
      folder: ''
    }
  };
}

export function createSchMetaRecord(
  title: string,
  schematicUuid: string,
  ticket = 2
): SerializedRecordEntry {
  return {
    outer: { type: 'META', ticket, id: 'META' },
    inner: {
      schematic: schematicUuid,
      title,
      source: '',
      zIndex: 0
    }
  };
}

export function createPcbLineRecord(params: {
  id: string;
  ticket: number;
  netName: string;
  layerId: number;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  width: number;
  locked?: boolean;
  zIndex?: number;
}): SerializedRecordEntry {
  return {
    outer: { type: 'LINE', ticket: params.ticket, id: params.id },
    inner: {
      partitionId: '',
      groupId: '0',
      netName: params.netName,
      layerId: params.layerId,
      startX: params.startX,
      startY: params.startY,
      endX: params.endX,
      endY: params.endY,
      width: params.width,
      locked: params.locked ?? false,
      zIndex: params.zIndex ?? -1
    }
  };
}

export function createPcbPadRecord(params: {
  id: string;
  ticket: number;
  netName: string;
  layerId: number;
  num: string;
  centerX: number;
  centerY: number;
  width: number;
  height: number;
  padShape?: 'RECT' | 'ELLIPSE' | 'OVAL';
  componentRef?: string;
}): SerializedRecordEntry {
  return {
    outer: { type: 'PAD', ticket: params.ticket, id: params.id },
    inner: {
      partitionId: '',
      groupId: '0',
      netName: params.netName,
      layerId: params.layerId,
      num: params.num,
      centerX: params.centerX,
      centerY: params.centerY,
      padAngle: 0,
      hole: { holeType: 'ROUND', width: 0, height: 0 },
      defaultPad: {
        padType: params.padShape ?? 'RECT',
        width: params.width,
        height: params.height
      },
      specialPad: [],
      padOffsetX: 0,
      padOffsetY: 0,
      relativeAngle: 0,
      plated: true,
      padType: 'NORMAL',
      topSolderExpansion: null,
      bottomSolderExpansion: null,
      topPasteExpansion: null,
      bottomPasteExpansion: null,
      locked: false,
      zIndex: -1,
      connectMode: null,
      spokeSpace: null,
      spokeWidth: null,
      spokeAngle: null,
      unusedInnerLayers: [],
      padLen: 0,
      attrsMap: params.componentRef ? { componentRef: params.componentRef } : {},
      propagationDelay: 0
    }
  };
}

export function createPcbStringRecord(params: {
  id: string;
  ticket: number;
  layerId: number;
  x: number;
  y: number;
  text: string;
  fontSize?: number;
  strokeWidth?: number;
  origin?: string;
  angle?: number;
}): SerializedRecordEntry {
  return {
    outer: { type: 'STRING', ticket: params.ticket, id: params.id },
    inner: {
      partitionId: '',
      groupId: '0',
      layerId: params.layerId,
      x: params.x,
      y: params.y,
      text: params.text,
      fontFamily: 'default',
      fontSize: params.fontSize ?? 45,
      strokeWidth: params.strokeWidth ?? 6,
      bold: false,
      italic: false,
      origin: params.origin ?? 'LEFT_BOTTOM',
      angle: params.angle ?? 0,
      reverse: false,
      expansion: 0,
      mirror: false,
      locked: false,
      zIndex: -1
    }
  };
}

export interface ComponentSpec {
  designator: string;
  uniqueId: string;
  value: string;
  name: string;
  lcscPart: string;
  manufacturerPart: string;
  packageName: string;
  x: number;
  y: number;
  schX: number;
  schY: number;
  layerId?: number;
  silkX?: number;
  silkY?: number;
  addIntoBom?: boolean;
}

export function createPcbComponentRecords(
  spec: ComponentSpec,
  seedPrefix: string,
  nextTicket: () => number
): SerializedRecordEntry[] {
  const compId = deterministicHex16(`${seedPrefix}:pcb:comp:${spec.designator}`);
  const deviceUuid = deterministicHex16(`${seedPrefix}:dev:${spec.lcscPart}`);
  const footprintUuid = deterministicHex16(`${seedPrefix}:fp:${spec.packageName}`);
  const entries: SerializedRecordEntry[] = [];

  entries.push({
    outer: { type: 'COMPONENT', ticket: nextTicket(), id: compId },
    inner: {
      partitionId: '',
      groupId: '0',
      layerId: spec.layerId ?? 1,
      locked: false,
      zIndex: -1,
      x: spec.x,
      y: spec.y,
      angle: 0,
      attrs: {
        DeviceName: JSON.stringify({ uuid: deviceUuid, name: spec.name, source: '' }),
        Devices: JSON.stringify([{ uuid: deviceUuid, name: spec.name, source: '' }]),
        Footprints: JSON.stringify([{ uuid: footprintUuid, name: spec.packageName, source: '' }])
      },
      footprintPrimitives: true
    }
  });

  const attrPairs: Array<{
    key: string;
    value: string;
    visible: boolean;
    x: number | null;
    y: number | null;
    layerId: number;
  }> = [
    {
      key: 'Designator',
      value: spec.designator,
      visible: true,
      x: spec.silkX ?? spec.x,
      y: spec.silkY ?? spec.y + 55,
      layerId: 3
    },
    { key: 'Value', value: spec.value, visible: false, x: null, y: null, layerId: 3 },
    { key: 'Name', value: spec.name, visible: false, x: null, y: null, layerId: 3 },
    { key: 'Supplier Part', value: spec.lcscPart, visible: false, x: null, y: null, layerId: 3 },
    {
      key: 'Manufacturer Part',
      value: spec.manufacturerPart,
      visible: false,
      x: null,
      y: null,
      layerId: 3
    },
    {
      key: 'Origin Footprint',
      value: spec.packageName,
      visible: false,
      x: null,
      y: null,
      layerId: 3
    },
    { key: 'Footprint', value: footprintUuid, visible: false, x: null, y: null, layerId: 3 },
    { key: 'Device', value: deviceUuid, visible: false, x: null, y: null, layerId: 3 },
    { key: 'Unique ID', value: spec.uniqueId, visible: false, x: null, y: null, layerId: 3 },
    {
      key: 'Add into BOM',
      value: spec.addIntoBom === false ? 'no' : 'yes',
      visible: false,
      x: null,
      y: null,
      layerId: 3
    }
  ];

  for (const attr of attrPairs) {
    const localSuffix = deterministicHex16(`${compId}:${attr.key}`).slice(0, 6);
    entries.push({
      outer: { type: 'ATTR', ticket: nextTicket(), id: `${compId}${localSuffix}` },
      inner: {
        partitionId: '',
        groupId: '0',
        parentId: compId,
        layerId: attr.layerId,
        x: attr.x,
        y: attr.y,
        key: attr.key,
        value: attr.value,
        keyVisible: false,
        valueVisible: attr.visible,
        fontFamily: 'default',
        fontSize: 45,
        strokeWidth: 6,
        bold: false,
        italic: false,
        origin: 'LEFT_BOTTOM',
        angle: 0,
        reverse: false,
        expansion: 0,
        mirror: false,
        locked: false,
        zIndex: null
      }
    });
  }

  return entries;
}

export function createSchComponentRecords(
  spec: ComponentSpec,
  seedPrefix: string,
  nextTicket: () => number
): SerializedRecordEntry[] {
  const compId = deterministicHex16(`${seedPrefix}:sch:comp:${spec.designator}`);
  const deviceUuid = deterministicHex16(`${seedPrefix}:dev:${spec.lcscPart}`);
  const footprintUuid = deterministicHex16(`${seedPrefix}:fp:${spec.packageName}`);
  const symbolUuid = deterministicHex16(`${seedPrefix}:sym:${spec.designator[0] ?? 'X'}`);
  const entries: SerializedRecordEntry[] = [];

  entries.push({
    outer: { type: 'COMPONENT', ticket: nextTicket(), id: compId },
    inner: {
      zIndex: 1,
      partId: '-1',
      x: spec.schX,
      y: spec.schY,
      rotation: 0,
      isMirror: false,
      locked: false,
      attrs: {
        DeviceName: JSON.stringify({ uuid: deviceUuid, name: spec.name, source: '' }),
        Devices: JSON.stringify([{ uuid: deviceUuid, name: spec.name, source: '' }]),
        FootprintName: JSON.stringify({ uuid: footprintUuid, name: spec.packageName, source: '' }),
        Footprints: JSON.stringify([{ uuid: footprintUuid, name: spec.packageName, source: '' }]),
        SymbolName: JSON.stringify({ uuid: symbolUuid, name: spec.designator, source: '' }),
        Symbols: JSON.stringify([{ uuid: symbolUuid, name: spec.designator, source: '' }])
      }
    }
  });

  const attrPairs: Array<{ key: string; value: string; visible: boolean; dy: number }> = [
    { key: 'Symbol', value: symbolUuid, visible: false, dy: 0 },
    { key: 'Device', value: deviceUuid, visible: false, dy: 0 },
    { key: 'Footprint', value: footprintUuid, visible: false, dy: 0 },
    { key: 'Designator', value: spec.designator, visible: true, dy: 25 },
    { key: 'Value', value: spec.value, visible: true, dy: -25 },
    { key: 'Name', value: spec.name, visible: false, dy: 0 },
    { key: 'Supplier Part', value: spec.lcscPart, visible: false, dy: 0 },
    { key: 'Manufacturer Part', value: spec.manufacturerPart, visible: false, dy: 0 },
    { key: 'Origin Footprint', value: spec.packageName, visible: false, dy: 0 },
    { key: 'Unique ID', value: spec.uniqueId, visible: false, dy: 0 },
    { key: 'Add into BOM', value: spec.addIntoBom === false ? 'no' : 'yes', visible: false, dy: 0 }
  ];

  for (const attr of attrPairs) {
    const attrId = deterministicHex16(`${compId}:attr:${attr.key}`);
    entries.push({
      outer: { type: 'ATTR', ticket: nextTicket(), id: attrId },
      inner: {
        zIndex: 2,
        parentId: compId,
        key: attr.key,
        value: attr.value,
        keyVisible: false,
        valueVisible: attr.visible,
        x: attr.visible ? spec.schX : null,
        y: attr.visible ? spec.schY + attr.dy : null,
        rotation: 0,
        color: null,
        fillColor: null,
        fontFamily: null,
        fontSize: 10,
        underline: false,
        italic: false,
        fontWeight: false,
        align: 'LEFT_BOTTOM',
        locked: false
      }
    });
  }

  return entries;
}

export interface AppliedPatchResult {
  appliedCount: number;
  modifiedFiles: string[];
  details: string[];
}

function getNextTicketTracker(doc: ParsedLogDocument): () => number {
  let ticket = doc.maxTicket;
  return () => {
    ticket += 1;
    return ticket;
  };
}

/**
 * Applies structured PatchOperations to an .eprj3 project using append-only
 * EasyEDA Pro log records.
 *
 * Guarantees front-end (.esch2) + back-end (.epcb2) synchronization for `swap_bom_part`.
 */
export function applyPatchOperations(
  projectDir: string,
  operations: PatchOperation[]
): AppliedPatchResult {
  if (operations.length === 0) {
    return { appliedCount: 0, modifiedFiles: [], details: [] };
  }

  const project = loadEprj3Project(projectDir);
  const pcbDoc = project.pcbDocuments[0];
  if (!pcbDoc) {
    throw new Error(`No PCB document found in project: ${projectDir}`);
  }

  const pendingByFile = new Map<string, SerializedRecordEntry[]>();
  const ticketByFile = new Map<string, () => number>();

  for (const doc of [...project.pcbDocuments, ...project.schDocuments]) {
    pendingByFile.set(doc.filePath, []);
    ticketByFile.set(doc.filePath, getNextTicketTracker(doc));
  }

  const pushRecord = (filePath: string, entry: SerializedRecordEntry) => {
    const arr = pendingByFile.get(filePath);
    if (!arr) {
      pendingByFile.set(filePath, [entry]);
    } else {
      arr.push(entry);
    }
  };

  const details: string[] = [];
  let appliedCount = 0;

  for (let opIdx = 0; opIdx < operations.length; opIdx++) {
    const op = operations[opIdx];

    if (op.op === 'move_track') {
      const existing = pcbDoc.activeById.get(op.primitiveId);
      if (!existing || !existing.inner || existing.outer.type !== 'LINE') {
        throw new Error(`move_track target LINE not found: ${op.primitiveId}`);
      }
      const nextTicket = ticketByFile.get(pcbDoc.filePath)!;
      const updated = {
        ...existing.inner,
        startX: op.startX,
        startY: op.startY,
        endX: op.endX,
        endY: op.endY,
        width: op.width ?? existing.inner.width
      };
      pushRecord(pcbDoc.filePath, {
        outer: { type: 'LINE', id: op.primitiveId, ticket: nextTicket() },
        inner: updated
      });
      appliedCount += 1;
      details.push(
        `move_track ${op.primitiveId}: (${op.startX},${op.startY})->(${op.endX},${op.endY})`
      );
    } else if (op.op === 'add_track') {
      const nextTicket = ticketByFile.get(pcbDoc.filePath)!;
      const t = nextTicket();
      const newId = deterministicHex16(
        `add_track:${op.netName}:${op.startX}:${op.startY}:${op.endX}:${op.endY}:${t}:${opIdx}`
      );
      pushRecord(
        pcbDoc.filePath,
        createPcbLineRecord({
          id: newId,
          ticket: t,
          netName: op.netName,
          layerId: op.layerId,
          startX: op.startX,
          startY: op.startY,
          endX: op.endX,
          endY: op.endY,
          width: op.width
        })
      );
      appliedCount += 1;
      details.push(
        `add_track ${newId} [${op.netName}]: (${op.startX},${op.startY})->(${op.endX},${op.endY})`
      );
    } else if (op.op === 'move_silk') {
      const existing = pcbDoc.activeById.get(op.primitiveId);
      if (!existing || !existing.inner) {
        throw new Error(`move_silk target not found: ${op.primitiveId}`);
      }
      const nextTicket = ticketByFile.get(pcbDoc.filePath)!;
      const updated = {
        ...existing.inner,
        x: op.x,
        y: op.y
      };
      pushRecord(pcbDoc.filePath, {
        outer: { type: existing.outer.type, id: op.primitiveId, ticket: nextTicket() },
        inner: updated
      });
      appliedCount += 1;
      details.push(`move_silk ${existing.outer.type} ${op.primitiveId} -> (${op.x},${op.y})`);
    } else if (op.op === 'swap_bom_part') {
      const targetDesignators = new Set(op.designators);

      const syncComponentList = (
        components: typeof project.pcbComponents,
        domain: 'PCB' | 'SCH_PAGE'
      ) => {
        for (const comp of components) {
          if (!targetDesignators.has(comp.designator)) continue;
          const nextTicket = ticketByFile.get(comp.filePath)!;
          const updates: Array<{ key: string; value: string }> = [
            { key: 'Supplier Part', value: op.toLcscPart }
          ];
          if (op.newValue) {
            updates.push({ key: 'Value', value: op.newValue });
          }
          if (op.newMfrPart) {
            updates.push({ key: 'Manufacturer Part', value: op.newMfrPart });
          }
          if (op.newName || op.newMfrPart) {
            updates.push({ key: 'Name', value: op.newName ?? op.newMfrPart! });
          }

          for (const upd of updates) {
            const existingAttr = comp.attrs.get(upd.key);
            if (existingAttr) {
              pushRecord(comp.filePath, {
                outer: { type: 'ATTR', id: existingAttr.recordId, ticket: nextTicket() },
                inner: {
                  ...existingAttr.raw,
                  value: upd.value
                }
              });
            } else if (domain === 'PCB') {
              const localSuffix = deterministicHex16(`${comp.componentId}:${upd.key}`).slice(0, 6);
              pushRecord(comp.filePath, {
                outer: {
                  type: 'ATTR',
                  id: `${comp.componentId}${localSuffix}`,
                  ticket: nextTicket()
                },
                inner: {
                  partitionId: '',
                  groupId: '0',
                  parentId: comp.componentId,
                  layerId: 3,
                  x: null,
                  y: null,
                  key: upd.key,
                  value: upd.value,
                  keyVisible: false,
                  valueVisible: false,
                  fontFamily: 'default',
                  fontSize: 45,
                  strokeWidth: 6,
                  bold: false,
                  italic: false,
                  origin: 'LEFT_BOTTOM',
                  angle: 0,
                  reverse: false,
                  expansion: 0,
                  mirror: false,
                  locked: false,
                  zIndex: null
                }
              });
            } else {
              const attrId = deterministicHex16(`${comp.componentId}:attr:${upd.key}`);
              pushRecord(comp.filePath, {
                outer: { type: 'ATTR', id: attrId, ticket: nextTicket() },
                inner: {
                  zIndex: 2,
                  parentId: comp.componentId,
                  key: upd.key,
                  value: upd.value,
                  keyVisible: false,
                  valueVisible: false,
                  x: null,
                  y: null,
                  rotation: 0,
                  color: null,
                  fillColor: null,
                  fontFamily: null,
                  fontSize: 10,
                  underline: false,
                  italic: false,
                  fontWeight: false,
                  align: 'LEFT_BOTTOM',
                  locked: false
                }
              });
            }
          }

          // Keep COMPONENT.attrs.DeviceName aligned with the new part
          const rawAttrs = (comp.rawComponent.attrs as Record<string, string> | undefined) ?? {};
          const devUuid = deterministicHex16(`dev:${op.toLcscPart}`);
          const displayName = op.newName ?? op.newMfrPart ?? op.toLcscPart;
          const updatedCompAttrs = {
            ...rawAttrs,
            DeviceName: JSON.stringify({ uuid: devUuid, name: displayName, source: '' }),
            Devices: JSON.stringify([{ uuid: devUuid, name: displayName, source: '' }])
          };
          pushRecord(comp.filePath, {
            outer: { type: 'COMPONENT', id: comp.componentId, ticket: nextTicket() },
            inner: {
              ...comp.rawComponent,
              attrs: updatedCompAttrs
            }
          });
        }
      };

      syncComponentList(project.pcbComponents, 'PCB');
      syncComponentList(project.schComponents, 'SCH_PAGE');
      appliedCount += 1;
      details.push(
        `swap_bom_part [${op.designators.join(',')}]: ${op.fromLcscPart} -> ${op.toLcscPart} (SCH+PCB synced)`
      );
    }
  }

  const modifiedFiles: string[] = [];
  for (const [filePath, entries] of pendingByFile.entries()) {
    if (entries.length > 0) {
      appendRecordsToLogFile(filePath, entries);
      modifiedFiles.push(filePath);
    }
  }

  return { appliedCount, modifiedFiles, details };
}
