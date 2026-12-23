import type { JurisdictionId, LoadInputUnit, ProposedLoadType } from '../types';
import type { LocalizedText } from './jurisdictions';

export type ZeroControlKind = 'none' | 'evems' | 'ems' | 'interlock';

export const LOAD_INPUT_UNITS: LoadInputUnit[] = ['A', 'kW', 'W', 'tons', 'BTU/h'];

export interface HeatPumpScreeningRow {
  tons: number;
  btuh: number;
  sampleMcaRange: string;
  suggestedScreeningAmps: number;
}

export const HEAT_PUMP_SCREENING_TABLE: readonly HeatPumpScreeningRow[] = [
  { tons: 0.75, btuh: 9_000, sampleMcaRange: '10', suggestedScreeningAmps: 15 },
  { tons: 1.0, btuh: 12_000, sampleMcaRange: '10', suggestedScreeningAmps: 15 },
  { tons: 1.5, btuh: 18_000, sampleMcaRange: '11–18', suggestedScreeningAmps: 20 },
  { tons: 2.0, btuh: 24_000, sampleMcaRange: '14.5–21.8', suggestedScreeningAmps: 25 },
  { tons: 2.5, btuh: 30_000, sampleMcaRange: '18–22', suggestedScreeningAmps: 25 },
  { tons: 3.0, btuh: 36_000, sampleMcaRange: '20–26.3', suggestedScreeningAmps: 30 },
  { tons: 3.5, btuh: 42_000, sampleMcaRange: '24.7–32.1', suggestedScreeningAmps: 35 },
  { tons: 4.0, btuh: 48_000, sampleMcaRange: '28–35.3', suggestedScreeningAmps: 40 },
  { tons: 5.0, btuh: 60_000, sampleMcaRange: '31–38.8', suggestedScreeningAmps: 40 }
];

export interface HeatingKitRow {
  kw: number;
  nominalAmps240V: number;
}

export const HEATING_KIT_TABLE: readonly HeatingKitRow[] = [
  { kw: 3, nominalAmps240V: 12.5 },
  { kw: 5, nominalAmps240V: 20.8 },
  { kw: 7.5, nominalAmps240V: 31.3 },
  { kw: 10, nominalAmps240V: 41.7 },
  { kw: 15, nominalAmps240V: 62.5 },
  { kw: 20, nominalAmps240V: 83.3 }
];

export interface EvChargingRow {
  level: LocalizedText;
  voltage: string;
  chargingCurrentAmps: number;
}

export const EV_CHARGER_TABLE: readonly EvChargingRow[] = [
  { level: { en: 'Level 1', fr: 'Niveau 1' }, voltage: '120 V', chargingCurrentAmps: 12 },
  { level: { en: 'Level 1', fr: 'Niveau 1' }, voltage: '120 V', chargingCurrentAmps: 16 },
  { level: { en: 'Level 2', fr: 'Niveau 2' }, voltage: '240 V', chargingCurrentAmps: 12 },
  { level: { en: 'Level 2', fr: 'Niveau 2' }, voltage: '240 V', chargingCurrentAmps: 16 },
  { level: { en: 'Level 2', fr: 'Niveau 2' }, voltage: '240 V', chargingCurrentAmps: 24 },
  { level: { en: 'Level 2', fr: 'Niveau 2' }, voltage: '240 V', chargingCurrentAmps: 32 },
  { level: { en: 'Level 2', fr: 'Niveau 2' }, voltage: '240 V', chargingCurrentAmps: 40 },
  { level: { en: 'Level 2', fr: 'Niveau 2' }, voltage: '240 V', chargingCurrentAmps: 48 },
  { level: { en: 'Level 2', fr: 'Niveau 2' }, voltage: '240 V', chargingCurrentAmps: 64 },
  { level: { en: 'Level 2', fr: 'Niveau 2' }, voltage: '240 V', chargingCurrentAmps: 80 }
];

export interface LoadSizingGuide {
  title: LocalizedText;
  intro: LocalizedText;
  headers: LocalizedText[];
  rows: Array<Array<string | LocalizedText>>;
  highlight?: LocalizedText;
  mcaReminder: LocalizedText;
}

export interface LoadTypePreset {
  id: ProposedLoadType;
  label: LocalizedText;
  /** Fallback device name used in summaries/PDFs when user leaves Manufacturer/Model blank. */
  defaultName: LocalizedText;
  /** Light-grey placeholder for the name / manufacturer & model field. */
  namePlaceholder: LocalizedText;
  /** Units offered for this device (always includes 'A'). */
  allowedUnits: LoadInputUnit[];
  /** Typical reference values displayed only as light-grey placeholders (never added to calculations). */
  typicalValues: Partial<Record<LoadInputUnit, string>>;
  /** Most natural input unit preselected when choosing this load type. */
  defaultInputUnit: LoadInputUnit;
  defaultDemandFactorPercent: number;
  continuous: boolean;
  isRemoval: boolean;
  /** Whether a compliant EVEMS / EMS / interlock checkbox can reduce service-calculation contribution to 0 A. */
  zeroControlKind: ZeroControlKind;
  inputPrompt: LocalizedText;
  ruleGuidance: LocalizedText;
  sizingGuide: LoadSizingGuide;
  defaultNote: (jurisdictionId: JurisdictionId) => LocalizedText;
  removalWarning?: LocalizedText;
}

export function isScreeningUnit(unit?: LoadInputUnit): boolean {
  return unit === 'tons' || unit === 'BTU/h';
}

export function formatUnitLabel(unit: LoadInputUnit, lang: 'en' | 'fr'): string {
  if (unit === 'tons') {
    return lang === 'fr' ? 'tonnes' : 'tons';
  }
  return unit;
}

/**
 * Estimates a conservative screening amperage from nominal cooling/heating capacity (tons or BTU/h)
 * using the LEEP SPARK heat pump screening table. Returns exact table tier values (e.g. 3 tons -> 30 A),
 * rounding up to the next tier for intermediate capacities. Always replace with nameplate MCA once known.
 */
export function estimateHeatPumpScreeningAmps(tons: number): number {
  if (!Number.isFinite(tons) || tons <= 0) {
    return 0;
  }
  for (const row of HEAT_PUMP_SCREENING_TABLE) {
    if (tons <= row.tons + 1e-6) {
      return row.suggestedScreeningAmps;
    }
  }
  // Above 5 tons: scale proportionally above the 5-ton (40 A) reference, rounded up to the nearest 5 A.
  return Math.ceil(((tons / 5) * 40) / 5) * 5;
}

export function convertLoadInputToAmps(value: number, unit: LoadInputUnit, voltage: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const sign = value < 0 ? -1 : 1;
  const absVal = Math.abs(value);
  const effectiveVoltage = Number.isFinite(voltage) && voltage > 0 ? voltage : 240;

  if (unit === 'tons') {
    return sign * estimateHeatPumpScreeningAmps(absVal);
  }
  if (unit === 'BTU/h') {
    return sign * estimateHeatPumpScreeningAmps(absVal / 12_000);
  }
  if (unit === 'kW') {
    return (value * 1000) / effectiveVoltage;
  }
  if (unit === 'W') {
    return value / effectiveVoltage;
  }
  return value;
}

export type ParsedLoadValue =
  | { status: 'empty' }
  | { status: 'invalid' }
  | { status: 'valid'; value: number; unit: LoadInputUnit; unitExplicit: boolean };

