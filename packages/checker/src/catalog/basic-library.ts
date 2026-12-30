import type { BasicLibraryPart, BomItem, PartCategory, SmtCandidate } from '@jlc-smt-loop/core';

/**
 * Curated JLCPCB / 嘉立创 SMT Basic Library mapping table.
 * All C-numbers verified against JLCPCB / LCSC SMT catalog.
 */
export const JLC_BASIC_LIBRARY: BasicLibraryPart[] = [
  // --- 0402 Resistors (UNI-ROYAL ±1%) ---
  {
    lcscPart: 'C17168',
    mfrPart: '0402WGF0000TCE',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0402',
    value: '0R',
    normalizedValue: 0,
    tolerance: '1%',
    aliases: ['0', '0R', '0Ω', '0ohm'],
    unitPriceCny: 0.005,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C25092',
    mfrPart: '0402WGF220JTCE',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0402',
    value: '22R',
    normalizedValue: 22,
    tolerance: '1%',
    aliases: ['22', '22R', '22Ω'],
    unitPriceCny: 0.005,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C25076',
    mfrPart: '0402WGF1000TCE',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0402',
    value: '100R',
    normalizedValue: 100,
    tolerance: '1%',
    aliases: ['100', '100R', '100Ω'],
    unitPriceCny: 0.005,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C25104',
    mfrPart: '0402WGF3300TCE',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0402',
    value: '330R',
    normalizedValue: 330,
    tolerance: '1%',
    aliases: ['330', '330R', '330Ω'],
    unitPriceCny: 0.005,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C11702',
    mfrPart: '0402WGF1001TCE',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0402',
    value: '1k',
    normalizedValue: 1000,
    tolerance: '1%',
    aliases: ['1k', '1K', '1kΩ', '1000R'],
    unitPriceCny: 0.005,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C25879',
    mfrPart: '0402WGF2201TCE',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0402',
    value: '2.2k',
    normalizedValue: 2200,
    tolerance: '1%',
    aliases: ['2.2k', '2K2', '2.2K'],
    unitPriceCny: 0.005,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C25900',
    mfrPart: '0402WGF4701TCE',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0402',
    value: '4.7k',
    normalizedValue: 4700,
    tolerance: '1%',
    aliases: ['4.7k', '4K7', '4.7K'],
    unitPriceCny: 0.005,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C25905',
    mfrPart: '0402WGF5101TCE',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0402',
    value: '5.1k',
    normalizedValue: 5100,
    tolerance: '1%',
    aliases: ['5.1k', '5K1', '5.1K'],
    unitPriceCny: 0.005,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C25744',
    mfrPart: '0402WGF1002TCE',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0402',
    value: '10k',
    normalizedValue: 10000,
    tolerance: '1%',
    aliases: ['10k', '10K', '10kΩ'],
    unitPriceCny: 0.005,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C25792',
    mfrPart: '0402WGF4702TCE',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0402',
    value: '47k',
    normalizedValue: 47000,
    tolerance: '1%',
    aliases: ['47k', '47K'],
    unitPriceCny: 0.005,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C25741',
    mfrPart: '0402WGF1003TCE',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0402',
    value: '100k',
    normalizedValue: 100000,
    tolerance: '1%',
    aliases: ['100k', '100K'],
    unitPriceCny: 0.005,
    libraryType: 'basic'
  },

  // --- 0603 Resistors (UNI-ROYAL ±1%) ---
  {
    lcscPart: 'C21189',
    mfrPart: '0603WAF0000T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0603',
    value: '0R',
    normalizedValue: 0,
    tolerance: '1%',
    aliases: ['0', '0R', '0Ω'],
    unitPriceCny: 0.007,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C23345',
    mfrPart: '0603WAF220JT5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0603',
    value: '22R',
    normalizedValue: 22,
    tolerance: '1%',
    aliases: ['22', '22R', '22Ω'],
    unitPriceCny: 0.007,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C22775',
    mfrPart: '0603WAF1000T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0603',
    value: '100R',
    normalizedValue: 100,
    tolerance: '1%',
    aliases: ['100', '100R', '100Ω'],
    unitPriceCny: 0.007,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C23138',
    mfrPart: '0603WAF3300T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0603',
    value: '330R',
    normalizedValue: 330,
    tolerance: '1%',
    aliases: ['330', '330R', '330Ω'],
    unitPriceCny: 0.007,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C21190',
    mfrPart: '0603WAF1001T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0603',
    value: '1k',
    normalizedValue: 1000,
    tolerance: '1%',
    aliases: ['1k', '1K', '1kΩ'],
    unitPriceCny: 0.007,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C22975',
    mfrPart: '0603WAF2001T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0603',
    value: '2k',
    normalizedValue: 2000,
    tolerance: '1%',
    aliases: ['2k', '2K'],
    unitPriceCny: 0.007,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C4190',
    mfrPart: '0603WAF2201T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0603',
    value: '2.2k',
    normalizedValue: 2200,
    tolerance: '1%',
    aliases: ['2.2k', '2K2', '2.2K'],
    unitPriceCny: 0.007,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C23162',
    mfrPart: '0603WAF4701T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0603',
    value: '4.7k',
    normalizedValue: 4700,
    tolerance: '1%',
    aliases: ['4.7k', '4K7', '4.7K'],
    unitPriceCny: 0.007,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C23186',
    mfrPart: '0603WAF5101T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0603',
    value: '5.1k',
    normalizedValue: 5100,
    tolerance: '1%',
    aliases: ['5.1k', '5K1', '5.1K'],
    unitPriceCny: 0.007,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C25804',
    mfrPart: '0603WAF1002T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0603',
    value: '10k',
    normalizedValue: 10000,
    tolerance: '1%',
    aliases: ['10k', '10K', '10kΩ'],
    unitPriceCny: 0.007,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C25819',
    mfrPart: '0603WAF4702T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0603',
    value: '47k',
    normalizedValue: 47000,
    tolerance: '1%',
    aliases: ['47k', '47K'],
    unitPriceCny: 0.007,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C25803',
    mfrPart: '0603WAF1003T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0603',
    value: '100k',
    normalizedValue: 100000,
    tolerance: '1%',
    aliases: ['100k', '100K'],
    unitPriceCny: 0.007,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C22935',
    mfrPart: '0603WAF1004T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0603',
    value: '1M',
    normalizedValue: 1000000,
    tolerance: '1%',
    aliases: ['1M', '1MΩ'],
    unitPriceCny: 0.007,
    libraryType: 'basic'
  },

  // --- 0805 Resistors (UNI-ROYAL ±1%) ---
  {
    lcscPart: 'C17477',
    mfrPart: '0805W8F0000T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0805',
    value: '0R',
    normalizedValue: 0,
    tolerance: '1%',
    aliases: ['0R', '0Ω'],
    unitPriceCny: 0.012,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C17561',
    mfrPart: '0805W8F220JT5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0805',
    value: '22R',
    normalizedValue: 22,
    tolerance: '1%',
    aliases: ['22R', '22Ω'],
    unitPriceCny: 0.012,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C17408',
    mfrPart: '0805W8F1000T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0805',
    value: '100R',
    normalizedValue: 100,
    tolerance: '1%',
    aliases: ['100R', '100Ω'],
    unitPriceCny: 0.012,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C17630',
    mfrPart: '0805W8F3300T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0805',
    value: '330R',
    normalizedValue: 330,
    tolerance: '1%',
    aliases: ['330R', '330Ω'],
    unitPriceCny: 0.012,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C17513',
    mfrPart: '0805W8F1001T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0805',
    value: '1k',
    normalizedValue: 1000,
    tolerance: '1%',
    aliases: ['1k', '1K', '1kΩ'],
    unitPriceCny: 0.012,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C4310',
    mfrPart: '0805W8F1501T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0805',
    value: '1.5k',
    normalizedValue: 1500,
    tolerance: '1%',
    aliases: ['1.5k', '1K5', '1.5kΩ'],
    unitPriceCny: 0.012,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C17673',
    mfrPart: '0805W8F4701T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0805',
    value: '4.7k',
    normalizedValue: 4700,
    tolerance: '1%',
    aliases: ['4.7k', '4K7', '4.7kΩ'],
    unitPriceCny: 0.012,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C27834',
    mfrPart: '0805W8F5101T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0805',
    value: '5.1k',
    normalizedValue: 5100,
    tolerance: '1%',
    aliases: ['5.1k', '5K1', '5.1kΩ'],
    unitPriceCny: 0.012,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C17414',
    mfrPart: '0805W8F1002T5E',
    manufacturer: 'UNI-ROYAL',
    category: 'resistor',
    package: '0805',
    value: '10k',
    normalizedValue: 10000,
    tolerance: '1%',
    aliases: ['10k', '10K', '10kΩ'],
    unitPriceCny: 0.012,
    libraryType: 'basic'
  },

  // --- 0402 Capacitors (MLCC) ---
  {
    lcscPart: 'C1555',
    mfrPart: 'CL05C220JB5NNNC',
    manufacturer: 'Samsung',
    category: 'capacitor',
    package: '0402',
    value: '22pF',
    normalizedValue: 22,
    voltageRating: '50V',
    aliases: ['22pF', '22p'],
    unitPriceCny: 0.008,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C15195',
    mfrPart: 'CL05B103KB5NNNC',
    manufacturer: 'Samsung',
    category: 'capacitor',
    package: '0402',
    value: '10nF',
    normalizedValue: 10000,
    voltageRating: '50V',
    aliases: ['10nF', '0.01uF'],
    unitPriceCny: 0.008,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C1525',
    mfrPart: 'CL05B104KO5NNNC',
    manufacturer: 'Samsung',
    category: 'capacitor',
    package: '0402',
    value: '100nF',
    normalizedValue: 100000,
    voltageRating: '16V',
    aliases: ['100nF', '0.1uF', '104'],
    unitPriceCny: 0.008,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C52923',
    mfrPart: 'CL05A105KA5NQNC',
    manufacturer: 'Samsung',
    category: 'capacitor',
    package: '0402',
    value: '1uF',
    normalizedValue: 1000000,
    voltageRating: '25V',
    aliases: ['1uF', '1µF', '105'],
    unitPriceCny: 0.018,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C15525',
    mfrPart: 'CL05A106MP5NUNC',
    manufacturer: 'Samsung',
    category: 'capacitor',
    package: '0402',
    value: '10uF',
    normalizedValue: 10000000,
    voltageRating: '10V',
    aliases: ['10uF', '10µF', '106'],
    unitPriceCny: 0.045,
    libraryType: 'basic'
  },

  // --- 0603 Capacitors (MLCC) ---
  {
    lcscPart: 'C1653',
    mfrPart: 'CL10C220JB8NNNC',
    manufacturer: 'Samsung',
    category: 'capacitor',
    package: '0603',
    value: '22pF',
    normalizedValue: 22,
    voltageRating: '50V',
    aliases: ['22pF', '22p'],
    unitPriceCny: 0.01,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C1588',
    mfrPart: 'CL10B102KB8NNNC',
    manufacturer: 'Samsung',
    category: 'capacitor',
    package: '0603',
    value: '1nF',
    normalizedValue: 1000,
    voltageRating: '50V',
    aliases: ['1nF', '1000pF'],
    unitPriceCny: 0.01,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C57112',
    mfrPart: 'CL10B103KB8NNNC',
    manufacturer: 'Samsung',
    category: 'capacitor',
    package: '0603',
    value: '10nF',
    normalizedValue: 10000,
    voltageRating: '50V',
    aliases: ['10nF', '0.01uF'],
    unitPriceCny: 0.01,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C14663',
    mfrPart: 'CC0603KRX7R9BB104',
    manufacturer: 'YAGEO',
    category: 'capacitor',
    package: '0603',
    value: '100nF',
    normalizedValue: 100000,
    voltageRating: '50V',
    aliases: ['100nF', '0.1uF', '0.1µF', '104'],
    unitPriceCny: 0.012,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C15849',
    mfrPart: 'CL10A105KB8NNNC',
    manufacturer: 'Samsung',
    category: 'capacitor',
    package: '0603',
    value: '1uF',
    normalizedValue: 1000000,
    voltageRating: '50V',
    aliases: ['1uF', '1µF', '105'],
    unitPriceCny: 0.02,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C19702',
    mfrPart: 'CL10A106KP8NNNC',
    manufacturer: 'Samsung',
    category: 'capacitor',
    package: '0603',
    value: '10uF',
    normalizedValue: 10000000,
    voltageRating: '10V',
    aliases: ['10uF', '10µF', '106'],
    unitPriceCny: 0.04,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C59461',
    mfrPart: 'CL10A226MQ8NRNE',
    manufacturer: 'Samsung',
    category: 'capacitor',
    package: '0603',
    value: '22uF',
    normalizedValue: 22000000,
    voltageRating: '6.3V',
    aliases: ['22uF', '22µF', '226'],
    unitPriceCny: 0.07,
    libraryType: 'basic'
  },

  // --- 0805 Capacitors (MLCC) ---
  {
    lcscPart: 'C1798',
    mfrPart: 'CL21C200JBANNNC',
    manufacturer: 'Samsung',
    category: 'capacitor',
    package: '0805',
    value: '20pF',
    normalizedValue: 20,
    voltageRating: '50V',
    aliases: ['20pF', '20p'],
    unitPriceCny: 0.015,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C49678',
    mfrPart: 'CL21B104KBCNNNC',
    manufacturer: 'Samsung',
    category: 'capacitor',
    package: '0805',
    value: '100nF',
    normalizedValue: 100000,
    voltageRating: '50V',
    aliases: ['100nF', '0.1uF'],
    unitPriceCny: 0.018,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C28323',
    mfrPart: 'CL21B105KBFNNNE',
    manufacturer: 'Samsung',
    category: 'capacitor',
    package: '0805',
    value: '1uF',
    normalizedValue: 1000000,
    voltageRating: '50V',
    aliases: ['1uF', '1µF'],
    unitPriceCny: 0.03,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C15850',
    mfrPart: 'CL21A106KAYNNNE',
    manufacturer: 'Samsung',
    category: 'capacitor',
    package: '0805',
    value: '10uF',
    normalizedValue: 10000000,
    voltageRating: '25V',
    aliases: ['10uF', '10µF'],
    unitPriceCny: 0.06,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C45783',
    mfrPart: 'CL21A226MAQNNNE',
    manufacturer: 'Samsung',
    category: 'capacitor',
    package: '0805',
    value: '22uF',
    normalizedValue: 22000000,
    voltageRating: '25V',
    aliases: ['22uF', '22µF'],
    unitPriceCny: 0.11,
    libraryType: 'basic'
  },

  // --- Common LDOs ---
  {
    lcscPart: 'C6186',
    mfrPart: 'AMS1117-3.3',
    manufacturer: 'AMS',
    category: 'ldo',
    package: 'SOT-223',
    value: 'AMS1117-3.3',
    voltageRating: '3.3V',
    aliases: ['AMS1117-3.3', 'LM1117-3.3', 'LD1117-3.3', '1117-3.3', 'AMS1117-3V3'],
    unitPriceCny: 0.25,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C82942',
    mfrPart: 'ME6211C33M5G-N',
    manufacturer: 'Microne',
    category: 'ldo',
    package: 'SOT-23-5',
    value: 'ME6211C33M5G',
    voltageRating: '3.3V',
    aliases: ['ME6211C33M5G', 'ME6211C33M5G-N', 'ME6211-3.3', 'XC6206-3.3', 'RT9193-33GB', 'AP2112K-3.3'],
    unitPriceCny: 0.22,
    libraryType: 'basic'
  },

  // --- Common MOSFETs ---
  {
    lcscPart: 'C20917',
    mfrPart: 'AO3400A',
    manufacturer: 'Alpha & Omega',
    category: 'mosfet',
    package: 'SOT-23',
    value: 'AO3400A',
    voltageRating: '30V',
    aliases: ['AO3400', 'AO3400A', 'SI2302', 'NMOS-30V'],
    unitPriceCny: 0.12,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C8545',
    mfrPart: '2N7002',
    manufacturer: 'JSCJ',
    category: 'mosfet',
    package: 'SOT-23',
    value: '2N7002',
    voltageRating: '60V',
    aliases: ['2N7002', '2N7002K', '2N7002LT1G'],
    unitPriceCny: 0.06,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C10487',
    mfrPart: 'SI2301CDS-T1-GE3',
    manufacturer: 'Vishay/JSCJ',
    category: 'mosfet',
    package: 'SOT-23',
    value: 'SI2301',
    voltageRating: '20V',
    aliases: ['SI2301', 'AO3401', 'AO3401A', 'PMOS-20V'],
    unitPriceCny: 0.14,
    libraryType: 'basic'
  },

  // --- Common Diodes ---
  {
    lcscPart: 'C2480',
    mfrPart: 'SS14',
    manufacturer: 'MDD',
    category: 'diode',
    package: 'SMA',
    value: 'SS14',
    voltageRating: '40V',
    aliases: ['SS14', 'B140', '1N5819W', 'SCHOTTKY-40V-1A'],
    unitPriceCny: 0.08,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C22452',
    mfrPart: 'SS54',
    manufacturer: 'MDD',
    category: 'diode',
    package: 'SMA',
    value: 'SS54',
    voltageRating: '40V',
    aliases: ['SS54', 'SS34', 'B540', 'SCHOTTKY-40V-3A'],
    unitPriceCny: 0.14,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C2128',
    mfrPart: '1N4148WS',
    manufacturer: 'JSCJ',
    category: 'diode',
    package: 'SOD-323',
    value: '1N4148WS',
    voltageRating: '100V',
    aliases: ['1N4148', '1N4148WS', '1N4148W', 'BAV16WS'],
    unitPriceCny: 0.05,
    libraryType: 'basic'
  },

  // --- Common 0603 LEDs ---
  {
    lcscPart: 'C2286',
    mfrPart: 'KT-0603R',
    manufacturer: 'KENTO',
    category: 'led',
    package: '0603',
    value: 'LED-Red',
    color: 'red',
    aliases: ['LED-RED', 'RED', 'LED_RED', 'RED_LED', 'LED-R', '红灯'],
    unitPriceCny: 0.04,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C72043',
    mfrPart: '19-217/GHC-YR1S2/3T',
    manufacturer: 'Everlight',
    category: 'led',
    package: '0603',
    value: 'LED-Green',
    color: 'green',
    aliases: ['LED-GREEN', 'GREEN', 'LED_GREEN', 'GREEN_LED', 'LED-G', 'STATUS_LED', '绿灯'],
    unitPriceCny: 0.06,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C72041',
    mfrPart: '19-217/BHC-ZL1M2RY/3T',
    manufacturer: 'Everlight',
    category: 'led',
    package: '0603',
    value: 'LED-Blue',
    color: 'blue',
    aliases: ['LED-BLUE', 'BLUE', 'LED_BLUE', 'BLUE_LED', 'LED-B', '蓝灯'],
    unitPriceCny: 0.06,
    libraryType: 'basic'
  },
  {
    lcscPart: 'C2290',
    mfrPart: 'KT-0603W',
    manufacturer: 'KENTO',
    category: 'led',
    package: '0603',
    value: 'LED-White',
    color: 'white',
    aliases: ['LED-WHITE', 'WHITE', 'LED_WHITE', 'LED-W', '白灯'],
    unitPriceCny: 0.06,
    libraryType: 'basic'
  }
];

