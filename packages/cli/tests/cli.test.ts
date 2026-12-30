import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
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
import { buildOpenBrowserCommands, openInDefaultBrowser } from '../src/open-browser.js';
import { resolveSafeFixOutDir } from '../src/index.js';

const tmpDirs: string[] = [];
afterEach(() => {
  while (tmpDirs.length > 0) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe('packages/cli audit / fix / report commands', () => {
  it('runs built CLI audit, fix, and report commands cleanly on Windows', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jlc-cli-e2e-'));
    tmpDirs.push(root);
    const boardDir = path.join(root, 'cli-board');
    fs.mkdirSync(path.join(boardDir, 'sch', 'Main'), { recursive: true });
    fs.mkdirSync(path.join(boardDir, 'pcb'), { recursive: true });

    const client = deterministicHex16('cli:client');
    const pcbUuid = deterministicHex16('cli:pcb');
    const sheetUuid = deterministicHex16('cli:sheet');
    let pt = 2;
    let st = 2;
    const spec = {
      designator: 'C1',
      uniqueId: 'gge1',
      value: '100nF',
      name: 'EXT_CAP_100N',
      lcscPart: 'C999777',
      manufacturerPart: 'EXT-C0603-100N',
      packageName: '0603',
      x: 200,
      y: 200,
      schX: 100,
      schY: 100
    };
    fs.writeFileSync(
      path.join(boardDir, 'pcb', 'MainBoard.epcb2'),
      serializeLogDocument([
        createDocHeadRecord({ docType: 'PCB', client, uuid: pcbUuid }, 1),
        createPcbCanvasRecord(1),
        createPcbMetaRecord('MainBoard', deterministicHex16('cli:board'), 2),
        ...createPcbComponentRecords(spec, 'cli', () => ++pt)
      ]),
      'utf8'
    );
    fs.writeFileSync(
      path.join(boardDir, 'sch', 'Main', 'Sheet1.esch2'),
      serializeLogDocument([
        createDocHeadRecord({ docType: 'SCH_PAGE', client, uuid: sheetUuid }, 1),
        createSchCanvasRecord(1),
        createSchMetaRecord('Sheet1', deterministicHex16('cli:sch'), 2),
        ...createSchComponentRecords(spec, 'cli', () => ++st)
      ]),
      'utf8'
    );
    fs.writeFileSync(
      path.join(boardDir, 'cli-board.eprj3'),
      JSON.stringify({
        docType: 'PROJECT',
        version: '4.1',
        meta: { projectName: 'cli-board' },
        documents: {
          schematics: [{ id: sheetUuid, title: 'Sheet1', path: 'sch/Main/Sheet1.esch2' }],
          pcbs: [{ id: pcbUuid, title: 'MainBoard', path: 'pcb/MainBoard.epcb2' }],
          panels: []
        }
      }),
      'utf8'
    );

    const cliEntry = path.resolve(process.cwd(), 'packages/cli/dist/index.js');
    const outDir = path.join(root, 'out');
    const auditOutDir = path.join(root, 'audit-out');
    const reportOut = path.join(root, 're-report');
    const auditReReportOut = path.join(root, 'audit-re-report');
    const testEnv = { ...process.env, JLC_LOOP_NO_BROWSER: '1' };

    const auditOut = execFileSync(
      process.execPath,
      [cliEntry, 'audit', boardDir, '--mode', 'sandbox', '--supply', 'offline'],
      { encoding: 'utf8', env: testEnv }
    );
    expect(auditOut).toContain('Pure Sandbox');
    expect(auditOut).toContain('¥20');
    expect(auditOut).toContain('--open');

    // Passing the .eprj3 file path directly must also succeed without ENOTDIR
    const auditFileOut = execFileSync(
      process.execPath,
      [cliEntry, 'audit', path.join(boardDir, 'cli-board.eprj3'), '--mode', 'sandbox', '--supply', 'offline'],
      { encoding: 'utf8', env: testEnv }
    );
    expect(auditFileOut).toBe(auditOut);

    // audit --open must directly generate standalone health-check report.html without running fix
    const auditOpenOut = execFileSync(
      process.execPath,
      [
        cliEntry,
        'audit',
        boardDir,
        '--mode',
        'sandbox',
        '--supply',
        'offline',
        '--out',
        auditOutDir,
        '--open'
      ],
      { encoding: 'utf8', env: testEnv }
    );
    expect(auditOpenOut).toContain('可视化报告');
    expect(auditOpenOut).toContain('浏览器拉起');
    expect(fs.existsSync(path.join(auditOutDir, 'audit-result.json'))).toBe(true);
    expect(fs.existsSync(path.join(auditOutDir, 'report.md'))).toBe(true);
    expect(fs.existsSync(path.join(auditOutDir, 'report.html'))).toBe(true);
    const auditHtml = fs.readFileSync(path.join(auditOutDir, 'report.html'), 'utf8');
    expect(auditHtml).toContain('体检报告 (AUDIT)');
    expect(auditHtml).toContain('<svg ');
    expect(auditHtml).not.toMatch(/https?:\/\/cdn|fonts\.googleapis|<script\s+src=/i);

    const fixOut = execFileSync(
      process.execPath,
      [
        cliEntry,
        'fix',
        boardDir,
        '--mode',
        'sandbox',
        '--supply',
        'offline',
        '--out',
        outDir,
        '--open'
      ],
      { encoding: 'utf8', env: testEnv }
    );
    expect(fixOut).toContain('CONVERGED');
    expect(fixOut).toContain('Pure Sandbox');
    expect(fixOut).toContain('浏览器拉起');
    expect(fs.existsSync(path.join(outDir, 'run-result.json'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'report.md'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'report.html'))).toBe(true);

    const repOut = execFileSync(
      process.execPath,
      [cliEntry, 'report', path.join(outDir, 'run-result.json'), '--out', reportOut, '--open'],
      { encoding: 'utf8', env: testEnv }
    );
    expect(repOut).toContain('report.html');
    expect(fs.existsSync(path.join(reportOut, 'report.html'))).toBe(true);

    // report subcommand also supports standalone audit-result.json
    const auditRepOut = execFileSync(
      process.execPath,
      [
        cliEntry,
        'report',
        path.join(auditOutDir, 'audit-result.json'),
        '--out',
        auditReReportOut,
        '--open'
      ],
      { encoding: 'utf8', env: testEnv }
    );
    expect(auditRepOut).toContain('Audit HTML report');
    expect(fs.existsSync(path.join(auditReReportOut, 'report.html'))).toBe(true);
  });

  it('builds cross-platform browser launch commands (Windows start + explorer fallback, macOS open, Linux xdg-open)', async () => {
    const winNormal = buildOpenBrowserCommands('D:\\demo\\中文工程\\report.html', 'win32');
    expect(winNormal.length).toBe(2);
    expect(winNormal[0].command).toBe('cmd.exe');
    expect(winNormal[0].args[0]).toBe('/c');
    expect(winNormal[0].args[1]).toBe('start');
    expect(winNormal[0].args[2]).toBe('""');
    expect(winNormal[1].command).toBe('explorer.exe');

    // Paths containing cmd metacharacters like '&' prioritize explorer.exe directly
    const winMeta = buildOpenBrowserCommands('D:\\demo\\R&D\\report.html', 'win32');
    expect(winMeta[0].command).toBe('explorer.exe');
    expect(winMeta[1].command).toBe('cmd.exe');

    const macCmds = buildOpenBrowserCommands('/tmp/report.html', 'darwin');
    expect(macCmds[0].command).toBe('open');

    const linuxCmds = buildOpenBrowserCommands('/tmp/report.html', 'linux');
    expect(linuxCmds[0].command).toBe('xdg-open');

    const skipped = await openInDefaultBrowser('D:\\demo\\report.html', {
      platform: 'win32',
      skipLaunch: true
    });
    expect(skipped.skipped).toBe(true);
    expect(skipped.opened).toBe(false);
    expect(skipped.command).toBe('cmd.exe');
  });

  it('guards fix output directory against same-dir or subdirectory self-copy collisions', () => {
    const src = path.resolve(os.tmpdir(), 'jlc-safe-src', 'my-board');

    // Same directory as source -> appends -fixed sibling
    const same = resolveSafeFixOutDir(src, src);
    expect(same.relocated).toBe(true);
    expect(path.basename(same.outDir)).toBe('my-board-fixed');

    // Running with default outDir from inside source dir -> relocates outside source dir
    const nestedDefault = resolveSafeFixOutDir(src, undefined, src);
    expect(nestedDefault.relocated).toBe(true);
    expect(path.basename(nestedDefault.outDir)).toBe('my-board-fixed');

    // Explicit subdirectory inside source dir -> relocates outside source dir
    const subOut = resolveSafeFixOutDir(src, path.join(src, 'out'));
    expect(subOut.relocated).toBe(true);
    expect(path.basename(subOut.outDir)).toBe('my-board-fixed');

    // Unrelated sibling directory -> preserved as-is
    const sibling = path.resolve(os.tmpdir(), 'jlc-safe-out', 'my-board');
    const clean = resolveSafeFixOutDir(src, sibling);
    expect(clean.relocated).toBe(false);
    expect(clean.outDir).toBe(sibling);
  });
});