/**
 * Parses a proposed load input such as "25", "3 tons", "36,000 BTU/h", "5kW", "5,5 kW", "1500W", "32 A", or "-5kW".
 * Recognizes inline unit suffixes so users can enter whichever unit they know for the device.
 */
export function parseLoadValueText(
  raw: string,
  fallbackUnit: LoadInputUnit,
  allowedUnits?: LoadInputUnit[]
): ParsedLoadValue {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-' || trimmed === '+' || trimmed === '−' || trimmed === '.') {
    return { status: 'empty' };
  }
  let normalized = trimmed.replace(/−/g, '-');

  const match = normalized.match(
    /^([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:[.,]\d*)?|[+-]?[.,]\d+)\s*(kw|w|amps?|amp[èe]res?|a|tons?|tonnes?|btu\/?h|btu)?$/i
  );
  if (!match) {
    return { status: 'invalid' };
  }

  let numPart = match[1];
  // Distinguish thousands separators (e.g. "36,000") from French decimal commas (e.g. "2,5" or "5,5").
  if (/^[+-]?\d{1,3}(,\d{3})+$/.test(numPart)) {
    numPart = numPart.replace(/,/g, '');
  } else if (numPart.includes(',') && !numPart.includes('.')) {
    numPart = numPart.replace(',', '.');
  }

  const value = Number(numPart);
  if (!Number.isFinite(value)) {
    return { status: 'invalid' };
  }

  const suffix = match[2]?.toLowerCase();
  if (!suffix) {
    return { status: 'valid', value, unit: fallbackUnit, unitExplicit: false };
  }

  let detectedUnit: LoadInputUnit;
  if (suffix === 'kw') {
    detectedUnit = 'kW';
  } else if (suffix === 'w') {
    detectedUnit = 'W';
  } else if (suffix.startsWith('ton')) {
    detectedUnit = 'tons';
  } else if (suffix.startsWith('btu')) {
    detectedUnit = 'BTU/h';
  } else {
    detectedUnit = 'A';
  }

  if (allowedUnits && !allowedUnits.includes(detectedUnit)) {
    return { status: 'invalid' };
  }
  return { status: 'valid', value, unit: detectedUnit, unitExplicit: true };
}

export function formatTypicalPlaceholder(
  loadType: ProposedLoadType | undefined,
  unit: LoadInputUnit,
  lang: 'en' | 'fr'
): string {
  const preset = getLoadTypePreset(loadType);
  const sample = preset.typicalValues[unit] ?? preset.typicalValues[preset.defaultInputUnit] ?? '15';
  const unitLabel = formatUnitLabel(unit, lang);
  return lang === 'fr' ? `ex. ${sample} ${unitLabel}` : `e.g. ${sample} ${unitLabel}`;
}

export const DEFAULT_PROPOSED_LOAD_TYPE: ProposedLoadType = 'heat-pump';

export const REMOVAL_LOAD_TYPES: ReadonlySet<ProposedLoadType> = new Set([
  'removed-baseboards',
  'removed-other'
]);

export function isRemovalLoadType(loadType?: ProposedLoadType): boolean {
  return Boolean(loadType && REMOVAL_LOAD_TYPES.has(loadType));
}

/**
 * Returns whether the selected jurisdiction has verified general Energy Management System (EMS)
 * code provisions beyond EVSE-only EVEMS.
 * Ontario 2024 OESC Amendments explicitly expand Rules 8-106 10), 8-106 11), and 8-500 to general EMS.
 */
export function hasVerifiedGeneralEmsRule(jurisdictionId: JurisdictionId): boolean {
  return jurisdictionId === 'ON';
}

const REMOVAL_WARNING_TEXT: LocalizedText = {
  en: 'Deducted as a negative load credit (−A). Neither CSA C22.1 Rule 8-106 8), ESA Bulletin 8-3-16, nor TSBC IB-EL 2023-01 establishes an automatic deduction for removed nameplate loads — confirm acceptance with the AHJ, as removed equipment may not have run at 100% during the historical peak.',
  fr: 'Déduit comme crédit de charge négatif (−A). Ni la règle 8-106 8) du CCÉ, ni le bulletin ESA 8-3-16, ni TSBC IB-EL 2023-01 n’établissent de déduction automatique pour les charges retirées — confirmez auprès de l’AC, car l’équipement retiré n’était pas forcément à 100 % lors de la pointe historique.'
};

const ALWAYS_CONFIRM_MCA: LocalizedText = {
  en: 'Always return and update this entry with the exact nameplate MCA / rated current of the installed equipment before permit submission.',
  fr: 'Revenez toujours mettre à jour cette valeur avec le MCA ou le courant nominal exact de la plaque signalétique de l’appareil installé avant le permis.'
};

const HP_SIZING_GUIDE: LoadSizingGuide = {
  title: {
    en: 'Heat Pump Sizing Guide (MCA vs. Screening Capacity)',
    fr: 'Guide de dimensionnement de thermopompe (MCA c. présélection)'
  },
  intro: {
    en: 'Use the exact nameplate MCA (in A) whenever you know your heat pump model. When the device is not yet selected, enter nominal capacity in tons or BTU/h to apply the conservative suggested screening value (likely breaker size) below — for example, entering 3 tons converts to 30 A.',
    fr: 'Utilisez le MCA exact de la plaque signalétique (en A) dès que le modèle est connu. Si l’appareil n’est pas encore choisi, entrez la capacité nominale en tonnes ou BTU/h pour appliquer la valeur de présélection ci-dessous (calibre probable du disjoncteur) — par exemple, 3 tonnes donne 30 A.'
  },
  headers: [
    { en: 'Nominal capacity (tons)', fr: 'Capacité nominale (tonnes)' },
    { en: 'Capacity (BTU/h)', fr: 'Capacité (BTU/h)' },
    { en: 'Sample MCA range (A)', fr: 'Plage MCA type (A)' },
    { en: 'Suggested screening value (A)', fr: 'Valeur de présélection (A)' }
  ],
  rows: HEAT_PUMP_SCREENING_TABLE.map((row) => [
    row.tons % 1 === 0 ? row.tons.toFixed(1) : row.tons.toString(),
    row.btuh.toLocaleString('en-CA'),
    row.sampleMcaRange,
    row.suggestedScreeningAmps.toString()
  ]),
  mcaReminder: ALWAYS_CONFIRM_MCA
};

const HEATING_KIT_GUIDE = (kind: 'supplementary' | 'backup'): LoadSizingGuide => ({
  title:
    kind === 'supplementary'
      ? { en: 'Supplementary Electric Heat Kit Guide (kW → A @ 240 V)', fr: 'Guide des ensembles de chauffage d’appoint (kW → A à 240 V)' }
      : { en: 'Backup / Emergency Electric Heat Kit Guide (kW → A @ 240 V)', fr: 'Guide des ensembles de chauffage de secours (kW → A à 240 V)' },
  intro:
    kind === 'supplementary'
      ? {
          en: 'Supplementary duct/strip heating kits are typically rated in kW (commonly 5 kW–10 kW when unsure, depending on home heat loss). Enter kW (or W / A) and SPARK converts automatically to nominal current at 240 V.',
          fr: 'Les ensembles de chauffage d’appoint sont généralement indiqués en kW (souvent 5 kW à 10 kW en cas d’incertitude, selon les déperditions thermiques). Entrez les kW (ou W / A) pour convertir automatiquement en ampères à 240 V.'
        }
      : {
          en: 'Backup / emergency electric heating kits are typically rated in kW (commonly 10 kW–15 kW for full backup when unsure). If interlocked so backup heat cannot run simultaneously with the heat pump, Rule 8-106 2) applies.',
          fr: 'Les ensembles de chauffage de secours électrique sont généralement indiqués en kW (souvent 10 kW à 15 kW pour une relève complète en cas d’incertitude). En cas de verrouillage avec la thermopompe, la règle 8-106 2) s’applique.'
        },
  headers: [
    { en: 'Heating kit', fr: 'Ensemble chauffant' },
    { en: 'Nominal current (240 V)', fr: 'Courant nominal (240 V)' }
  ],
  rows: HEATING_KIT_TABLE.map((row) => [`${row.kw} kW`, `${row.nominalAmps240V.toFixed(1)} A`]),
  mcaReminder: ALWAYS_CONFIRM_MCA
});