const BASIC_BY_LCSC = new Map<string, BasicLibraryPart>(
  JLC_BASIC_LIBRARY.map((p) => [p.lcscPart.toUpperCase(), p])
);

export function normalizePackage(pkg: string): string {
  const cleaned = pkg.toUpperCase().trim();
  if (/(^|[^0-9])0402([^0-9]|$)/.test(cleaned)) return '0402';
  if (/(^|[^0-9])0603([^0-9]|$)/.test(cleaned)) return '0603';
  if (/(^|[^0-9])0805([^0-9]|$)/.test(cleaned)) return '0805';
  if (cleaned.includes('SOT-223') || cleaned.includes('SOT223')) return 'SOT-223';
  if (cleaned.includes('SOT-23-5') || cleaned.includes('SOT23-5')) return 'SOT-23-5';
  if (cleaned.includes('SOT-23') || cleaned.includes('SOT23')) return 'SOT-23';
  if (cleaned.includes('SOD-323') || cleaned.includes('SOD323')) return 'SOD-323';
  if (cleaned.includes('SMA') || cleaned.includes('DO-214AC')) return 'SMA';
  return cleaned;
}

export function inferCategory(designator: string, value: string, name: string): PartCategory {
  const prefix = designator.replace(/[0-9_].*$/, '').toUpperCase();
  const text = `${value} ${name}`.toUpperCase();

  if (prefix === 'R' || prefix === 'RN') return 'resistor';
  if (prefix === 'C') return 'capacitor';
  if (prefix === 'LED' || (prefix === 'D' && text.includes('LED'))) return 'led';
  if (prefix === 'D' || prefix === 'VD') return 'diode';
  if (prefix === 'Q' || prefix === 'M') return 'mosfet';
  if (prefix === 'J' || prefix === 'P' || prefix === 'CN' || prefix === 'USB') return 'connector';
  if (
    text.includes('1117') ||
    text.includes('ME6211') ||
    text.includes('XC6206') ||
    text.includes('RT9193') ||
    text.includes('AP2112') ||
    text.includes('LDO')
  ) {
    return 'ldo';
  }
  if (prefix === 'U' || prefix === 'IC') return 'ic';
  return 'other';
}

