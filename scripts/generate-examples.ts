import fs from 'node:fs';
import path from 'node:path';
import {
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
  serializeLogDocument,
  type ComponentSpec,
  type SerializedRecordEntry
} from '@jlc-smt-loop/core';

interface BoardBuilderInput {
  folderName: string;
  projectName: string;
  boardWidthMil: number;
  boardHeightMil: number;
  components: ComponentSpec[];
  pads: Array<{
    key: string;
    netName: string;
    layerId: number;
    num: string;
    centerX: number;
    centerY: number;
    width: number;
    height: number;
    componentRef: string;
  }>;
  tracks: Array<{
    key: string;
    netName: string;
    layerId: number;
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    width: number;
  }>;
  strings?: Array<{
    key: string;
    layerId: number;
    x: number;
    y: number;
    text: string;
    fontSize?: number;
  }>;
  supplyHints?: Record<
    string,
    {
      libraryType?: 'basic' | 'extended' | 'unknown';
      stock: number;
      moq: number;
      stepQty?: number;
      attritionQty?: number;
      priceTiers: Array<{ minQty: number; maxQty?: number; unitPriceCny: number }>;
      mfrPart?: string;
      package?: string;
    }
  >;
}

function writeExampleProject(examplesRoot: string, input: BoardBuilderInput): string {
  const projDir = path.join(examplesRoot, input.folderName);
  fs.rmSync(projDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(projDir, 'sch', 'Main'), { recursive: true });
  fs.mkdirSync(path.join(projDir, 'pcb'), { recursive: true });

  const seed = input.folderName;
  const client = deterministicHex16(`${seed}:client`);
  const boardUuid = deterministicHex16(`${seed}:board`);
  const schUuid = deterministicHex16(`${seed}:sch`);
  const sheetUuid = deterministicHex16(`${seed}:sheet`);
  const pcbUuid = deterministicHex16(`${seed}:pcb`);

  let pt = 2;
  const npt = () => ++pt;
  let st = 2;
  const nst = () => ++st;

  const outlineLines: SerializedRecordEntry[] = [
    createPcbLineRecord({
      id: deterministicHex16(`${seed}:outline:bottom`),
      ticket: npt(),
      netName: '',
      layerId: 11,
      startX: 0,
      startY: 0,
      endX: input.boardWidthMil,
      endY: 0,
      width: 6
    }),
    createPcbLineRecord({
      id: deterministicHex16(`${seed}:outline:right`),
      ticket: npt(),
      netName: '',
      layerId: 11,
      startX: input.boardWidthMil,
      startY: 0,
      endX: input.boardWidthMil,
      endY: input.boardHeightMil,
      width: 6
    }),
    createPcbLineRecord({
      id: deterministicHex16(`${seed}:outline:top`),
      ticket: npt(),
      netName: '',
      layerId: 11,
      startX: input.boardWidthMil,
      startY: input.boardHeightMil,
      endX: 0,
      endY: input.boardHeightMil,
      width: 6
    }),
    createPcbLineRecord({
      id: deterministicHex16(`${seed}:outline:left`),
      ticket: npt(),
      netName: '',
      layerId: 11,
      startX: 0,
      startY: input.boardHeightMil,
      endX: 0,
      endY: 0,
      width: 6
    })
  ];

  const pcbEntries: SerializedRecordEntry[] = [
    createDocHeadRecord({ docType: 'PCB', client, uuid: pcbUuid }, 1),
    createPcbCanvasRecord(1),
    createPcbMetaRecord('MainBoard', boardUuid, 2),
    ...outlineLines,
    ...input.components.flatMap((c) => createPcbComponentRecords(c, seed, npt)),
    ...input.pads.map((p) =>
      createPcbPadRecord({
        id: deterministicHex16(`${seed}:pad:${p.key}`),
        ticket: npt(),
        netName: p.netName,
        layerId: p.layerId,
        num: p.num,
        centerX: p.centerX,
        centerY: p.centerY,
        width: p.width,
        height: p.height,
        componentRef: p.componentRef
      })
    ),
    ...input.tracks.map((t) =>
      createPcbLineRecord({
        id: deterministicHex16(`${seed}:track:${t.key}`),
        ticket: npt(),
        netName: t.netName,
        layerId: t.layerId,
        startX: t.startX,
        startY: t.startY,
        endX: t.endX,
        endY: t.endY,
        width: t.width
      })
    ),
    ...(input.strings ?? []).map((s) =>
      createPcbStringRecord({
        id: deterministicHex16(`${seed}:str:${s.key}`),
        ticket: npt(),
        layerId: s.layerId,
        x: s.x,
        y: s.y,
        text: s.text,
        fontSize: s.fontSize ?? 45
      })
    )
  ];

  const schEntries: SerializedRecordEntry[] = [
    createDocHeadRecord({ docType: 'SCH_PAGE', client, uuid: sheetUuid }, 1),
    createSchCanvasRecord(1),
    createSchMetaRecord('Sheet1', schUuid, 2),
    ...input.components.flatMap((c) => createSchComponentRecords(c, seed, nst))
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
    JSON.stringify(
      {
        version: '4.1',
        rules: { checkFloatPin: true, checkDuplicateRefDes: true }
      },
      null,
      2
    ) + '\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(projDir, 'sch', 'Main', 'Main.evar'),
    JSON.stringify({ defaultVariant: 'Production', variants: [] }, null, 2) + '\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(projDir, `${input.projectName}.eprj3`),
    JSON.stringify(
      {
        docType: 'PROJECT',
        version: '4.1',
        meta: {
          projectName: input.projectName,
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
          minEdgeClearanceMil: 10,
          silkClearanceMil: 2
        },
        ...(input.supplyHints ? { supplyHints: input.supplyHints } : {})
      },
      null,
      2
    ) + '\n',
    'utf8'
  );

  return projDir;
}