const EV_SIZING_GUIDE: LoadSizingGuide = {
  title: {
    en: 'EV Charger (EVSE) Typical Charging Currents & EVEMS',
    fr: 'Courants de recharge typiques de borne VÉ et SGEVÉ'
  },
  intro: {
    en: 'Enter the continuous charging current of your EVSE in Amps (e.g. 32 A or 40 A for typical Level 2 home chargers).',
    fr: 'Entrez le courant de recharge continu de votre borne en ampères (ex. 32 A ou 40 A pour une borne résidentielle de niveau 2).'
  },
  headers: [
    { en: 'Level', fr: 'Niveau' },
    { en: 'Voltage', fr: 'Tension' },
    { en: 'Charging current', fr: 'Courant de recharge' }
  ],
  rows: EV_CHARGER_TABLE.map((row) => [row.level, row.voltage, `${row.chargingCurrentAmps} A`]),
  highlight: {
    en: 'EVEMS opportunity: Using a CSA-approved Electric Vehicle Energy Management System (EVEMS) under CEC/OESC Rule 8-106 11) & Rule 8-500 allows the EV charger load to contribute 0 A to the service calculation — check the EVEMS box below to model this and often avoid a panel upgrade.',
    fr: 'Potentiel SGEVÉ : l’utilisation d’un système de gestion de l’énergie pour véhicule électrique (SGEVÉ) conforme aux règles 8-106 11) et 8-500 permet une contribution de 0 A au calcul du service — cochez la case SGEVÉ ci-dessous pour le modéliser et souvent éviter une mise à niveau du panneau.'
  },
  mcaReminder: ALWAYS_CONFIRM_MCA
};

const BASEBOARD_SIZING_GUIDE = (isRemoval: boolean): LoadSizingGuide => ({
  title: isRemoval
    ? { en: 'Removed Electric Baseboard Wattage Guide (W → −A @ 240 V)', fr: 'Guide de puissance des plinthes retirées (W → −A à 240 V)' }
    : { en: 'Electric Baseboard Wattage Guide (W → A @ 240 V)', fr: 'Guide de puissance des plinthes électriques (W → A à 240 V)' },
  intro: isRemoval
    ? {
        en: 'Baseboards are typically labelled in Watts (W). Sum the wattage of all removed 240 V baseboards (or switch to kW or A) to convert automatically into a negative credit (−A).',
        fr: 'Les plinthes sont généralement étiquetées en watts (W). Additionnez la puissance de toutes les plinthes 240 V retirées (ou passez en kW / A) pour la conversion automatique en crédit négatif (−A).'
      }
    : {
        en: 'Baseboards are typically labelled in Watts (W). Enter the total wattage of added 240 V baseboards (or switch to kW or A) to convert automatically to Amps.',
        fr: 'Les plinthes sont généralement étiquetées en watts (W). Entrez la puissance totale des plinthes 240 V ajoutées (ou passez en kW / A) pour convertir automatiquement en ampères.'
      },
  headers: [
    { en: 'Total baseboard wattage', fr: 'Puissance totale des plinthes' },
    { en: 'Equivalent kW', fr: 'Équivalent kW' },
    { en: 'Current @ 240 V', fr: 'Courant à 240 V' }
  ],
  rows: [
    ['500 W', '0.5 kW', '2.1 A'],
    ['1,000 W', '1.0 kW', '4.2 A'],
    ['1,500 W', '1.5 kW', '6.3 A'],
    ['2,000 W', '2.0 kW', '8.3 A'],
    ['2,500 W', '2.5 kW', '10.4 A'],
    ['5,000 W', '5.0 kW', '20.8 A'],
    ['10,000 W', '10.0 kW', '41.7 A']
  ],
  mcaReminder: ALWAYS_CONFIRM_MCA
});

