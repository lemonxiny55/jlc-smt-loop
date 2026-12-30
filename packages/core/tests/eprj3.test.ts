import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyPatchOperations,
  createDocHeadRecord,
  createPcbCanvasRecord,
  createPcbComponentRecords,
  createPcbLineRecord,
  createPcbMetaRecord,
  createPcbPadRecord,
  createPcbStringRecord,
  createSchCanvasRecord,
  createSchComponentRecords,
  createSchMetaRecord,
  deterministicHex16,
  loadEprj3Project,
  parseLogDocumentText,
  serializeLogDocument,
  SnapshotManager,
  validateProjectBuiltIn
} from '../src/index.js';

const tmpDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function createSampleProject(rootDir: string): string {
  const projDir = path.join(rootDir, 'demo-board');
  fs.mkdirSync(path.join(projDir, 'sch', 'Main'), { recursive: true });
  fs.mkdirSync(path.join(projDir, 'pcb'), { recursive: true });

  const boardUuid = deterministicHex16('demo:board');
  const schUuid = deterministicHex16('demo:sch');
  const sheetUuid = deterministicHex16('demo:sheet');
  const pcbUuid = deterministicHex16('demo:pcb');
  const clientId = deterministicHex16('demo:client');

  let pcbTicket = 2;
  const nextPcbTicket = () => ++pcbTicket;
  let schTicket = 2;
  const nextSchTicket = () => ++schTicket;

  const r1Spec = {
    designator: 'R1',
    uniqueId: 'gge1001',
    value: '10k',
    name: '0603WAF1002T5E_EXT',
    lcscPart: 'C999001',
    manufacturerPart: 'EXT-R0603-10K',
    packageName: '0603',
    x: 200,
    y: 200,
    schX: 100,
    schY: 100
  };

  const pcbEntries = [
    createDocHeadRecord({ docType: 'PCB', client: clientId, uuid: pcbUuid }, 1),
    createPcbCanvasRecord(1),
    createPcbMetaRecord('MainBoard', boardUuid, 2),
    ...createPcbComponentRecords(r1Spec, 'demo', nextPcbTicket),
    createPcbPadRecord({
      id: deterministicHex16('demo:pad1'),
      ticket: nextPcbTicket(),
      netName: 'VCC',
      layerId: 1,
      num: '1',
      centerX: 170,
      centerY: 200,
      width: 36,
      height: 44,
      componentRef: 'R1'
    }),
    createPcbLineRecord({
      id: deterministicHex16('demo:line1'),
      ticket: nextPcbTicket(),
      netName: 'VCC',
      layerId: 1,
      startX: 170,
      startY: 200,
      endX: 300,
      endY: 200,
      width: 10
    }),
    createPcbStringRecord({
      id: deterministicHex16('demo:str1'),
      ticket: nextPcbTicket(),
      layerId: 3,
      x: 170,
      y: 200,
      text: 'R1_SILK'
    })
  ];

  const schEntries = [
    createDocHeadRecord({ docType: 'SCH_PAGE', client: clientId, uuid: sheetUuid }, 1),
    createSchCanvasRecord(1),
    createSchMetaRecord('Sheet1', schUuid, 2),
    ...createSchComponentRecords(r1Spec, 'demo', nextSchTicket)
  ];

  fs.writeFileSync(
    path.join(projDir, 'pcb', 'MainBoard.epcb2'),
    serializeLogDocument(pcbEntries),
    'utf8'
  );
  fs.writeFileSync(
    path.join(projDir, 'sch', 'Main', 'Sheet1.esch2'),
    serializeLogDocument(schEntries),
    'utf8'
  );
  fs.writeFileSync(
    path.join(projDir, 'sch', 'Main', 'Main.ecfg'),
    JSON.stringify({ rules: { checkFloatPin: true } }, null, 2),
    'utf8'
  );
  fs.writeFileSync(
    path.join(projDir, 'sch', 'Main', 'Main.evar'),
    JSON.stringify({ variants: [] }, null, 2),
    'utf8'
  );
  fs.writeFileSync(
    path.join(projDir, 'demo-board.eprj3'),
    JSON.stringify(
      {
        docType: 'PROJECT',
        version: '4.1',
        meta: {
          projectName: 'demo-board',
          createdAt: 1767000000000,
          updatedAt: 1767000000000,
          generator: 'jlc-smt-loop'
        },
        documents: {
          schematics: [
            {
              id: sheetUuid,
              title: 'Sheet1',
              path: 'sch/Main/Sheet1.esch2',
              configPath: 'sch/Main/Main.ecfg',
              variantPath: 'sch/Main/Main.evar'
            }
          ],
          pcbs: [{ id: pcbUuid, title: 'MainBoard', path: 'pcb/MainBoard.epcb2' }],
          panels: []
        },
        designRules: {
          minClearanceMil: 6,
          minTrackWidthMil: 6,
          minEdgeClearanceMil: 10
        }
      },
      null,
      2
    ),
    'utf8'
  );

  return projDir;
}