function generateAllExamples(): void {
  const examplesRoot = path.resolve(process.cwd(), 'examples');
  fs.mkdirSync(examplesRoot, { recursive: true });

  // =========================================================================
  // CASE 1: AI-generated dirty MCU sensor board with 5 DRC violations +
  // real geometric obstacle (C1.1 VCC_3V3 pad) driving Rollback Guard!
  // =========================================================================
  writeExampleProject(examplesRoot, {
    folderName: 'case-1-dirty-drc-heal',
    projectName: 'case-1-dirty-drc-heal',
    boardWidthMil: 1500,
    boardHeightMil: 1100,
    components: [
      {
        designator: 'U1',
        uniqueId: 'gge101',
        value: 'AMS1117-3.3',
        name: 'AMS1117-3.3',
        lcscPart: 'C6186',
        manufacturerPart: 'AMS1117-3.3',
        packageName: 'SOT-223',
        x: 240,
        y: 260,
        schX: 100,
        schY: 200,
        silkX: 160,
        silkY: 360
      },
      {
        designator: 'R1',
        uniqueId: 'gge102',
        value: '4.7k',
        name: '0603WAF4701T5E',
        lcscPart: 'C23162',
        manufacturerPart: '0603WAF4701T5E',
        packageName: '0603',
        x: 560,
        y: 260,
        schX: 300,
        schY: 200,
        silkX: 525, // DEFECT 4 (SILK_OVER_PAD): sits directly on pad R1.1 (530, 260)
        silkY: 252
      },
      {
        designator: 'R2',
        uniqueId: 'gge103',
        value: '4.7k',
        name: '0603WAF4701T5E',
        lcscPart: 'C23162',
        manufacturerPart: '0603WAF4701T5E',
        packageName: '0603',
        x: 840,
        y: 260,
        schX: 460,
        schY: 200,
        silkX: 840,
        silkY: 340
      },
      {
        designator: 'R3',
        uniqueId: 'gge104',
        value: '10k',
        name: '0603WAF1002T5E',
        lcscPart: 'C25804',
        manufacturerPart: '0603WAF1002T5E',
        packageName: '0603',
        x: 1120,
        y: 260,
        schX: 620,
        schY: 200,
        silkX: 1120,
        silkY: 340
      },
      {
        designator: 'C1',
        uniqueId: 'gge105',
        value: '100nF',
        name: 'CC0603KRX7R9BB104',
        lcscPart: 'C14663',
        manufacturerPart: 'CC0603KRX7R9BB104',
        packageName: '0603',
        x: 450,
        y: 590,
        schX: 100,
        schY: 400,
        silkX: 420,
        silkY: 660
      },
      {
        designator: 'C2',
        uniqueId: 'gge106',
        value: '10uF',
        name: 'CL10A106KP8NNNC',
        lcscPart: 'C19702',
        manufacturerPart: 'CL10A106KP8NNNC',
        packageName: '0603',
        x: 1050,
        y: 590,
        schX: 260,
        schY: 400,
        silkX: 1020,
        silkY: 660
      },
      {
        designator: 'C3',
        uniqueId: 'gge107',
        value: '100nF',
        name: 'CC0603KRX7R9BB104',
        lcscPart: 'C14663',
        manufacturerPart: 'CC0603KRX7R9BB104',
        packageName: '0603',
        x: 680,
        y: 890,
        schX: 420,
        schY: 400,
        silkX: 650,
        silkY: 960
      },
      {
        designator: 'D1',
        uniqueId: 'gge108',
        value: 'SS14',
        name: 'SS14',
        lcscPart: 'C2480',
        manufacturerPart: 'SS14',
        packageName: 'SMA',
        x: 1180,
        y: 860,
        schX: 580,
        schY: 400,
        silkX: 1150,
        silkY: 940
      }
    ],
    pads: [
      // I2C_SDA pads (DEFECT 3: UNROUTED_NET between U1.1 and R1.1)
      { key: 'u1_sda', netName: 'I2C_SDA', layerId: 1, num: '1', centerX: 260, centerY: 260, width: 38, height: 44, componentRef: 'U1' },
      { key: 'r1_sda', netName: 'I2C_SDA', layerId: 1, num: '1', centerX: 530, centerY: 260, width: 36, height: 44, componentRef: 'R1' },
      // Clean routed I2C_SCL net
      { key: 'r2_scl', netName: 'I2C_SCL', layerId: 1, num: '1', centerX: 810, centerY: 260, width: 36, height: 44, componentRef: 'R2' },
      { key: 'r3_scl', netName: 'I2C_SCL', layerId: 1, num: '1', centerX: 1090, centerY: 260, width: 36, height: 44, componentRef: 'R3' },
      // Real geometric obstacle above SPI_MOSI: C1.1 (VCC_3V3) at (450, 572), height=36 => minY=554.
      // Initially SPI_MOSI at y=532 (top=537) has 17 mil clearance (clean).
      // Naive Iter 1 +18 mil shift moves SPI_MOSI to y=550 (top=555), colliding into C1.1 (clearance -1 mil) -> genuine Rollback Guard!
      { key: 'c1_vcc', netName: 'VCC_3V3', layerId: 1, num: '1', centerX: 450, centerY: 572, width: 44, height: 36, componentRef: 'C1' },
      { key: 'c2_vcc', netName: 'VCC_3V3', layerId: 1, num: '1', centerX: 1020, centerY: 572, width: 44, height: 36, componentRef: 'C2' },
      // C3.2 (GND) at (680, 892), height=44 => minY=870. UART_TX at y=862 (top=867) => clearance 3 mil < 6 mil (DEFECT 2)
      { key: 'c3_gnd', netName: 'GND', layerId: 1, num: '2', centerX: 680, centerY: 892, width: 44, height: 44, componentRef: 'C3' },
      { key: 'd1_gnd', netName: 'GND', layerId: 1, num: '2', centerX: 1180, centerY: 892, width: 44, height: 44, componentRef: 'D1' }
    ],
    tracks: [
      // Clean routed I2C_SCL
      { key: 'scl_clean', netName: 'I2C_SCL', layerId: 1, startX: 810, startY: 260, endX: 1090, endY: 260, width: 10 },
      // Clean routed VCC_3V3 between C1.1 and C2.1
      { key: 'vcc_clean', netName: 'VCC_3V3', layerId: 1, startX: 450, startY: 572, endX: 1020, endY: 572, width: 14 },
      // Clean routed GND between C3.2 and D1.2
      { key: 'gnd_clean', netName: 'GND', layerId: 1, startX: 680, startY: 892, endX: 1180, endY: 892, width: 14 },
      // DEFECT 1 (CLEARANCE Track-to-Track): SPI_CLK (y=520) vs SPI_MOSI (y=532), edge clearance = 2 mil < 6 mil
      { key: 'spi_clk', netName: 'SPI_CLK', layerId: 1, startX: 220, startY: 520, endX: 780, endY: 520, width: 10 },
      { key: 'spi_mosi', netName: 'SPI_MOSI', layerId: 1, startX: 220, startY: 532, endX: 780, endY: 532, width: 10 },
      // DEFECT 2 (CLEARANCE Track-to-Pad): UART_TX (y=862, top=867) vs C3.2 GND pad (minY=870) => 3 mil < 6 mil
      { key: 'uart_tx', netName: 'UART_TX', layerId: 1, startX: 300, startY: 862, endX: 900, endY: 862, width: 10 }
    ],
    strings: [
      // DEFECT 5 (SILK_OVER_PAD): standalone silk label overlapping R2.1 pad (810, 260)
      { key: 'tp_scl', layerId: 3, x: 802, y: 250, text: 'TP_SCL', fontSize: 40 }
    ]
  });

  // =========================================================================
  // CASE 2: SMT Cost-Down & Part Consolidation board (0 DRC errors, 12 parts:
  // 3 basic + 8 replaceable extended across 8 lines w/ 2 consolidations + 1 extended MCU)
  // =========================================================================
  writeExampleProject(examplesRoot, {
    folderName: 'case-2-smt-cost-down',
    projectName: 'case-2-smt-cost-down',
    boardWidthMil: 1800,
    boardHeightMil: 1200,
    components: [
      // Existing Basic parts (3 placements, 2 unique basic lines)
      {
        designator: 'R1',
        uniqueId: 'gge201',
        value: '10k',
        name: '0603WAF1002T5E',
        lcscPart: 'C25804',
        manufacturerPart: '0603WAF1002T5E',
        packageName: '0603',
        x: 200,
        y: 220,
        schX: 100,
        schY: 120,
        silkX: 180,
        silkY: 310
      },
      {
        designator: 'C1',
        uniqueId: 'gge202',
        value: '100nF',
        name: 'CC0603KRX7R9BB104',
        lcscPart: 'C14663',
        manufacturerPart: 'CC0603KRX7R9BB104',
        packageName: '0603',
        x: 420,
        y: 220,
        schX: 260,
        schY: 120,
        silkX: 400,
        silkY: 310
      },
      {
        designator: 'C4',
        uniqueId: 'gge203',
        value: '100nF',
        name: 'CC0603KRX7R9BB104',
        lcscPart: 'C14663',
        manufacturerPart: 'CC0603KRX7R9BB104',
        packageName: '0603',
        x: 640,
        y: 220,
        schX: 420,
        schY: 120,
        silkX: 620,
        silkY: 310
      },
      // 8 Extended parts (spanning 8 unique extended lines, including 2 consolidation opportunities!)
      {
        designator: 'R2',
        uniqueId: 'gge204',
        value: '10k',
        name: 'RC0603JR-0710KL',
        lcscPart: 'C980101', // Extended 10k 5% -> consolidates with R1 onto Basic C25804!
        manufacturerPart: 'RC0603JR-0710KL',
        packageName: '0603',
        x: 860,
        y: 220,
        schX: 580,
        schY: 120,
        silkX: 840,
        silkY: 310
      },
      {
        designator: 'R3',
        uniqueId: 'gge205',
        value: '300R',
        name: 'RC0603FR-07300RL',
        lcscPart: 'C980102', // Extended 300R -> merges w/ R4 onto Basic 330R C23138!
        manufacturerPart: 'RC0603FR-07300RL',
        packageName: '0603',
        x: 1080,
        y: 220,
        schX: 740,
        schY: 120,
        silkX: 1060,
        silkY: 310
      },
      {
        designator: 'R4',
        uniqueId: 'gge206',
        value: '330R',
        name: 'ERJ-3EKF3300V',
        lcscPart: 'C980103', // Extended 330R -> merges w/ R3 onto Basic 330R C23138!
        manufacturerPart: 'ERJ-3EKF3300V',
        packageName: '0603',
        x: 1300,
        y: 220,
        schX: 900,
        schY: 120,
        silkX: 1280,
        silkY: 310
      },
      {
        designator: 'R5',
        uniqueId: 'gge207',
        value: '4.7k',
        name: 'RC0402FR-074K7L',
        lcscPart: 'C980104', // Extended 0402 4.7k -> Basic C25900
        manufacturerPart: 'RC0402FR-074K7L',
        packageName: '0402',
        x: 200,
        y: 560,
        schX: 100,
        schY: 320,
        silkX: 180,
        silkY: 650
      },
      {
        designator: 'C2',
        uniqueId: 'gge208',
        value: '100nF',
        name: 'GRM155R71C104KA88D',
        lcscPart: 'C980105', // Extended 0402 100nF -> Basic C1525
        manufacturerPart: 'GRM155R71C104KA88D',
        packageName: '0402',
        x: 420,
        y: 560,
        schX: 260,
        schY: 320,
        silkX: 400,
        silkY: 650
      },
      {
        designator: 'C3',
        uniqueId: 'gge209',
        value: '10uF',
        name: 'GRM188R61A106ME69D',
        lcscPart: 'C980106', // Extended 0603 10uF -> Basic C19702
        manufacturerPart: 'GRM188R61A106ME69D',
        packageName: '0603',
        x: 640,
        y: 560,
        schX: 420,
        schY: 320,
        silkX: 620,
        silkY: 650
      },
      {
        designator: 'U1',
        uniqueId: 'gge210',
        value: 'LM1117-3.3',
        name: 'LM1117IMPX-3.3',
        lcscPart: 'C980201', // Extended LDO -> Basic AMS1117-3.3 C6186
        manufacturerPart: 'LM1117IMPX-3.3',
        packageName: 'SOT-223',
        x: 920,
        y: 560,
        schX: 580,
        schY: 320,
        silkX: 900,
        silkY: 670
      },
      {
        designator: 'Q1',
        uniqueId: 'gge211',
        value: 'AO3400',
        name: 'SI2302DS-T1-GE3',
        lcscPart: 'C980202', // Extended NMOS -> Basic AO3400A C20917
        manufacturerPart: 'SI2302DS-T1-GE3',
        packageName: 'SOT-23',
        x: 1200,
        y: 560,
        schX: 740,
        schY: 320,
        silkX: 1180,
        silkY: 650
      },
      // Irreplaceable Extended MCU (realistic design constraint)
      {
        designator: 'U2',
        uniqueId: 'gge212',
        value: 'ESP32-C3-MINI-1',
        name: 'ESP32-C3-MINI-1-N4',
        lcscPart: 'C2838502',
        manufacturerPart: 'ESP32-C3-MINI-1-N4',
        packageName: 'MODULE',
        x: 700,
        y: 900,
        schX: 420,
        schY: 520,
        silkX: 660,
        silkY: 1020
      }
    ],
    pads: [
      { key: 'u1_v33', netName: 'VCC_3V3', layerId: 1, num: '2', centerX: 920, centerY: 560, width: 44, height: 44, componentRef: 'U1' },
      { key: 'c3_v33', netName: 'VCC_3V3', layerId: 1, num: '1', centerX: 640, centerY: 560, width: 36, height: 44, componentRef: 'C3' },
      { key: 'u2_v33', netName: 'VCC_3V3', layerId: 1, num: '1', centerX: 640, centerY: 900, width: 44, height: 44, componentRef: 'U2' },
      { key: 'r1_pu', netName: 'EN_PU', layerId: 1, num: '1', centerX: 200, centerY: 220, width: 36, height: 44, componentRef: 'R1' },
      { key: 'c1_pu', netName: 'EN_PU', layerId: 1, num: '1', centerX: 420, centerY: 220, width: 36, height: 44, componentRef: 'C1' }
    ],
    tracks: [
      { key: 'v33_a', netName: 'VCC_3V3', layerId: 1, startX: 640, startY: 560, endX: 920, endY: 560, width: 16 },
      { key: 'v33_b', netName: 'VCC_3V3', layerId: 1, startX: 640, startY: 560, endX: 640, endY: 900, width: 16 },
      { key: 'en_pu', netName: 'EN_PU', layerId: 1, startX: 200, startY: 220, endX: 420, endY: 220, width: 10 }
    ]
  });

  // =========================================================================
  // CASE 3: Incremental change ("add status LED D_STAT + resistor R_STAT")
  // on an already clean, 100%-basic board -> zero regression on existing nets/parts!
  // =========================================================================
  writeExampleProject(examplesRoot, {
    folderName: 'case-3-incremental-no-regression',
    projectName: 'case-3-incremental-no-regression',
    boardWidthMil: 1500,
    boardHeightMil: 1000,
    components: [
      // Pre-verified clean baseline components (6 basic parts)
      {
        designator: 'U1',
        uniqueId: 'gge301',
        value: 'AMS1117-3.3',
        name: 'AMS1117-3.3',
        lcscPart: 'C6186',
        manufacturerPart: 'AMS1117-3.3',
        packageName: 'SOT-223',
        x: 240,
        y: 260,
        schX: 100,
        schY: 160,
        silkX: 200,
        silkY: 360
      },
      {
        designator: 'C1',
        uniqueId: 'gge302',
        value: '100nF',
        name: 'CC0603KRX7R9BB104',
        lcscPart: 'C14663',
        manufacturerPart: 'CC0603KRX7R9BB104',
        packageName: '0603',
        x: 480,
        y: 260,
        schX: 260,
        schY: 160,
        silkX: 460,
        silkY: 350
      },
      {
        designator: 'C2',
        uniqueId: 'gge303',
        value: '10uF',
        name: 'CL10A106KP8NNNC',
        lcscPart: 'C19702',
        manufacturerPart: 'CL10A106KP8NNNC',
        packageName: '0603',
        x: 720,
        y: 260,
        schX: 420,
        schY: 160,
        silkX: 700,
        silkY: 350
      },
      {
        designator: 'R1',
        uniqueId: 'gge304',
        value: '4.7k',
        name: '0603WAF4701T5E',
        lcscPart: 'C23162',
        manufacturerPart: '0603WAF4701T5E',
        packageName: '0603',
        x: 960,
        y: 260,
        schX: 580,
        schY: 160,
        silkX: 940,
        silkY: 350
      },
      {
        designator: 'R2',
        uniqueId: 'gge305',
        value: '4.7k',
        name: '0603WAF4701T5E',
        lcscPart: 'C23162',
        manufacturerPart: '0603WAF4701T5E',
        packageName: '0603',
        x: 1200,
        y: 260,
        schX: 740,
        schY: 160,
        silkX: 1180,
        silkY: 350
      },
      {
        designator: 'D1',
        uniqueId: 'gge306',
        value: 'SS14',
        name: 'SS14',
        lcscPart: 'C2480',
        manufacturerPart: 'SS14',
        packageName: 'SMA',
        x: 240,
        y: 660,
        schX: 100,
        schY: 360,
        silkX: 200,
        silkY: 750
      },
      // Incremental addition: Status LED + current-limiting resistor
      {
        designator: 'R_STAT',
        uniqueId: 'gge307',
        value: '330R',
        name: 'EXT_330R_LED_LIM',
        lcscPart: 'C980302', // Extended 330R -> should upgrade to Basic C23138
        manufacturerPart: 'RC0603FR-07330RL',
        packageName: '0603',
        x: 680,
        y: 660,
        schX: 340,
        schY: 360,
        silkX: 650,
        silkY: 750
      },
      {
        designator: 'D_STAT',
        uniqueId: 'gge308',
        value: 'LED-Green',
        name: 'EXT_STATUS_LED_G',
        lcscPart: 'C980301', // Extended 0603 Green LED -> should upgrade to Basic C72043
        manufacturerPart: 'LTST-C190KGKT',
        packageName: '0603',
        x: 1020,
        y: 660,
        schX: 520,
        schY: 360,
        silkX: 990, // Incremental defect: silkscreen overlaps D_STAT.1 pad at (990, 660)
        silkY: 652
      }
    ],
    pads: [
      // Pre-verified clean baseline nets
      { key: 'u1_v33', netName: 'VCC_3V3', layerId: 1, num: '2', centerX: 240, centerY: 260, width: 44, height: 44, componentRef: 'U1' },
      { key: 'c1_v33', netName: 'VCC_3V3', layerId: 1, num: '1', centerX: 480, centerY: 260, width: 36, height: 44, componentRef: 'C1' },
      { key: 'c2_v33', netName: 'VCC_3V3', layerId: 1, num: '1', centerX: 720, centerY: 260, width: 36, height: 44, componentRef: 'C2' },
      { key: 'r1_scl', netName: 'I2C_SCL', layerId: 1, num: '1', centerX: 960, centerY: 260, width: 36, height: 44, componentRef: 'R1' },
      { key: 'r2_scl', netName: 'I2C_SCL', layerId: 1, num: '1', centerX: 1200, centerY: 260, width: 36, height: 44, componentRef: 'R2' },
      // Incremental LED_DRV net (unrouted between R_STAT.2 and D_STAT.1)
      { key: 'rstat_drv', netName: 'LED_DRV', layerId: 1, num: '2', centerX: 710, centerY: 660, width: 36, height: 44, componentRef: 'R_STAT' },
      { key: 'dstat_drv', netName: 'LED_DRV', layerId: 1, num: '1', centerX: 990, centerY: 660, width: 36, height: 44, componentRef: 'D_STAT' }
    ],
    tracks: [
      // Pre-verified baseline tracks (must remain untouched!)
      { key: 'base_v33_1', netName: 'VCC_3V3', layerId: 1, startX: 240, startY: 260, endX: 480, endY: 260, width: 16 },
      { key: 'base_v33_2', netName: 'VCC_3V3', layerId: 1, startX: 480, startY: 260, endX: 720, endY: 260, width: 16 },
      { key: 'base_scl', netName: 'I2C_SCL', layerId: 1, startX: 960, startY: 260, endX: 1200, endY: 260, width: 10 }
    ]
  });

  // =========================================================================
  // CASE 4: Real-time Supply Chain & MOQ Landed-Cost Optimization
  // Contains: 1 out-of-stock part (stock=0), 1 high-MOQ 50pcs assassin LDO,
  // + extended high-MOQ passives/MOSFET (5-board prototype billing).
  // =========================================================================
  writeExampleProject(examplesRoot, {
    folderName: 'case-4-stock-moq-optimize',
    projectName: 'case-4-stock-moq-optimize',
    boardWidthMil: 1600,
    boardHeightMil: 1000,
    components: [
      // Existing healthy Basic parts
      {
        designator: 'R1',
        uniqueId: 'gge401',
        value: '10k',
        name: '0603WAF1002T5E',
        lcscPart: 'C25804',
        manufacturerPart: '0603WAF1002T5E',
        packageName: '0603',
        x: 200,
        y: 240,
        schX: 100,
        schY: 160,
        silkX: 180,
        silkY: 330
      },
      {
        designator: 'C1',
        uniqueId: 'gge402',
        value: '100nF',
        name: 'CC0603KRX7R9BB104',
        lcscPart: 'C14663',
        manufacturerPart: 'CC0603KRX7R9BB104',
        packageName: '0603',
        x: 460,
        y: 240,
        schX: 260,
        schY: 160,
        silkX: 440,
        silkY: 330
      },
      {
        designator: 'C3',
        uniqueId: 'gge403',
        value: '10uF',
        name: 'CL10A106KP8NNNC',
        lcscPart: 'C19702',
        manufacturerPart: 'CL10A106KP8NNNC',
        packageName: '0603',
        x: 720,
        y: 240,
        schX: 420,
        schY: 160,
        silkX: 700,
        silkY: 330
      },
      // DEFECT 1 (OUT_OF_STOCK): stock = 0 obsolete extended 0603 100nF cap
      {
        designator: 'C2',
        uniqueId: 'gge404',
        value: '100nF',
        name: 'OBSOLETE-C0603-100N',
        lcscPart: 'C980401',
        manufacturerPart: 'OBSOLETE-C0603-100N',
        packageName: '0603',
        x: 980,
        y: 240,
        schX: 580,
        schY: 160,
        silkX: 960,
        silkY: 330
      },
      // DEFECT 2 (HIGH_MOQ_ASSASSIN): 50pcs MOQ + 50 step + ¥20 fee = ¥44.00 for 5 boards!
      {
        designator: 'U1',
        uniqueId: 'gge405',
        value: 'LM1117-3.3',
        name: 'LM1117-3.3-HIGHMOQ',
        lcscPart: 'C980402',
        manufacturerPart: 'LM1117-3.3-HIGHMOQ',
        packageName: 'SOT-223',
        x: 260,
        y: 620,
        schX: 100,
        schY: 360,
        silkX: 220,
        silkY: 720
      },
      // DEFECT 3 (HIGH_MOQ + EXTENDED): 100pcs MOQ extended 0603 10k resistor -> merges w/ R1 onto C25804
      {
        designator: 'R2',
        uniqueId: 'gge406',
        value: '10k',
        name: 'RC0603-10K-MOQ100',
        lcscPart: 'C980403',
        manufacturerPart: 'RC0603-10K-MOQ100',
        packageName: '0603',
        x: 640,
        y: 620,
        schX: 300,
        schY: 360,
        silkX: 620,
        silkY: 710
      },
      // DEFECT 4 (EXTENDED): SOT-23 AO3400 extended MOSFET
      {
        designator: 'Q1',
        uniqueId: 'gge407',
        value: 'AO3400',
        name: 'AO3400-EXT-SOT23',
        lcscPart: 'C980404',
        manufacturerPart: 'AO3400-EXT-SOT23',
        packageName: 'SOT-23',
        x: 1000,
        y: 620,
        schX: 500,
        schY: 360,
        silkX: 980,
        silkY: 710
      }
    ],
    pads: [
      { key: 'u1_v33', netName: 'VCC_3V3', layerId: 1, num: '2', centerX: 260, centerY: 620, width: 44, height: 44, componentRef: 'U1' },
      { key: 'c3_v33', netName: 'VCC_3V3', layerId: 1, num: '1', centerX: 720, centerY: 240, width: 36, height: 44, componentRef: 'C3' },
      { key: 'c2_v33', netName: 'VCC_3V3', layerId: 1, num: '1', centerX: 980, centerY: 240, width: 36, height: 44, componentRef: 'C2' }
    ],
    tracks: [
      { key: 'v33_1', netName: 'VCC_3V3', layerId: 1, startX: 260, startY: 620, endX: 720, endY: 620, width: 16 },
      { key: 'v33_2', netName: 'VCC_3V3', layerId: 1, startX: 720, startY: 620, endX: 720, endY: 240, width: 16 },
      { key: 'v33_3', netName: 'VCC_3V3', layerId: 1, startX: 720, startY: 240, endX: 980, endY: 240, width: 16 }
    ],
    supplyHints: {
      C980401: {
        libraryType: 'extended',
        stock: 0,
        moq: 20,
        stepQty: 20,
        attritionQty: 5,
        priceTiers: [{ minQty: 1, unitPriceCny: 0.04 }],
        mfrPart: 'OBSOLETE-C0603-100N',
        package: '0603'
      },
      C980402: {
        libraryType: 'extended',
        stock: 8500,
        moq: 50,
        stepQty: 50,
        attritionQty: 0,
        priceTiers: [
          { minQty: 1, maxQty: 99, unitPriceCny: 0.48 },
          { minQty: 100, unitPriceCny: 0.35 }
        ],
        mfrPart: 'LM1117-3.3-HIGHMOQ',
        package: 'SOT-223'
      },
      C980403: {
        libraryType: 'extended',
        stock: 42000,
        moq: 100,
        stepQty: 100,
        attritionQty: 5,
        priceTiers: [{ minQty: 1, unitPriceCny: 0.02 }],
        mfrPart: 'RC0603-10K-MOQ100',
        package: '0603'
      },
      C980404: {
        libraryType: 'extended',
        stock: 15000,
        moq: 20,
        stepQty: 10,
        attritionQty: 0,
        priceTiers: [{ minQty: 1, unitPriceCny: 0.28 }],
        mfrPart: 'AO3400-EXT-SOT23',
        package: 'SOT-23'
      }
    }
  });

  console.log('Generated all 4 competition .eprj3 example cases under examples/.');
}

generateAllExamples();
