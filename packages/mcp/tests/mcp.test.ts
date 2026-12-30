import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  createDocHeadRecord,
  createPcbCanvasRecord,
  createPcbComponentRecords,
  createPcbMetaRecord,
  createSchCanvasRecord,
  createSchComponentRecords,
  createSchMetaRecord,
  deterministicHex16,
  serializeLogDocument
} from '@jlc-smt-loop/core';
import { createJlcSmtLoopMcpServer } from '../src/index.js';

const tmpDirs: string[] = [];
afterEach(() => {
  while (tmpDirs.length > 0) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

function createMiniBoard(root: string): string {
  const dir = path.join(root, 'mcp-board');
  fs.mkdirSync(path.join(dir, 'sch', 'Main'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pcb'), { recursive: true });
  const client = deterministicHex16('mcp:client');
  const pcbUuid = deterministicHex16('mcp:pcb');
  const sheetUuid = deterministicHex16('mcp:sheet');
  let pt = 2;
  let st = 2;
  const spec = {
    designator: 'R1',
    uniqueId: 'gge1',
    value: '10k',
    name: 'EXT_10K',
    lcscPart: 'C999888',
    manufacturerPart: 'EXT-R0603-10K',
    packageName: '0603',
    x: 200,
    y: 200,
    schX: 100,
    schY: 100
  };
  fs.writeFileSync(
    path.join(dir, 'pcb', 'MainBoard.epcb2'),
    serializeLogDocument([
      createDocHeadRecord({ docType: 'PCB', client, uuid: pcbUuid }, 1),
      createPcbCanvasRecord(1),
      createPcbMetaRecord('MainBoard', deterministicHex16('mcp:board'), 2),
      ...createPcbComponentRecords(spec, 'mcp', () => ++pt)
    ]),
    'utf8'
  );
  fs.writeFileSync(
    path.join(dir, 'sch', 'Main', 'Sheet1.esch2'),
    serializeLogDocument([
      createDocHeadRecord({ docType: 'SCH_PAGE', client, uuid: sheetUuid }, 1),
      createSchCanvasRecord(1),
      createSchMetaRecord('Sheet1', deterministicHex16('mcp:sch'), 2),
      ...createSchComponentRecords(spec, 'mcp', () => ++st)
    ]),
    'utf8'
  );
  fs.writeFileSync(
    path.join(dir, 'mcp-board.eprj3'),
    JSON.stringify({
      docType: 'PROJECT',
      version: '4.1',
      meta: { projectName: 'mcp-board' },
      documents: {
        schematics: [{ id: sheetUuid, title: 'Sheet1', path: 'sch/Main/Sheet1.esch2' }],
        pcbs: [{ id: pcbUuid, title: 'MainBoard', path: 'pcb/MainBoard.epcb2' }],
        panels: []
      }
    }),
    'utf8'
  );
  return dir;
}

describe('packages/mcp standard MCP Server tools', () => {
  it('lists all 5 tools and completes audit, lookup, and heal loop over MCP transport', async () => {
    const server = createJlcSmtLoopMcpServer();
    const client = new Client({ name: 'test-client', version: '0.1.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const listRes = await client.listTools();
    const names = listRes.tools.map((t) => t.name).sort();
    expect(names).toEqual([
      'jlc_audit_project',
      'jlc_compress_ticket',
      'jlc_generate_report',
      'jlc_lookup_basic_part',
      'jlc_run_heal_loop'
    ]);

    // 1. Lookup basic library with boards & supplyMode
    const lookupRes = await client.callTool({
      name: 'jlc_lookup_basic_part',
      arguments: { package: '0603', value: '10k', category: 'resistor', boards: 5, supplyMode: 'offline' }
    });
    const lookupJson = JSON.parse((lookupRes.content as Array<{ text: string }>)[0].text);
    expect(lookupJson.count).toBeGreaterThanOrEqual(1);
    expect(lookupJson.matches[0].lcscPart).toBe('C25804');
    expect(lookupJson.matches[0].moq).toBeGreaterThan(0);
    expect(lookupJson.matches[0].estimatedLandedCostCny).toBeGreaterThanOrEqual(0);

    // 2. Audit + Heal loop on a real .eprj3 board
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jlc-mcp-'));
    tmpDirs.push(root);
    const boardDir = createMiniBoard(root);
    const outDir = path.join(root, 'out');

    const auditRes = await client.callTool({
      name: 'jlc_audit_project',
      arguments: { projectDir: boardDir, mode: 'sandbox', boards: 5, supplyMode: 'offline' }
    });
    const auditJson = JSON.parse((auditRes.content as Array<{ text: string }>)[0].text);
    expect(auditJson.engineInfo.modeLabel).toBe('Pure Sandbox');
    expect(auditJson.supplyInfo.primarySource).toBe('Offline Catalog');
    expect(auditJson.smtCost.extendedUniqueLines).toBe(1);

    const healRes = await client.callTool({
      name: 'jlc_run_heal_loop',
      arguments: { projectDir: boardDir, mode: 'sandbox', goal: 'all', boards: 5, supplyMode: 'offline', outDir }
    });
    const healJson = JSON.parse((healRes.content as Array<{ text: string }>)[0].text);
    expect(healJson.converged).toBe(true);
    expect(healJson.summaryDelta.feederFeeSavedCny).toBe(20);
    expect(healJson.summaryDelta.schPcbAllSynced).toBe(true);
    expect(fs.existsSync(healJson.reports.htmlPath)).toBe(true);

    await client.close();
    await server.close();
  });
});