describe('packages/core eprj3 parser, writer, consistency & snapshot', () => {
  it('resolves Eventual Consistency by highest ticket, client tie-break, and empty deletion', () => {
    const idA = 'aaaaaaaaaaaaaaaa';
    const idB = 'bbbbbbbbbbbbbbbb';
    const doc = [
      '{"type":"DOCHEAD","ticket":1}||{"docType":"PCB","client":"1111111111111111","uuid":"0000000000000001","updateTime":1,"version":"1"}|',
      '{"type":"CANVAS","ticket":1,"id":"CANVAS"}||{"originX":0,"originY":0,"unit":"mil","gridXSize":10,"gridYSize":10,"snapXSize":1,"snapYSize":1,"altSnapXSize":0.1,"altSnapYSize":0.1,"gridType":"NONE","multiGridType":"NONE","multiGridRatio":10,"highlightValue":0.5,"layerBrightness":"NORMAL"}|',
      `{"type":"LINE","ticket":5,"id":"${idA}"}||{ "partitionId":"","groupId":"0","netName":"N1","layerId":1,"startX":0,"startY":0,"endX":100,"endY":0,"width":10,"locked":false,"zIndex":-1}|`,
      `{"type":"LINE","ticket":12,"id":"${idA}"}||{ "partitionId":"","groupId":"0","netName":"N1","layerId":1,"startX":0,"startY":50,"endX":100,"endY":50,"width":10,"locked":false,"zIndex":-1}|`,
      `{"type":"LINE","ticket":3,"id":"${idB}"}||{ "partitionId":"","groupId":"0","netName":"N2","layerId":1,"startX":0,"startY":0,"endX":10,"endY":0,"width":10,"locked":false,"zIndex":-1}|`,
      `{"type":"LINE","ticket":8,"id":"${idB}"}||`
    ].join('\n');

    const parsed = parseLogDocumentText(doc, 'test.epcb2', 'pcb/test.epcb2');
    expect(parsed.maxTicket).toBe(12);
    expect(parsed.activeById.get(idA)?.inner?.startY).toBe(50);
    expect(parsed.activeById.has(idB)).toBe(false);
  });

  it('synchronizes swap_bom_part across BOTH .esch2 and .epcb2 and supports byte-exact rollback', () => {
    const root = makeTempDir('jlc-core-');
    const projDir = createSampleProject(root);
    const snapMgr = new SnapshotManager(path.join(root, 'snaps'));
    snapMgr.createSnapshot('iter-0', projDir);

    const beforePcbRaw = fs.readFileSync(path.join(projDir, 'pcb', 'MainBoard.epcb2'), 'utf8');
    const beforeSchRaw = fs.readFileSync(
      path.join(projDir, 'sch', 'Main', 'Sheet1.esch2'),
      'utf8'
    );

    const patchRes = applyPatchOperations(projDir, [
      {
        op: 'move_track',
        primitiveId: deterministicHex16('demo:line1'),
        startX: 170,
        startY: 220,
        endX: 300,
        endY: 220,
        reason: 'clearance shift'
      },
      {
        op: 'move_silk',
        primitiveId: deterministicHex16('demo:str1'),
        targetType: 'STRING',
        x: 240,
        y: 260,
        reason: 'avoid pad overlap'
      },
      {
        op: 'swap_bom_part',
        designators: ['R1'],
        fromLcscPart: 'C999001',
        toLcscPart: 'C25804',
        newValue: '10k',
        newMfrPart: '0603WAF1002T5E',
        reason: 'replace extended resistor with basic library C25804'
      }
    ]);

    expect(patchRes.appliedCount).toBe(3);
    expect(patchRes.modifiedFiles.length).toBe(2);

    const updated = loadEprj3Project(projDir);
    expect(updated.pcbLines[0].startY).toBe(220);
    expect(updated.pcbStrings[0].x).toBe(240);
    expect(updated.pcbComponents[0].lcscPart).toBe('C25804');
    expect(updated.pcbComponents[0].manufacturerPart).toBe('0603WAF1002T5E');
    expect(updated.schComponents[0].lcscPart).toBe('C25804');
    expect(updated.schComponents[0].manufacturerPart).toBe('0603WAF1002T5E');

    const validation = validateProjectBuiltIn(projDir);
    expect(validation.ok).toBe(true);

    // Optional live validation with installed lceda-pro CLI when present
    let cliValidated = false;
    try {
      const pcbOut = execFileSync(
        'lceda-pro',
        ['format', 'validate', '--file', path.join(projDir, 'pcb', 'MainBoard.epcb2').replace(/\\/g, '/')],
        { encoding: 'utf8', timeout: 15000 }
      );
      const parsedPcb = JSON.parse(pcbOut.trim());
      expect(parsedPcb.ok).toBe(true);
      expect(parsedPcb.value.ok).toBe(true);
      expect(parsedPcb.value.summary.error).toBe(0);
      expect(parsedPcb.value.summary.warning).toBe(0);

      const schOut = execFileSync(
        'lceda-pro',
        ['format', 'validate', '--file', path.join(projDir, 'sch', 'Main', 'Sheet1.esch2').replace(/\\/g, '/')],
        { encoding: 'utf8', timeout: 15000 }
      );
      const parsedSch = JSON.parse(schOut.trim());
      expect(parsedSch.ok).toBe(true);
      expect(parsedSch.value.ok).toBe(true);
      expect(parsedSch.value.summary.error).toBe(0);
      expect(parsedSch.value.summary.warning).toBe(0);
      cliValidated = true;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') {
        throw err;
      }
    }
    expect(typeof cliValidated).toBe('boolean');

    // Rollback to iter-0 and verify exact byte restoration
    snapMgr.restoreSnapshot('iter-0', projDir);
    expect(fs.readFileSync(path.join(projDir, 'pcb', 'MainBoard.epcb2'), 'utf8')).toBe(
      beforePcbRaw
    );
    expect(fs.readFileSync(path.join(projDir, 'sch', 'Main', 'Sheet1.esch2'), 'utf8')).toBe(
      beforeSchRaw
    );
    snapMgr.cleanup();
  });

  it('supports .eprj3 file path input, official JLCEDA profile manifest, multi-DOCHEAD DEVICE inheritance, and recursive fallback', () => {
    const root = makeTempDir('jlc-real-schema-');
    const projDir = path.join(root, 'usb-kbd');
    fs.mkdirSync(path.join(projDir, 'sch', 'Schematic1'), { recursive: true });
    fs.mkdirSync(path.join(projDir, 'pcb'), { recursive: true });
    fs.mkdirSync(path.join(projDir, 'video'), { recursive: true });
    fs.writeFileSync(path.join(projDir, 'video', 'demo.mp4'), Buffer.alloc(65536), 'binary');

    const client = deterministicHex16('real:client');
    const pcbUuid = deterministicHex16('real:pcb');
    const sheetUuid = deterministicHex16('real:sheet');
    const devCapUuid = deterministicHex16('real:dev:c1711');
    const devMcuUuid = deterministicHex16('real:dev:mcu');
    const devFrameUuid = deterministicHex16('real:dev:frame');
    const compCapId = deterministicHex16('real:comp:c3');
    const compMcuId = deterministicHex16('real:comp:u1');
    const compFrameId = deterministicHex16('real:comp:frame');

    // Multi-DOCHEAD PCB1.epcb2: embedded DEVICE sections + main PCB section
    const pcbContent = serializeLogDocument([
      createDocHeadRecord({ docType: 'DEVICE', client, uuid: devCapUuid }, 1),
      {
        outer: { type: 'META', id: 'META', ticket: 2 },
        inner: {
          title: 'CL21B104KBCNNNC',
          source: '',
          tags: [],
          images: [],
          attributes: {
            'Supplier Part': 'C1711',
            'Manufacturer Part': 'CL21B104KBCNNNC',
            'Supplier Footprint': '0805',
            'JLCPCB Part Class': 'Extended Part',
            Capacitance: '100nF',
            'Add into BOM': 'yes',
            Name: '={Capacitance}'
          }
        }
      },
      createDocHeadRecord({ docType: 'DEVICE', client, uuid: devMcuUuid }, 1),
      {
        outer: { type: 'META', id: 'META', ticket: 2 },
        inner: {
          title: 'STM32F103C8T6',
          source: '',
          tags: [],
          images: [],
          attributes: {
            'Supplier Part': 'C8734',
            'Manufacturer Part': 'STM32F103C8T6',
            'Supplier Footprint': 'LQFP-48(7x7)',
            'JLCPCB Part Class': 'Extended Part',
            'Add into BOM': 'yes',
            Name: '={Manufacturer Part}'
          }
        }
      },
      createDocHeadRecord({ docType: 'PCB', client, uuid: pcbUuid }, 1),
      createPcbCanvasRecord(1),
      createPcbMetaRecord('PCB1', deterministicHex16('real:board'), 2),
      {
        outer: { type: 'COMPONENT', id: compCapId, ticket: 3 },
        inner: {
          partitionId: '',
          groupId: '0',
          layerId: 1,
          locked: false,
          zIndex: -1,
          x: 100,
          y: 100,
          angle: 0,
          attrs: {},
          footprintPrimitives: true
        }
      },
      {
        outer: { type: 'ATTR', id: `${compCapId}000001`, ticket: 4 },
        inner: {
          partitionId: '',
          groupId: '0',
          parentId: compCapId,
          layerId: 3,
          x: 100,
          y: 150,
          key: 'Designator',
          value: 'C3',
          keyVisible: false,
          valueVisible: true,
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
      },
      {
        outer: { type: 'ATTR', id: `${compCapId}000002`, ticket: 5 },
        inner: {
          partitionId: '',
          groupId: '0',
          parentId: compCapId,
          layerId: 3,
          x: null,
          y: null,
          key: 'Device',
          value: devCapUuid,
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
      },
      {
        outer: { type: 'COMPONENT', id: compMcuId, ticket: 6 },
        inner: {
          partitionId: '',
          groupId: '0',
          layerId: 1,
          locked: false,
          zIndex: -1,
          x: 400,
          y: 200,
          angle: 0,
          attrs: {},
          footprintPrimitives: true
        }
      },
      {
        outer: { type: 'ATTR', id: `${compMcuId}000001`, ticket: 7 },
        inner: {
          partitionId: '',
          groupId: '0',
          parentId: compMcuId,
          layerId: 3,
          x: 400,
          y: 300,
          key: 'Designator',
          value: 'U1',
          keyVisible: false,
          valueVisible: true,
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
      },
      {
        outer: { type: 'ATTR', id: `${compMcuId}000002`, ticket: 8 },
        inner: {
          partitionId: '',
          groupId: '0',
          parentId: compMcuId,
          layerId: 3,
          x: null,
          y: null,
          key: 'Device',
          value: devMcuUuid,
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
      }
    ]);

    // Multi-DOCHEAD P1.esch2 including a title block (Drawing-Symbol_A4) that must be excluded from BOM
    const schContent = serializeLogDocument([
      createDocHeadRecord({ docType: 'DEVICE', client, uuid: devFrameUuid }, 1),
      {
        outer: { type: 'META', id: 'META', ticket: 2 },
        inner: {
          title: 'Drawing-Symbol_A4',
          source: '',
          tags: [],
          images: [],
          attributes: { 'Title Block': '1' }
        }
      },
      createDocHeadRecord({ docType: 'SCH_PAGE', client, uuid: sheetUuid }, 1),
      createSchCanvasRecord(1),
      createSchMetaRecord('P1', deterministicHex16('real:sch'), 2),
      {
        outer: { type: 'COMPONENT', id: compFrameId, ticket: 3 },
        inner: { zIndex: 1, partId: '-1', x: 0, y: 0, rotation: 0, isMirror: false, attrs: {} }
      },
      {
        outer: { type: 'ATTR', id: deterministicHex16('real:frame:dev'), ticket: 4 },
        inner: {
          zIndex: 2,
          parentId: compFrameId,
          key: 'Device',
          value: devFrameUuid,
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
          align: 'LEFT_BOTTOM'
        }
      }
    ]);

    fs.writeFileSync(path.join(projDir, 'pcb', 'PCB1.epcb2'), pcbContent, 'utf8');
    fs.writeFileSync(path.join(projDir, 'sch', 'Schematic1', 'P1.esch2'), schContent, 'utf8');

    // Official JLCEDA Pro profile manifest (NO `documents` key!)
    const manifestFile = path.join(projDir, 'usb-kbd.eprj3');
    fs.writeFileSync(
      manifestFile,
      JSON.stringify({
        name: 'USB键盘测试',
        format: 'folder',
        profile: {
          schematics: { sch1: { uuid: 'sch1', name: 'Schematic1' } },
          sheets: { sh1: { uuid: 'sh1', title: 'P1', schematic_uuid: 'sch1' } },
          pcbs: { p1: { uuid: 'p1', title: 'PCB1' } }
        }
      }),
      'utf8'
    );

    // 1. Load via `.eprj3` file path directly (must NOT throw ENOTDIR!)
    const fromFile = loadEprj3Project(manifestFile);
    const fromDir = loadEprj3Project(projDir);
    expect(fromFile.projectName).toBe('USB键盘测试');
    expect(fromFile.projectDir).toBe(fromDir.projectDir);
    expect(fromFile.pcbComponents.length).toBe(2);
    expect(fromFile.schComponents.length).toBe(0); // Title block excluded
    // Non-EDA video folder (64 KB) must NOT inflate rawProjectBytes
    expect(fromFile.rawProjectBytes).toBeLessThan(65536);

    const c3 = fromFile.pcbComponents.find((c) => c.designator === 'C3')!;
    expect(c3.lcscPart).toBe('C1711');
    expect(c3.value).toBe('100nF');
    expect(c3.packageName).toBe('0805');
    expect(c3.jlcpcbPartClass).toBe('Extended Part');

    const u1 = fromFile.pcbComponents.find((c) => c.designator === 'U1')!;
    expect(u1.lcscPart).toBe('C8734');
    expect(u1.value).toBe('STM32F103C8T6'); // Formula ={Manufacturer Part} evaluated!

    // 2. Fallback recursive scan when manifest is completely empty JSON `{}`
    fs.writeFileSync(manifestFile, '{}', 'utf8');
    const fallbackProj = loadEprj3Project(manifestFile);
    expect(fallbackProj.resolvedDocumentPaths.pcbs).toEqual(['pcb/PCB1.epcb2']);
    expect(fallbackProj.resolvedDocumentPaths.schematics).toEqual(['sch/Schematic1/P1.esch2']);
    expect(validateProjectBuiltIn(manifestFile).ok).toBe(true);
  });
});
