import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createDocHeadRecord,
  createPcbCanvasRecord,
  createPcbComponentRecords,
  createPcbLineRecord,
  createPcbMetaRecord,
  createPcbPadRecord,
  createSchCanvasRecord,
  createSchComponentRecords,
  createSchMetaRecord,
  deterministicHex16,
  serializeLogDocument
} from '@jlc-smt-loop/core';
import { checkProject } from '@jlc-smt-loop/checker';
import { compressRepairTicket } from '../src/index.js';

const tmpDirs: string[] = [];
afterEach(() => {
  while (tmpDirs.length > 0) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe('packages/compressor RepairTicket compression & metrics', () => {
  it('compresses a multi-component project into a compact RepairTicket with high compression ratio', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jlc-comp-'));
    tmpDirs.push(root);
    const dir = path.join(root, 'big-board');
    fs.mkdirSync(path.join(dir, 'sch', 'Main'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'pcb'), { recursive: true });

    const client = deterministicHex16('cmp:client');
    const pcbUuid = deterministicHex16('cmp:pcb');
    const sheetUuid = deterministicHex16('cmp:sheet');
    let pt = 2;
    const npt = () => ++pt;
    let st = 2;
    const nst = () => ++st;

    // Create 12 clean basic components + 1 extended component + 1 clearance violation
    const specs = Array.from({ length: 12 }, (_, i) => ({
      designator: `C${i + 1}`,
      uniqueId: `gge_c${i + 1}`,
      value: '100nF',
      name: 'CC0603KRX7R9BB104',
      lcscPart: 'C14663',
      manufacturerPart: 'CC0603KRX7R9BB104',
      packageName: '0603',
      x: 100 + i * 100,
      y: 100,
      schX: 100 + i * 80,
      schY: 100,
      silkX: 100 + i * 100,
      silkY: 180
    }));
    specs.push({
      designator: 'R1',
      uniqueId: 'gge_r1',
      value: '10k',
      name: 'EXT_10K',
      lcscPart: 'C999111',
      manufacturerPart: 'RC0603-10K-EXT',
      packageName: '0603',
      x: 200,
      y: 400,
      schX: 200,
      schY: 300,
      silkX: 200,
      silkY: 480
    });

    const pcbEntries = [
      createDocHeadRecord({ docType: 'PCB', client, uuid: pcbUuid }, 1),
      createPcbCanvasRecord(1),
      createPcbMetaRecord('MainBoard', deterministicHex16('cmp:board'), 2),
      ...specs.flatMap((s) => createPcbComponentRecords(s, 'cmp', npt)),
      createPcbPadRecord({
        id: deterministicHex16('cmp:pad_obs'),
        ticket: npt(),
        netName: 'VCC',
        layerId: 1,
        num: '1',
        centerX: 250,
        centerY: 660,
        width: 36,
        height: 44,
        componentRef: 'C1'
      }),
      createPcbLineRecord({
        id: deterministicHex16('cmp:tr1'),
        ticket: npt(),
        netName: 'CLK',
        layerId: 1,
        startX: 100,
        startY: 600,
        endX: 400,
        endY: 600,
        width: 10
      }),
      createPcbLineRecord({
        id: deterministicHex16('cmp:tr2'),
        ticket: npt(),
        netName: 'MOSI',
        layerId: 1,
        startX: 100,
        startY: 612,
        endX: 400,
        endY: 612,
        width: 10
      })
    ];
    const schEntries = [
      createDocHeadRecord({ docType: 'SCH_PAGE', client, uuid: sheetUuid }, 1),
      createSchCanvasRecord(1),
      createSchMetaRecord('Sheet1', deterministicHex16('cmp:sch'), 2),
      ...specs.flatMap((s) => createSchComponentRecords(s, 'cmp', nst))
    ];

    fs.writeFileSync(path.join(dir, 'pcb', 'MainBoard.epcb2'), serializeLogDocument(pcbEntries), 'utf8');
    fs.writeFileSync(
      path.join(dir, 'sch', 'Main', 'Sheet1.esch2'),
      serializeLogDocument(schEntries),
      'utf8'
    );
    fs.writeFileSync(
      path.join(dir, 'big-board.eprj3'),
      JSON.stringify({
        docType: 'PROJECT',
        version: '4.1',
        meta: { projectName: 'big-board' },
        documents: {
          schematics: [{ id: sheetUuid, title: 'Sheet1', path: 'sch/Main/Sheet1.esch2' }],
          pcbs: [{ id: pcbUuid, title: 'MainBoard', path: 'pcb/MainBoard.epcb2' }],
          panels: []
        }
      }),
      'utf8'
    );

    const report = await checkProject(dir, { mode: 'sandbox' });
    const ticket = compressRepairTicket(dir, report, { iteration: 1, goal: 'all' });

    expect(ticket.drcItems.length).toBe(1);
    expect(ticket.drcItems[0].involvedPrimitives.length).toBe(2);
    expect(ticket.drcItems[0].nearbyObstacles.length).toBe(1); // VCC pad within 180 mil
    expect(ticket.smtOpportunities.length).toBe(1); // Only R1, all 12 basic caps omitted!
    expect(ticket.smtOpportunities[0].candidates[0].lcscPart).toBe('C25804');
    expect(ticket.compressionMetrics.compressionRatioPct).toBeGreaterThan(75);
    expect(ticket.compressionMetrics.savedTokens).toBeGreaterThan(0);
  });
});