export const LOAD_TYPE_PRESETS: Record<ProposedLoadType, LoadTypePreset> = {
  'heat-pump': {
    id: 'heat-pump',
    label: {
      en: 'Heat Pump (Air-Source / Ground-Source)',
      fr: 'Thermopompe (air-air / géothermique)'
    },
    defaultName: {
      en: 'Heat pump',
      fr: 'Thermopompe'
    },
    namePlaceholder: {
      en: 'Manufacturer & model ID (optional)',
      fr: 'Fabricant et no de modèle (facultatif)'
    },
    allowedUnits: ['A', 'tons', 'BTU/h', 'kW', 'W'],
    typicalValues: { A: '25', tons: '3', 'BTU/h': '36000', kW: '6', W: '6000' },
    defaultInputUnit: 'A',
    defaultDemandFactorPercent: 100,
    continuous: true,
    isRemoval: false,
    zeroControlKind: 'ems',
    inputPrompt: {
      en: 'Enter nameplate MCA (A) if known, or capacity in tons / BTU/h for screening (e.g. 3 tons → 30 A)',
      fr: 'Entrez le MCA de la plaque (A) si connu, ou la capacité en tonnes / BTU/h pour présélection (ex. 3 tonnes → 30 A)'
    },
    ruleGuidance: {
      en: 'Heat pumps are taken at 100% demand factor (Section 62 electric heating demand factors do not apply). Always verify the installed unit’s nameplate MCA before permit submission; add supplementary or backup heat separately.',
      fr: 'Les thermopompes sont comptées à un facteur de demande de 100 % (la section 62 ne s’applique pas). Vérifiez toujours le MCA de la plaque signalétique de l’appareil installé avant le permis; ajoutez le chauffage d’appoint ou de secours séparément.'
    },
    sizingGuide: HP_SIZING_GUIDE,
    defaultNote: (jurisdictionId) =>
      jurisdictionId === 'ON'
        ? { en: 'Nameplate MCA — ESA 8-3-16 Sec. 7 (100%)', fr: 'MCA plaque — ESA 8-3-16 sect. 7 (100 %)' }
        : { en: 'Nameplate MCA — CEC 8-200 1)a)iii) (100%)', fr: 'MCA plaque — CCÉ 8-200 1)a)iii) (100 %)' }
  },

  'supplementary-heat': {
    id: 'supplementary-heat',
    label: {
      en: 'Supplementary Heat (runs with heat pump)',
      fr: 'Chauffage d’appoint (simultané avec thermopompe)'
    },
    defaultName: {
      en: 'Supplementary electric heat',
      fr: 'Chauffage électrique d’appoint'
    },
    namePlaceholder: {
      en: 'Heater kit model / description (optional)',
      fr: 'Modèle d’ensemble chauffant / description (facultatif)'
    },
    allowedUnits: ['kW', 'W', 'A'],
    typicalValues: { kW: '5', W: '5000', A: '20.8' },
    defaultInputUnit: 'kW',
    defaultDemandFactorPercent: 100,
    continuous: true,
    isRemoval: false,
    zeroControlKind: 'interlock',
    inputPrompt: {
      en: 'Enter duct / strip heater kit in kW (or W / A — e.g. 5 kW → 20.8 A @ 240 V)',
      fr: 'Entrez l’ensemble chauffant en kW (ou W / A — ex. 5 kW → 20,8 A à 240 V)'
    },
    ruleGuidance: {
      en: 'Electric furnaces and duct heaters use 100% (Rule 62-118). Confirm actual heater kit kW / nameplate MCA of the installed equipment. If interlocked so it cannot run with the heat pump, Rule 8-106 2) applies.',
      fr: 'Les fournaises et chauffe-conduits électriques sont à 100 % (règle 62-118). Confirmez les kW / le MCA de la plaque signalétique de l’appareil installé. Si verrouillé avec la thermopompe, la règle 8-106 2) s’applique.'
    },
    sizingGuide: HEATING_KIT_GUIDE('supplementary'),
    defaultNote: (jurisdictionId) =>
      jurisdictionId === 'ON'
        ? { en: 'Supplementary heat — ESA 8-3-16 Q8 / Sec. 62', fr: 'Chauffage d’appoint — ESA 8-3-16 Q8 / sect. 62' }
        : { en: 'Supplementary heat — CEC Rule 62-118', fr: 'Chauffage d’appoint — CCÉ règle 62-118' }
  },

  'backup-heat': {
    id: 'backup-heat',
    label: {
      en: 'Backup / Emergency Heat (auxiliary electric)',
      fr: 'Chauffage de secours / relève électrique'
    },
    defaultName: {
      en: 'Backup electric heat',
      fr: 'Chauffage électrique de secours'
    },
    namePlaceholder: {
      en: 'Backup furnace / kit model (optional)',
      fr: 'Modèle de fournaise / ensemble de secours (facultatif)'
    },
    allowedUnits: ['kW', 'W', 'A'],
    typicalValues: { kW: '10', W: '10000', A: '41.7' },
    defaultInputUnit: 'kW',
    defaultDemandFactorPercent: 100,
    continuous: true,
    isRemoval: false,
    zeroControlKind: 'interlock',
    inputPrompt: {
      en: 'Enter backup heater kit in kW (or W / A — e.g. 10 kW → 41.7 A @ 240 V)',
      fr: 'Entrez l’ensemble de secours en kW (ou W / A — ex. 10 kW → 41,7 A à 240 V)'
    },
    ruleGuidance: {
      en: 'Separate from supplementary heat: when interlocked so backup heat cannot run simultaneously with the heat pump (Rule 8-106 2)), include only the larger load and set the smaller to 0 A. Always confirm installed nameplate MCA / kW.',
      fr: 'Distinct du chauffage d’appoint : si un verrouillage empêche le fonctionnement simultané avec la thermopompe (règle 8-106 2)), ne comptez que la charge la plus élevée et mettez la plus petite à 0 A. Confirmez toujours les kW / le MCA de la plaque.'
    },
    sizingGuide: HEATING_KIT_GUIDE('backup'),
    defaultNote: (jurisdictionId) =>
      jurisdictionId === 'ON'
        ? { en: 'Backup heat — OESC 8-106 2) / Sec. 62', fr: 'Chauffage de secours — CSEO 8-106 2) / sect. 62' }
        : { en: 'Backup heat — CEC 8-106 2) / 62-118', fr: 'Chauffage de secours — CCÉ 8-106 2) / 62-118' }
  },

  'ev-charger': {
    id: 'ev-charger',
    label: {
      en: 'EV Charger (EVSE — Level 1 / Level 2)',
      fr: 'Borne de recharge VÉ (niveau 1 / niveau 2)'
    },
    defaultName: {
      en: 'EV Charger (EVSE)',
      fr: 'Borne de recharge VÉ'
    },
    namePlaceholder: {
      en: 'EVSE manufacturer & model (optional)',
      fr: 'Fabricant et modèle de borne (facultatif)'
    },
    allowedUnits: ['A', 'kW', 'W'],
    typicalValues: { A: '32', kW: '7.7', W: '7680' },
    defaultInputUnit: 'A',
    defaultDemandFactorPercent: 100,
    continuous: true,
    isRemoval: false,
    zeroControlKind: 'evems',
    inputPrompt: {
      en: 'Enter EVSE continuous charging current in A (e.g. 32 A, 40 A, 48 A) — consider EVEMS (0 A) below',
      fr: 'Entrez le courant de recharge continu en A (ex. 32 A, 40 A, 48 A) — envisagez un SGEVÉ (0 A) ci-dessous'
    },
    ruleGuidance: {
      en: '100% demand factor under Rule 8-200 1)a)vi). Highlight: an EVEMS / Energy Management System (Rule 8-106 11) & 8-500) can reduce the EVSE service-calculation load to 0 A and often avoid a panel upgrade. Always confirm charger nameplate current.',
      fr: 'Facteur de demande de 100 % selon la règle 8-200 1)a)vi). À retenir : un SGEVÉ / système de gestion de l’énergie (règles 8-106 11) et 8-500) peut réduire la charge calculée à 0 A et souvent éviter une mise à niveau du panneau. Confirmez toujours la plaque signalétique.'
    },
    sizingGuide: EV_SIZING_GUIDE,
    defaultNote: (jurisdictionId) =>
      jurisdictionId === 'ON'
        ? { en: 'OESC 8-200 1)a)vi) (0 A w/ EMS 8-106 11))', fr: 'CSEO 8-200 1)a)vi) (0 A avec SGE 8-106 11))' }
        : jurisdictionId === 'BC'
          ? { en: 'BCEC 8-200 1)a)vi) / TSBC IB-EL 2023-05', fr: 'Code C.-B. 8-200 1)a)vi) / TSBC IB-EL 2023-05' }
          : { en: 'CEC 8-200 1)a)vi) / 8-106 11) & 8-500', fr: 'CCÉ 8-200 1)a)vi) / 8-106 11) et 8-500' }
  },

  'removed-baseboards': {
    id: 'removed-baseboards',
    label: {
      en: 'Removed Electric Baseboards (Negative A Credit)',
      fr: 'Plinthes électriques retirées (crédit A négatifs)'
    },
    defaultName: {
      en: 'Removed electric baseboards',
      fr: 'Plinthes électriques retirées'
    },
    namePlaceholder: {
      en: 'Room(s) / baseboard description (optional)',
      fr: 'Pièce(s) / description des plinthes (facultatif)'
    },
    allowedUnits: ['W', 'kW', 'A'],
    typicalValues: { W: '5000', kW: '5', A: '20.8' },
    defaultInputUnit: 'W',
    defaultDemandFactorPercent: 100,
    continuous: false,
    isRemoval: true,
    zeroControlKind: 'none',
    inputPrompt: {
      en: 'Enter total removed baseboard wattage in W (or kW / A — e.g. 5000 W or 5 kW → −20.8 A)',
      fr: 'Entrez la puissance totale retirée en W (ou kW / A — ex. 5000 W ou 5 kW → −20,8 A)'
    },
    ruleGuidance: {
      en: 'Applied as a negative credit (−A). Confirm nameplate wattage of removed heaters and verify acceptable credit factor (e.g. 75% vs. 100% or 0%) with the AHJ.',
      fr: 'Appliqué comme crédit négatif (−A). Confirmez la puissance nominale des plinthes retirées et vérifiez le facteur de crédit accepté auprès de l’AC.'
    },
    sizingGuide: BASEBOARD_SIZING_GUIDE(true),
    defaultNote: () => ({
      en: 'Removed baseboards credit — confirm with AHJ',
      fr: 'Crédit plinthes retirées — confirmer auprès de l’AC'
    }),
    removalWarning: REMOVAL_WARNING_TEXT
  },

  'electric-space-heating': {
    id: 'electric-space-heating',
    label: {
      en: 'Electric Space Heating / Baseboards (Added)',
      fr: 'Chauffage électrique / plinthes (ajout)'
    },
    defaultName: {
      en: 'Electric baseboards / space heating',
      fr: 'Plinthes / chauffage électrique'
    },
    namePlaceholder: {
      en: 'Room(s) / heater model (optional)',
      fr: 'Pièce(s) / modèle d’appareil (facultatif)'
    },
    allowedUnits: ['W', 'kW', 'A'],
    typicalValues: { W: '1500', kW: '5', A: '20.8' },
    defaultInputUnit: 'W',
    defaultDemandFactorPercent: 100,
    continuous: true,
    isRemoval: false,
    zeroControlKind: 'ems',
    inputPrompt: {
      en: 'Enter total heater wattage in W (or kW / A — e.g. 1500 W → 6.3 A @ 240 V)',
      fr: 'Entrez la puissance totale en W (ou kW / A — ex. 1500 W → 6,3 A à 240 V)'
    },
    ruleGuidance: {
      en: 'CEC Rule 62-118 3): 100% of first 10 kW (41.7 A @ 240 V) plus 75% of balance with room thermostats. Electric furnaces, duct heaters, and thermal storage use 100%. Always verify nameplate wattage / MCA.',
      fr: 'Règle 62-118 3) du CCÉ : 100 % des premiers 10 kW (41,7 A à 240 V) plus 75 % du solde avec thermostats par pièce. Fournaises et chauffe-conduits : 100 %. Vérifiez toujours la plaque signalétique.'
    },
    sizingGuide: BASEBOARD_SIZING_GUIDE(false),
    defaultNote: () => ({
      en: 'CEC 8-200 1)a)iii) & Rule 62-118 3)',
      fr: 'CCÉ 8-200 1)a)iii) et règle 62-118 3)'
    })
  },

  'hot-tub-pool': {
    id: 'hot-tub-pool',
    label: {
      en: 'Hot Tub / Spa / Pool / Tankless Water Heater',
      fr: 'Spa / piscine / chauffe-eau instantané'
    },
    defaultName: {
      en: 'Hot tub / spa',
      fr: 'Spa / bain tourbillon'
    },
    namePlaceholder: {
      en: 'Equipment make & model (optional)',
      fr: 'Marque et modèle d’équipement (facultatif)'
    },
    allowedUnits: ['A', 'kW', 'W'],
    typicalValues: { A: '40', kW: '9.6', W: '9600' },
    defaultInputUnit: 'A',
    defaultDemandFactorPercent: 100,
    continuous: true,
    isRemoval: false,
    zeroControlKind: 'ems',
    inputPrompt: {
      en: 'Enter nameplate rating in A, kW, or W — 100% demand factor',
      fr: 'Entrez la valeur nominale en A, kW ou W — facteur de demande 100 %'
    },
    ruleGuidance: {
      en: 'Tankless water heaters, pools, hot tubs, spas, and steam units require a 100% demand factor under CEC Rule 8-200 1)a)v) (and ESA 8-3-16 Q3 / TSBC IB-EL 2023-01). Always confirm nameplate MCA / amps.',
      fr: 'Les chauffe-eau instantanés, piscines, spas et saunas exigent un facteur de demande de 100 % selon la règle 8-200 1)a)v) du CCÉ (ainsi que ESA 8-3-16 Q3 et TSBC IB-EL 2023-01). Confirmez toujours le MCA / ampérage nominal.'
    },
    sizingGuide: {
      title: { en: 'Hot Tub, Spa & Tankless Water Heater Guide', fr: 'Guide pour spa, piscine et chauffe-eau instantané' },
      intro: {
        en: 'Enter the nameplate current (A) or power (kW / W) at 100% demand factor (CEC Rule 8-200 1)a)v)).',
        fr: 'Entrez le courant nominal (A) ou la puissance (kW / W) à un facteur de demande de 100 % (règle 8-200 1)a)v)).'
      },
      headers: [
        { en: 'Typical equipment', fr: 'Équipement typique' },
        { en: 'Typical rating', fr: 'Puissance typique' },
        { en: 'Typical current', fr: 'Courant typique' }
      ],
      rows: [
        [{ en: 'Plug-in spa (120 V)', fr: 'Spa enfichable (120 V)' }, '1.5 kW', '12–15 A'],
        [{ en: 'Standard 240 V hot tub', fr: 'Spa standard 240 V' }, '7.7–9.6 kW', '32–40 A'],
        [{ en: 'Large 240 V spa / swim spa', fr: 'Grand spa / spa de nage 240 V' }, '9.6–12 kW', '40–50 A'],
        [{ en: 'Electric tankless water heater', fr: 'Chauffe-eau électrique instantané' }, '18–36 kW', '75–150 A']
      ],
      mcaReminder: ALWAYS_CONFIRM_MCA
    },
    defaultNote: () => ({
      en: 'CEC 8-200 1)a)v) (100%)',
      fr: 'CCÉ 8-200 1)a)v) (100 %)'
    })
  },

  'water-heater': {
    id: 'water-heater',
    label: {
      en: 'Electric Storage / Heat Pump Water Heater',
      fr: 'Chauffe-eau électrique à réservoir / thermopompe'
    },
    defaultName: {
      en: 'Electric water heater',
      fr: 'Chauffe-eau électrique'
    },
    namePlaceholder: {
      en: 'Tank / HPWH make & model (optional)',
      fr: 'Marque et modèle du chauffe-eau (facultatif)'
    },
    allowedUnits: ['W', 'kW', 'A'],
    typicalValues: { W: '4500', kW: '4.5', A: '18.8' },
    defaultInputUnit: 'W',
    defaultDemandFactorPercent: 100,
    continuous: false,
    isRemoval: false,
    zeroControlKind: 'ems',
    inputPrompt: {
      en: 'Enter element wattage in W (e.g. 3800 W or 4500 W) or nameplate MCA in A / kW — 100% default',
      fr: 'Entrez la puissance en W (ex. 3800 W ou 4500 W) ou le MCA en A / kW — 100 % par défaut'
    },
    ruleGuidance: {
      en: 'Defaults to 100% conservatively for Rule 8-106 8) additions. Rule 8-200 1)a)vii) permits 25% in full dwelling calculations with an electric range — confirm with the AHJ before reducing below 100%. Always confirm nameplate rating.',
      fr: 'Réglé à 100 % par défaut pour les ajouts selon 8-106 8). La règle 8-200 1)a)vii) prévoit 25 % dans un calcul complet avec cuisinière électrique — confirmez auprès de l’AC avant de réduire sous 100 %. Confirmez toujours la plaque.'
    },
    sizingGuide: {
      title: { en: 'Storage & Heat Pump Water Heater Guide', fr: 'Guide des chauffe-eau à réservoir et à thermopompe' },
      intro: {
        en: 'Electric storage tanks are labelled by element wattage (W) and heat pump water heaters list wattage or MCA. Enter W, kW, or A to convert to Amps.',
        fr: 'Les chauffe-eau électriques indiquent la puissance en watts (W) et les chauffe-eau à thermopompe indiquent les W ou le MCA. Entrez W, kW ou A pour convertir en ampères.'
      },
      headers: [
        { en: 'Water heater type', fr: 'Type de chauffe-eau' },
        { en: 'Typical wattage', fr: 'Puissance typique' },
        { en: 'Nominal current', fr: 'Courant nominal' }
      ],
      rows: [
        [{ en: '120 V plug-in HPWH', fr: 'Chauffe-eau thermopompe 120 V' }, '1,440 W', '12.0 A @ 120 V'],
        [{ en: '240 V storage tank (3 kW)', fr: 'Réservoir 240 V (3 kW)' }, '3,000 W', '12.5 A @ 240 V'],
        [{ en: '240 V storage / hybrid (3.8 kW)', fr: 'Réservoir / hybride 240 V (3,8 kW)' }, '3,800 W', '15.8 A @ 240 V'],
        [{ en: '240 V storage / hybrid (4.5 kW)', fr: 'Réservoir / hybride 240 V (4,5 kW)' }, '4,500 W', '18.8 A @ 240 V']
      ],
      mcaReminder: ALWAYS_CONFIRM_MCA
    },
    defaultNote: () => ({
      en: 'CEC 8-200 1)a)vii) — 100% default (confirm 25% w/ AHJ)',
      fr: 'CCÉ 8-200 1)a)vii) — 100 % défaut (confirmer 25 % AC)'
    })
  },

  'electric-range': {
    id: 'electric-range',
    label: {
      en: 'Electric Range / Induction Stove',
      fr: 'Cuisinière électrique / induction'
    },
    defaultName: {
      en: 'Electric range',
      fr: 'Cuisinière électrique'
    },
    namePlaceholder: {
      en: 'Range / cooktop make & model (optional)',
      fr: 'Marque et modèle de cuisinière (facultatif)'
    },
    allowedUnits: ['kW', 'W', 'A'],
    typicalValues: { kW: '6', W: '6000', A: '25' },
    defaultInputUnit: 'kW',
    defaultDemandFactorPercent: 100,
    continuous: false,
    isRemoval: false,
    zeroControlKind: 'ems',
    inputPrompt: {
      en: 'Rule 8-200 1)a)iv): enter 6 kW (25 A @ 240 V) for ≤12 kW range + 40% of rating over 12 kW',
      fr: 'Règle 8-200 1)a)iv) : entrez 6 kW (25 A à 240 V) pour ≤ 12 kW + 40 % au-delà de 12 kW'
    },
    ruleGuidance: {
      en: 'CEC Rule 8-200 1)a)iv) calculates a single residential range ≤12 kW at 6 kW (25.0 A @ 240 V), plus 40% of any rating exceeding 12 kW. Confirm nameplate kW before permit submission.',
      fr: 'La règle 8-200 1)a)iv) calcule une cuisinière résidentielle ≤ 12 kW à 6 kW (25,0 A à 240 V), plus 40 % de la puissance au-delà de 12 kW. Confirmez la puissance nominale en kW avant le permis.'
    },
    sizingGuide: {
      title: { en: 'Electric Range Demand Guide (CEC Rule 8-200 1)a)iv))', fr: 'Guide de demande pour cuisinière électrique (règle 8-200 1)a)iv))' },
      intro: {
        en: 'Enter the Rule 8-200 1)a)iv) calculated demand in kW (or W / A) at 100% demand factor.',
        fr: 'Entrez la demande calculée selon la règle 8-200 1)a)iv) en kW (ou W / A) à un facteur de demande de 100 %.'
      },
      headers: [
        { en: 'Range nameplate rating', fr: 'Puissance nominale' },
        { en: 'CEC 8-200 demand (kW)', fr: 'Demande CCÉ 8-200 (kW)' },
        { en: 'Equivalent @ 240 V', fr: 'Équivalent à 240 V' }
      ],
      rows: [
        [{ en: 'Up to 12 kW (standard 30" / induction)', fr: 'Jusqu’à 12 kW (standard / induction)' }, '6.0 kW', '25.0 A'],
        ['14 kW', '6.8 kW', '28.3 A'],
        ['16 kW', '7.6 kW', '31.7 A']
      ],
      mcaReminder: ALWAYS_CONFIRM_MCA
    },
    defaultNote: () => ({
      en: 'CEC 8-200 1)a)iv) (6 kW ≤12 kW + 40% excess)',
      fr: 'CCÉ 8-200 1)a)iv) (6 kW ≤ 12 kW + 40 % excédent)'
    })
  },

  'dryer-appliance': {
    id: 'dryer-appliance',
    label: {
      en: 'Electric Clothes Dryer / Other Appliance (>1,500 W)',
      fr: 'Sécheuse électrique / autre appareil (> 1 500 W)'
    },
    defaultName: {
      en: 'Electric clothes dryer',
      fr: 'Sécheuse électrique'
    },
    namePlaceholder: {
      en: 'Appliance make & model (optional)',
      fr: 'Marque et modèle d’appareil (facultatif)'
    },
    allowedUnits: ['W', 'kW', 'A'],
    typicalValues: { W: '5000', kW: '5', A: '20.8' },
    defaultInputUnit: 'W',
    defaultDemandFactorPercent: 100,
    continuous: false,
    isRemoval: false,
    zeroControlKind: 'ems',
    inputPrompt: {
      en: 'Enter nameplate wattage in W (e.g. 5000 W dryer) or kW / A — confirm 25% vs. 100% with AHJ',
      fr: 'Entrez la puissance en W (ex. sécheuse 5000 W) ou kW / A — confirmer 25 % c. 100 % auprès de l’AC'
    },
    ruleGuidance: {
      en: 'Defaults conservatively to 100% for historical-demand additions. Full Rule 8-200 1)a)vii) calculations use 25% for loads >1,500 W when an electric range is present — confirm with AHJ and verify nameplate rating.',
      fr: 'Réglé prudemment à 100 % par défaut pour un ajout sur demande historique. La règle 8-200 1)a)vii) prévoit 25 % (> 1 500 W) avec cuisinière électrique — confirmez auprès de l’AC et vérifiez la plaque.'
    },
    sizingGuide: {
      title: { en: 'Clothes Dryer & Large Appliance Guide', fr: 'Guide pour sécheuse et gros appareils' },
      intro: {
        en: 'Enter nameplate wattage (W), kW, or Amps. Heat-pump clothes dryers draw significantly less power than conventional resistance dryers.',
        fr: 'Entrez la puissance nominale en W, kW ou ampères. Les sécheuses à thermopompe consomment beaucoup moins que les modèles à résistance.'
      },
      headers: [
        { en: 'Appliance type', fr: 'Type d’appareil' },
        { en: 'Typical rating', fr: 'Puissance typique' },
        { en: 'Nominal current', fr: 'Courant nominal' }
      ],
      rows: [
        [{ en: 'Heat-pump clothes dryer (120 V / 240 V)', fr: 'Sécheuse à thermopompe (120 V / 240 V)' }, '1,000–1,800 W', '4.2–15 A'],
        [{ en: 'Conventional electric dryer (240 V)', fr: 'Sécheuse électrique classique (240 V)' }, '4,500–5,400 W', '18.8–22.5 A']
      ],
      mcaReminder: ALWAYS_CONFIRM_MCA
    },
    defaultNote: () => ({
      en: 'CEC 8-200 1)a)vii) — confirm 25% vs. 100% w/ AHJ',
      fr: 'CCÉ 8-200 1)a)vii) — confirmer 25 % c. 100 % AC'
    })
  },

  'air-conditioner': {
    id: 'air-conditioner',
    label: {
      en: 'Air Conditioner (Cooling Only)',
      fr: 'Climatiseur (refroidissement seulement)'
    },
    defaultName: {
      en: 'Air conditioner',
      fr: 'Climatiseur'
    },
    namePlaceholder: {
      en: 'AC manufacturer & model ID (optional)',
      fr: 'Fabricant et no de modèle du climatiseur (facultatif)'
    },
    allowedUnits: ['A', 'tons', 'BTU/h', 'kW', 'W'],
    typicalValues: { A: '18', tons: '2.5', 'BTU/h': '30000', kW: '4.3', W: '4320' },
    defaultInputUnit: 'A',
    defaultDemandFactorPercent: 100,
    continuous: true,
    isRemoval: false,
    zeroControlKind: 'interlock',
    inputPrompt: {
      en: 'Enter nameplate MCA (A) if known, or cooling capacity in tons / BTU/h for screening',
      fr: 'Entrez le MCA de la plaque (A) si connu, ou la capacité en tonnes / BTU/h pour présélection'
    },
    ruleGuidance: {
      en: 'Air conditioning is calculated at 100% demand factor (Rule 8-200 1)a)iii)). Under Rule 8-106 3), where non-coincident with electric space heating, only the larger load need be used. Always verify nameplate MCA.',
      fr: 'La climatisation est calculée à 100 % (règle 8-200 1)a)iii)). Selon la règle 8-106 3), lorsqu’elle ne fonctionne pas simultanément avec le chauffage électrique, seule la charge la plus élevée compte. Vérifiez toujours le MCA.'
    },
    sizingGuide: {
      ...HP_SIZING_GUIDE,
      title: {
        en: 'Air Conditioner Sizing Guide (MCA vs. Screening Capacity)',
        fr: 'Guide de dimensionnement de climatiseur (MCA c. présélection)'
      }
    },
    defaultNote: () => ({
      en: 'Nameplate MCA — CEC 8-200 1)a)iii) & 8-106 3)',
      fr: 'MCA plaque — CCÉ 8-200 1)a)iii) et 8-106 3)'
    })
  },

  'removed-other': {
    id: 'removed-other',
    label: {
      en: 'Other Removed Existing Load (Negative A Credit)',
      fr: 'Autre charge existante retirée (crédit A négatifs)'
    },
    defaultName: {
      en: 'Removed existing load',
      fr: 'Charge existante retirée'
    },
    namePlaceholder: {
      en: 'Removed equipment description (optional)',
      fr: 'Description de l’équipement retiré (facultatif)'
    },
    allowedUnits: ['W', 'kW', 'A'],
    typicalValues: { W: '3000', kW: '3', A: '12.5' },
    defaultInputUnit: 'W',
    defaultDemandFactorPercent: 100,
    continuous: false,
    isRemoval: true,
    zeroControlKind: 'none',
    inputPrompt: {
      en: 'Enter removed equipment rating in W, kW, or A (deducted as −A credit; confirm with AHJ)',
      fr: 'Entrez la valeur retirée en W, kW ou A (déduite en crédit −A; confirmer auprès de l’AC)'
    },
    ruleGuidance: {
      en: 'Applied as a negative credit (−A). Confirm nameplate rating and obtain explicit AHJ acceptance before deducting removed equipment from historical 12-month demand.',
      fr: 'Appliqué comme crédit négatif (−A). Confirmez la plaque signalétique et obtenez l’approbation explicite de l’AC avant de déduire un équipement retiré de la demande historique.'
    },
    sizingGuide: {
      title: { en: 'Removed Existing Load Reference', fr: 'Référence des charges existantes retirées' },
      intro: {
        en: 'Enter the removed appliance rating in W, kW, or A. Conversions use the selected panel voltage (e.g. 240 V).',
        fr: 'Entrez la valeur de l’appareil retiré en W, kW ou A. Les conversions utilisent la tension sélectionnée du panneau (ex. 240 V).'
      },
      headers: [
        { en: 'Removed equipment', fr: 'Équipement retiré' },
        { en: 'Typical rating', fr: 'Puissance typique' },
        { en: 'Credit @ 240 V', fr: 'Crédit à 240 V' }
      ],
      rows: [
        [{ en: 'Electric storage water heater', fr: 'Chauffe-eau électrique à réservoir' }, '3,000–4,500 W', '−12.5 to −18.8 A'],
        [{ en: 'Baseboard heating zone', fr: 'Zone de plinthes électriques' }, '1,500–5,000 W', '−6.3 to −20.8 A'],
        [{ en: 'Central air conditioner', fr: 'Climatiseur central' }, '15–30 A (MCA)', '−15.0 to −30.0 A']
      ],
      mcaReminder: ALWAYS_CONFIRM_MCA
    },
    defaultNote: () => ({
      en: 'Removed load credit — confirm with AHJ',
      fr: 'Crédit charge retirée — confirmer auprès de l’AC'
    }),
    removalWarning: REMOVAL_WARNING_TEXT
  },

  custom: {
    id: 'custom',
    label: {
      en: 'Other / Custom Electrical Load',
      fr: 'Autre / charge électrique personnalisée'
    },
    defaultName: {
      en: 'Proposed load',
      fr: 'Charge proposée'
    },
    namePlaceholder: {
      en: 'Equipment name / manufacturer & model (optional)',
      fr: 'Nom / fabricant et modèle de l’appareil (facultatif)'
    },
    allowedUnits: ['A', 'kW', 'W'],
    typicalValues: { A: '15', kW: '3.6', W: '3600' },
    defaultInputUnit: 'A',
    defaultDemandFactorPercent: 100,
    continuous: false,
    isRemoval: false,
    zeroControlKind: 'ems',
    inputPrompt: {
      en: 'Enter load rating in A, kW, or W (negative value for a removal credit), demand factor %, and CEC note',
      fr: 'Entrez la charge en A, kW ou W (valeur négative pour crédit de retrait), facteur % et note CCÉ'
    },
    ruleGuidance: {
      en: 'Apply the applicable CSA C22.1 Section 8 / Section 62 demand factor and confirm nameplate MCA / current with your local Authority Having Jurisdiction.',
      fr: 'Appliquez le facteur de demande applicable de la section 8 ou 62 du CCÉ et confirmez le MCA / courant nominal auprès de l’autorité compétente locale.'
    },
    sizingGuide: {
      title: { en: 'Custom Load Unit Conversion Reference', fr: 'Référence de conversion d’unités (charge personnalisée)' },
      intro: {
        en: 'Enter whichever value is listed on the equipment nameplate: Amps (A), kilowatts (kW), or Watts (W).',
        fr: 'Entrez la valeur indiquée sur la plaque signalétique : ampères (A), kilowatts (kW) ou watts (W).'
      },
      headers: [
        { en: 'Input unit', fr: 'Unité saisie' },
        { en: 'Conversion formula', fr: 'Formule de conversion' },
        { en: 'Example @ 240 V', fr: 'Exemple à 240 V' }
      ],
      rows: [
        ['A', { en: 'Used directly', fr: 'Utilisé directement' }, '20 A → 20.0 A'],
        ['kW', 'A = (kW × 1,000) ÷ V', '5 kW → 20.8 A'],
        ['W', 'A = W ÷ V', '3,600 W → 15.0 A']
      ],
      mcaReminder: ALWAYS_CONFIRM_MCA
    },
    defaultNote: () => ({
      en: 'Confirm CEC demand factor',
      fr: 'Confirmer le facteur de demande du CCÉ'
    })
  }
};