export function parseResistanceOhms(valueStr: string): number | null {
  const cleaned = valueStr.replace(/Ω|OHM|OHMS/gi, '').trim().toUpperCase();
  // Match forms like 4K7, 2R2, 1M5
  const euroMatch = cleaned.match(/^(\d+)([RKM])(\d+)$/);
  if (euroMatch) {
    const whole = Number(euroMatch[1]);
    const frac = Number(`0.${euroMatch[3]}`);
    const mult = euroMatch[2] === 'K' ? 1e3 : euroMatch[2] === 'M' ? 1e6 : 1;
    return (whole + frac) * mult;
  }
  const stdMatch = cleaned.match(/^(\d+(?:\.\d+)?)\s*([RKM])?/);
  if (!stdMatch) return null;
  const num = Number(stdMatch[1]);
  const unit = stdMatch[2] ?? '';
  const mult = unit === 'K' ? 1e3 : unit === 'M' ? 1e6 : 1;
  return num * mult;
}

export function parseCapacitancePf(valueStr: string): number | null {
  const cleaned = valueStr.replace(/µ/g, 'u').trim();
  const m = cleaned.match(/^(\d+(?:\.\d+)?)\s*(p|n|u|m)?f?/i);
  if (!m) return null;
  const num = Number(m[1]);
  const unit = (m[2] ?? 'p').toLowerCase();
  if (unit === 'p') return num;
  if (unit === 'n') return num * 1e3;
  if (unit === 'u') return num * 1e6;
  if (unit === 'm') return num * 1e9;
  return null;
}