export const LOAD_TYPE_ORDER: ProposedLoadType[] = [
  'heat-pump',
  'supplementary-heat',
  'backup-heat',
  'ev-charger',
  'removed-baseboards',
  'electric-space-heating',
  'hot-tub-pool',
  'water-heater',
  'electric-range',
  'dryer-appliance',
  'air-conditioner',
  'removed-other',
  'custom'
];

export function getLoadTypePreset(loadType?: ProposedLoadType): LoadTypePreset {
  if (loadType && loadType in LOAD_TYPE_PRESETS) {
    return LOAD_TYPE_PRESETS[loadType];
  }
  return LOAD_TYPE_PRESETS.custom;
}

/**
 * Returns the localized checkbox label and PDF code note for zero-contribution load controls
 * (EVEMS, Ontario OESC general EMS, AHJ-verified EMS, or Rule 8-106 2)/3) interlock).
 */
export function getZeroControlCopy(
  loadType: ProposedLoadType | undefined,
  jurisdictionId: JurisdictionId
): { checkboxLabel: LocalizedText; pdfNote: LocalizedText; requiresAhjConfirmation: boolean } | null {
  const preset = getLoadTypePreset(loadType);
  if (preset.zeroControlKind === 'none') {
    return null;
  }

  if (preset.zeroControlKind === 'evems') {
    if (jurisdictionId === 'ON') {
      return {
        checkboxLabel: {
          en: 'Controlled by EVEMS / Energy Management System (OESC Rule 8-106 11) & 8-500 — contributes 0 A)',
          fr: 'Contrôlée par un SGEVÉ / système de gestion de l’énergie (CSEO règles 8-106 11) et 8-500 — contribue 0 A)'
        },
        pdfNote: {
          en: 'EVEMS/EMS (OESC 8-106 11)/8-500)',
          fr: 'SGEVÉ/SGE (CSEO 8-106 11)/8-500)'
        },
        requiresAhjConfirmation: false
      };
    }
    if (jurisdictionId === 'BC') {
      return {
        checkboxLabel: {
          en: 'Controlled by EVEMS (Rule 8-106 11), 8-500 & TSBC IB-EL 2023-05 — contributes 0 A)',
          fr: 'Contrôlée par SGEVÉ (règle 8-106 11), 8-500 et TSBC IB-EL 2023-05 — contribue 0 A)'
        },
        pdfNote: {
          en: 'EVEMS (BCEC 8-106 11), 8-500, IB-EL 2023-05) -> 0 A',
          fr: 'SGEVÉ (Code C.-B. 8-106 11), 8-500, IB-EL 2023-05) -> 0 A'
        },
        requiresAhjConfirmation: false
      };
    }
    return {
      checkboxLabel: {
        en: 'Controlled by EVEMS / Load Management Device (CEC Rule 8-106 11) & 8-500 — contributes 0 A)',
        fr: 'Contrôlée par SGEVÉ / dispositif de gestion de charge (CCÉ règles 8-106 11) et 8-500 — contribue 0 A)'
      },
      pdfNote: {
        en: 'EVEMS (CEC 8-106 11) & 8-500) -> 0 A',
        fr: 'SGEVÉ (CCÉ 8-106 11) et 8-500) -> 0 A'
      },
      requiresAhjConfirmation: false
    };
  }

  if (preset.zeroControlKind === 'interlock') {
    const isAc = preset.id === 'air-conditioner';
    return {
      checkboxLabel: isAc
        ? {
            en: 'Non-coincident / interlocked with electric space heat (CEC Rule 8-106 3) — smaller load excluded → 0 A)',
            fr: 'Non simultané / verrouillé avec chauffage électrique (CCÉ règle 8-106 3)) — plus petite charge exclue → 0 A)'
          }
        : {
            en: 'Interlocked with heat pump (CEC Rule 8-106 2) — cannot run simultaneously; excluded if ≤ heat pump → 0 A)',
            fr: 'Verrouillé avec la thermopompe (CCÉ règle 8-106 2)) — non simultané; exclu si ≤ thermopompe → 0 A)'
          },
      pdfNote: isAc
        ? { en: 'Non-coincident / interlocked (CEC 8-106 3)) -> 0 A', fr: 'Non simultané / verrouillé (CCÉ 8-106 3)) -> 0 A' }
        : { en: 'Interlocked with heat pump (CEC 8-106 2)) -> 0 A', fr: 'Verrouillé avec thermopompe (CCÉ 8-106 2)) -> 0 A' },
      requiresAhjConfirmation: false
    };
  }

  // General EMS controllable load ('ems'): verified in Ontario (2024 OESC 8-106 11) & 8-500); AHJ confirmation elsewhere.
  if (hasVerifiedGeneralEmsRule(jurisdictionId)) {
    return {
      checkboxLabel: {
        en: 'Controlled by Energy Management System / Load Management Device (OESC Rule 8-106 11) & 8-500 — contributes 0 A)',
        fr: 'Contrôlée par système de gestion de l’énergie / délestage (CSEO règles 8-106 11) et 8-500 — contribue 0 A)'
      },
      pdfNote: {
        en: 'EMS-controlled (OESC 8-106 11) & 8-500) -> 0 A',
        fr: 'Contrôlée par SGE (CSEO 8-106 11) et 8-500) -> 0 A'
      },
      requiresAhjConfirmation: false
    };
  }

  return {
    checkboxLabel: {
      en: 'Controlled by Load Management Device / EMS (confirm AHJ acceptance under Rule 8-500 — contributes 0 A)',
      fr: 'Contrôlée par dispositif de gestion de charge / SGE (confirmer auprès de l’AC selon règle 8-500 — contribue 0 A)'
    },
    pdfNote: {
      en: 'EMS / load-managed (confirm w/ AHJ) -> 0 A',
      fr: 'Gestion de charge / SGE (confirmer AC) -> 0 A'
    },
    requiresAhjConfirmation: true
  };
}

/** Checks if a load name matches any preset's default EN or FR name so language/preset switches can safely update it. */
export function isDefaultPresetName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  if (trimmed === 'Proposed loads' || trimmed === 'Charges proposées' || trimmed === 'Load' || trimmed === 'Charge') {
    return true;
  }
  return LOAD_TYPE_ORDER.some((id) => {
    const p = LOAD_TYPE_PRESETS[id];
    return p.defaultName.en === trimmed || p.defaultName.fr === trimmed;
  });
}

/** Checks if a note matches any preset's default EN or FR note across jurisdictions. */
export function isDefaultPresetNote(note: string | undefined): boolean {
  const trimmed = (note ?? '').trim();
  if (!trimmed) return true;
  const sampleJurs: JurisdictionId[] = ['CEC', 'ON', 'BC', 'NS'];
  return LOAD_TYPE_ORDER.some((id) => {
    const p = LOAD_TYPE_PRESETS[id];
    return sampleJurs.some((j) => {
      const n = p.defaultNote(j);
      return n.en === trimmed || n.fr === trimmed;
    });
  });
}