export function lookupBasicPartByLcsc(
  lcscPart: string,
  catalog: BasicLibraryPart[] = JLC_BASIC_LIBRARY
): BasicLibraryPart | undefined {
  const key = lcscPart.trim().toUpperCase();
  if (catalog === JLC_BASIC_LIBRARY) {
    return BASIC_BY_LCSC.get(key);
  }
  return catalog.find((p) => p.lcscPart.toUpperCase() === key);
}

export function searchBasicCatalog(
  query: {
    lcscPart?: string;
    category?: PartCategory;
    package?: string;
    value?: string;
    keyword?: string;
  },
  catalog: BasicLibraryPart[] = JLC_BASIC_LIBRARY
): BasicLibraryPart[] {
  const normPkg = query.package ? normalizePackage(query.package) : undefined;
  const kw = query.keyword?.trim().toUpperCase();

  return catalog.filter((part) => {
    if (query.lcscPart && part.lcscPart.toUpperCase() !== query.lcscPart.trim().toUpperCase()) {
      return false;
    }
    if (query.category && part.category !== query.category) {
      return false;
    }
    if (normPkg && normalizePackage(part.package) !== normPkg) {
      return false;
    }
    if (query.value) {
      if (part.category === 'resistor') {
        const target = parseResistanceOhms(query.value);
        if (target !== null && part.normalizedValue !== undefined) {
          const diffRatio =
            target === 0
              ? part.normalizedValue === 0
                ? 0
                : 1
              : Math.abs(part.normalizedValue - target) / target;
          if (diffRatio > 0.12) return false;
        }
      } else if (part.category === 'capacitor') {
        const target = parseCapacitancePf(query.value);
        if (target !== null && part.normalizedValue !== undefined) {
          const diffRatio = Math.abs(part.normalizedValue - target) / Math.max(1, target);
          if (diffRatio > 0.12) return false;
        }
      } else {
        const vUp = query.value.toUpperCase();
        const hit =
          part.value.toUpperCase().includes(vUp) ||
          part.mfrPart.toUpperCase().includes(vUp) ||
          part.aliases.some((a) => a.toUpperCase().includes(vUp));
        if (!hit) return false;
      }
    }
    if (kw) {
      const hay = `${part.lcscPart} ${part.mfrPart} ${part.value} ${part.package} ${part.aliases.join(' ')}`.toUpperCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });
}

/**
 * Finds ranked JLCPCB Basic Library replacement candidates for an extended BomItem.
 */
export function findBasicCandidates(
  item: Pick<BomItem, 'category' | 'package' | 'value' | 'manufacturerPart' | 'name' | 'lcscPart'>,
  feederFeePerExtendedCny: number,
  catalog: BasicLibraryPart[] = JLC_BASIC_LIBRARY
): SmtCandidate[] {
  const normPkg = normalizePackage(item.package);
  const candidates: SmtCandidate[] = [];

  const currentLcsc = item.lcscPart.trim().toUpperCase();

  for (const part of catalog) {
    if (part.lcscPart.toUpperCase() === currentLcsc) continue;
    if (part.category !== item.category) continue;
    if (normalizePackage(part.package) !== normPkg) continue;

    let score = 0;
    let reason = '';

    if (item.category === 'resistor') {
      const targetOhms = parseResistanceOhms(item.value);
      if (targetOhms !== null && part.normalizedValue !== undefined) {
        if (targetOhms === 0 && part.normalizedValue === 0) {
          score = 100;
          reason = `精确匹配 ${normPkg} 0Ω 基础库电阻`;
        } else if (targetOhms > 0) {
          const relDiff = Math.abs(part.normalizedValue - targetOhms) / targetOhms;
          if (relDiff < 0.005) {
            score = 100;
            reason = `精确匹配 ${normPkg} ${part.value} ±1% 基础库（替代扩展库 ${item.lcscPart}）`;
          } else if (relDiff <= 0.11) {
            score = Math.round(92 - relDiff * 100);
            reason = `E24 公差内近值归并（${item.value} -> ${part.value}，偏差 ${(relDiff * 100).toFixed(1)}%，免换料费）`;
          }
        }
      }
    } else if (item.category === 'capacitor') {
      const targetPf = parseCapacitancePf(item.value);
      if (targetPf !== null && part.normalizedValue !== undefined) {
        const relDiff = Math.abs(part.normalizedValue - targetPf) / Math.max(1, targetPf);
        if (relDiff < 0.005) {
          score = 100;
          reason = `精确匹配 ${normPkg} ${part.value} 基础库 MLCC`;
        }
      }
    } else {
      const hay = `${item.value} ${item.manufacturerPart} ${item.name}`.toUpperCase();
      const aliasHit = part.aliases.some((alias) => hay.includes(alias.toUpperCase()));
      const exactHit =
        hay.includes(part.mfrPart.toUpperCase()) || hay.includes(part.value.toUpperCase());
      if (exactHit) {
        score = 100;
        reason = `精确同型号基础库替代（${part.mfrPart} / ${part.package}）`;
      } else if (aliasHit) {
        score = 94;
        reason = `Pin-to-Pin 兼容基础库替代（${item.value} -> ${part.mfrPart} / ${part.package}）`;
      } else if (item.category === 'led' && part.color === 'green' && hay.includes('LED')) {
        score = 80;
        reason = `通用 0603 指示灯基础库替代（${part.mfrPart}）`;
      }
    }

    if (score >= 80) {
      candidates.push({
        lcscPart: part.lcscPart,
        mfrPart: part.mfrPart,
        value: part.value,
        package: part.package,
        unitPriceCny: part.unitPriceCny,
        feeDeltaCny: -feederFeePerExtendedCny,
        matchScore: score,
        reason
      });
    }
  }

  candidates.sort((a, b) => b.matchScore - a.matchScore || a.unitPriceCny - b.unitPriceCny);
  return candidates.slice(0, 3);
}
