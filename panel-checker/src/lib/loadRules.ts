import type { JurisdictionId, LoadInputUnit, ProposedLoadType } from '../types';
import type { LocalizedText } from './jurisdictions';

export type ZeroControlKind = 'none' | 'evems' | 'ems' | 'interlock';

export const LOAD_INPUT_UNITS: LoadInputUnit[] = ['A', 'kW', 'W'];

export interface LoadTypePreset {
  id: ProposedLoadType;
  label: LocalizedText;
  defaultName: LocalizedText;
  /** Typical reference values displayed only as light-grey placeholders (never added to calculations). */
  typicalValues: Record<LoadInputUnit, string>;
  /** Most natural input unit preselected when choosing this load type. */
  defaultInputUnit: LoadInputUnit;
  defaultDemandFactorPercent: number;
  continuous: boolean;
  isRemoval: boolean;
  /** Whether a compliant EVEMS / EMS / interlock checkbox can reduce service-calculation contribution to 0 A. */
  zeroControlKind: ZeroControlKind;
  inputPrompt: LocalizedText;
  ruleGuidance: LocalizedText;
  defaultNote: (jurisdictionId: JurisdictionId) => LocalizedText;
  removalWarning?: LocalizedText;
}

export function convertLoadInputToAmps(value: number, unit: LoadInputUnit, voltage: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const effectiveVoltage = Number.isFinite(voltage) && voltage > 0 ? voltage : 240;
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
 * Parses a proposed load input such as "25", "5kW", "5 kW", "5,5 kW", "5000W", "32 A", or "-5kW".
 * Recognizes inline unit suffixes so users can type values directly in A, kW, or W without switching dropdowns first.
 */
export function parseLoadValueText(raw: string, fallbackUnit: LoadInputUnit): ParsedLoadValue {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-' || trimmed === '+' || trimmed === '−' || trimmed === '.') {
    return { status: 'empty' };
  }
  // Support Unicode minus and Canadian French decimal comma (when no decimal point is present).
  let normalized = trimmed.replace(/−/g, '-');
  if (normalized.includes(',') && !normalized.includes('.')) {
    normalized = normalized.replace(',', '.');
  }
  const match = normalized.match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(kw|w|amps?|amp[èe]res?|a)?$/i);
  if (!match) {
    return { status: 'invalid' };
  }
  const value = Number(match[1]);
  if (!Number.isFinite(value)) {
    return { status: 'invalid' };
  }
  const suffix = match[2]?.toLowerCase();
  if (!suffix) {
    return { status: 'valid', value, unit: fallbackUnit, unitExplicit: false };
  }
  if (suffix === 'kw') {
    return { status: 'valid', value, unit: 'kW', unitExplicit: true };
  }
  if (suffix === 'w') {
    return { status: 'valid', value, unit: 'W', unitExplicit: true };
  }
  return { status: 'valid', value, unit: 'A', unitExplicit: true };
}

export function formatTypicalPlaceholder(
  loadType: ProposedLoadType | undefined,
  unit: LoadInputUnit,
  lang: 'en' | 'fr'
): string {
  const preset = getLoadTypePreset(loadType);
  const sample = preset.typicalValues[unit];
  return lang === 'fr' ? `ex. ${sample} ${unit}` : `e.g. ${sample} ${unit}`;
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

export const LOAD_TYPE_PRESETS: Record<ProposedLoadType, LoadTypePreset> = {
  'heat-pump': {
    id: 'heat-pump',
    label: {
      en: 'Heat Pump (Air-Source / Ground-Source)',
      fr: 'Thermopompe (air-air / géothermique)'
    },
    defaultName: {
      en: 'Heat pump (MCA)',
      fr: 'Thermopompe (MCA)'
    },
    typicalValues: { A: '25', kW: '6', W: '6000' },
    defaultInputUnit: 'A',
    defaultDemandFactorPercent: 100,
    continuous: true,
    isRemoval: false,
    zeroControlKind: 'ems',
    inputPrompt: {
      en: 'Enter nameplate MCA (A) or power (kW / W) — 100% demand factor',
      fr: 'Entrez le MCA de la plaque signalétique (A) ou la puissance (kW / W) — facteur de demande 100 %'
    },
    ruleGuidance: {
      en: 'Heat pumps are taken at 100% demand factor (Section 62 electric heating demand factors do not apply). Add any non-interlocked supplementary heat separately.',
      fr: 'Les thermopompes sont comptées à un facteur de demande de 100 % (les facteurs de la section 62 ne s’appliquent pas). Ajoutez tout chauffage d’appoint non verrouillé séparément.'
    },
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
    typicalValues: { A: '20.8', kW: '5', W: '5000' },
    defaultInputUnit: 'kW',
    defaultDemandFactorPercent: 100,
    continuous: true,
    isRemoval: false,
    zeroControlKind: 'interlock',
    inputPrompt: {
      en: 'Enter duct heater / strip heat rating in kW, W, or A (e.g. 5 kW)',
      fr: 'Entrez la puissance du chauffage d’appoint en kW, W ou A (ex. 5 kW)'
    },
    ruleGuidance: {
      en: 'Electric furnaces and duct heaters use 100% (Rule 62-118). If permanently connected resistance heaters have individual room thermostats (>10 kW), confirm 75% excess factor under Rule 62-118 3). If interlocked so it cannot run with the heat pump, Rule 8-106 2) applies.',
      fr: 'Les fournaises et chauffe-conduits électriques sont à 100 % (règle 62-118). Pour les appareils à résistance avec thermostat par pièce (> 10 kW), confirmez le facteur de 75 % de l’excédent (règle 62-118 3)). Si verrouillé avec la thermopompe, la règle 8-106 2) s’applique.'
    },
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
    typicalValues: { A: '41.7', kW: '10', W: '10000' },
    defaultInputUnit: 'kW',
    defaultDemandFactorPercent: 100,
    continuous: true,
    isRemoval: false,
    zeroControlKind: 'interlock',
    inputPrompt: {
      en: 'Enter backup / emergency heater rating in kW, W, or A (e.g. 10 kW; check interlock if non-coincident)',
      fr: 'Entrez la puissance du chauffage de secours en kW, W ou A (ex. 10 kW; cochez verrouillage si non simultané)'
    },
    ruleGuidance: {
      en: 'Separate from supplementary heat: when mechanically/electrically interlocked so backup heat cannot operate simultaneously with the heat pump (Rule 8-106 2)), include only the larger load and set the smaller to 0 A. Without an interlock, include at 100% (duct/furnace) or Section 62.',
      fr: 'Distinct du chauffage d’appoint : si un verrouillage empêche le fonctionnement simultané avec la thermopompe (règle 8-106 2)), ne comptez que la charge la plus élevée et mettez la plus petite à 0 A. Sans verrouillage, comptez à 100 % (fournaise/conduit) ou section 62.'
    },
    defaultNote: (jurisdictionId) =>
      jurisdictionId === 'ON'
        ? { en: 'Backup heat — OESC 8-106 2) / Sec. 62', fr: 'Chauffage de secours — CSEO 8-106 2) / sect. 62' }
        : { en: 'Backup heat — CEC 8-106 2) / 62-118', fr: 'Chauffage de secours — CCÉ 8-106 2) / 62-118' }
  },

  'ev-charger': {
    id: 'ev-charger',
    label: {
      en: 'EV Charger (EVSE — Level 2)',
      fr: 'Borne de recharge VÉ (niveau 2)'
    },
    defaultName: {
      en: 'EV Charger (EVSE)',
      fr: 'Borne de recharge VÉ'
    },
    typicalValues: { A: '32', kW: '7.7', W: '7680' },
    defaultInputUnit: 'A',
    defaultDemandFactorPercent: 100,
    continuous: true,
    isRemoval: false,
    zeroControlKind: 'evems',
    inputPrompt: {
      en: 'Enter EVSE output in A, kW, or W (e.g. 32 A, 40 A, 48 A) — 100%, or 0 A with compliant EVEMS',
      fr: 'Entrez la sortie de la borne en A, kW ou W (ex. 32 A, 40 A, 48 A) — 100 %, ou 0 A avec SGEVÉ conforme'
    },
    ruleGuidance: {
      en: '100% demand factor under Rule 8-200 1)a)vi). Where controlled by a compliant EVEMS / Energy Management System that monitors the service and controls loads per Rule 8-500 (Rule 8-106 11)), the EVSE load is not required to be added (0 A).',
      fr: 'Facteur de demande de 100 % selon la règle 8-200 1)a)vi). Lorsqu’elle est contrôlée par un SGEVÉ / système de gestion de l’énergie surveillant le service conformément à la règle 8-500 (règle 8-106 11)), la charge n’a pas à être ajoutée (0 A).'
    },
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
    typicalValues: { A: '20.8', kW: '5', W: '5000' },
    defaultInputUnit: 'kW',
    defaultDemandFactorPercent: 100,
    continuous: false,
    isRemoval: true,
    zeroControlKind: 'none',
    inputPrompt: {
      en: 'Enter removed baseboard rating in kW, W, or A (e.g. 5 kW — deducted as −A; confirm with AHJ)',
      fr: 'Entrez la charge des plinthes retirées en kW, W ou A (ex. 5 kW — déduite en −A; confirmer auprès de l’AC)'
    },
    ruleGuidance: {
      en: 'Applied as a negative credit (−A). Confirm acceptable credit factor (e.g. 75% vs. 100% or 0%) with the AHJ, as removed baseboards may not have operated simultaneously at 100% during the historical peak.',
      fr: 'Appliqué comme crédit négatif (−A). Confirmez le facteur de crédit accepté (p. ex. 75 %, 100 % ou 0 %) auprès de l’AC, car les plinthes retirées n’étaient pas forcément toutes à 100 % à la pointe historique.'
    },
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
    typicalValues: { A: '20.8', kW: '5', W: '5000' },
    defaultInputUnit: 'kW',
    defaultDemandFactorPercent: 100,
    continuous: true,
    isRemoval: false,
    zeroControlKind: 'ems',
    inputPrompt: {
      en: 'Enter heater rating in kW, W, or A (e.g. 5 kW) — 100% first 10 kW; 75% excess w/ room thermostats',
      fr: 'Entrez la puissance en kW, W ou A (ex. 5 kW) — 100 % 1ers 10 kW; 75 % excédent avec thermostats par pièce'
    },
    ruleGuidance: {
      en: 'CEC Rule 62-118 3): 100% of first 10 kW (41.7 A @ 240 V) plus 75% of balance when each heated area has automatic thermostatic control. Electric furnaces, duct heaters, and thermal storage use 100%.',
      fr: 'Règle 62-118 3) du CCÉ : 100 % des premiers 10 kW (41,7 A à 240 V) plus 75 % du solde avec thermostat automatique dans chaque pièce chauffée. Fournaises, chauffe-conduits et accumulation thermique : 100 %.'
    },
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
      en: 'Tankless water heaters, pools, hot tubs, spas, and steam units require a 100% demand factor under CEC Rule 8-200 1)a)v) (and ESA 8-3-16 Q3 / TSBC IB-EL 2023-01).',
      fr: 'Les chauffe-eau instantanés, piscines, spas et saunas exigent un facteur de demande de 100 % selon la règle 8-200 1)a)v) du CCÉ (ainsi que ESA 8-3-16 Q3 et TSBC IB-EL 2023-01).'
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
    typicalValues: { A: '18.8', kW: '4.5', W: '4500' },
    defaultInputUnit: 'kW',
    defaultDemandFactorPercent: 100,
    continuous: false,
    isRemoval: false,
    zeroControlKind: 'ems',
    inputPrompt: {
      en: 'Enter nameplate rating in kW, W, or A (e.g. 4.5 kW tank or 15–20 A HPWH) — 100% default',
      fr: 'Entrez la valeur nominale en kW, W ou A (ex. réservoir 4,5 kW ou 15–20 A thermopompe) — 100 % par défaut'
    },
    ruleGuidance: {
      en: 'Defaults to 100% conservatively for Rule 8-106 8) additions. Rule 8-200 1)a)vii) permits 25% in full dwelling calculations when an electric range is present — confirm with the AHJ before reducing below 100% on historical demand.',
      fr: 'Réglé à 100 % par défaut pour les ajouts selon 8-106 8). La règle 8-200 1)a)vii) prévoit 25 % dans un calcul complet avec cuisinière électrique — confirmez auprès de l’AC avant de réduire sous 100 %.'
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
    typicalValues: { A: '25', kW: '6', W: '6000' },
    defaultInputUnit: 'kW',
    defaultDemandFactorPercent: 100,
    continuous: false,
    isRemoval: false,
    zeroControlKind: 'ems',
    inputPrompt: {
      en: 'Rule 8-200 1)a)iv): 6 kW (25 A @ 240 V) for ≤12 kW range + 40% over 12 kW',
      fr: 'Règle 8-200 1)a)iv) : 6 kW (25 A à 240 V) pour ≤ 12 kW + 40 % au-delà de 12 kW'
    },
    ruleGuidance: {
      en: 'CEC Rule 8-200 1)a)iv) calculates a single residential range ≤12 kW at 6,000 W (25.0 A @ 240 V), plus 40% of any rating exceeding 12 kW. Enter the Rule 8-200 demand value at 100% (or full nameplate with adjusted factor).',
      fr: 'La règle 8-200 1)a)iv) calcule une cuisinière résidentielle ≤ 12 kW à 6 000 W (25,0 A à 240 V), plus 40 % de la puissance au-delà de 12 kW. Saisissez la valeur calculée à 100 %.'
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
    typicalValues: { A: '20.8', kW: '5', W: '5000' },
    defaultInputUnit: 'kW',
    defaultDemandFactorPercent: 100,
    continuous: false,
    isRemoval: false,
    zeroControlKind: 'ems',
    inputPrompt: {
      en: 'Enter nameplate rating in kW, W, or A (e.g. 5 kW dryer) — confirm 25% vs. 100% with AHJ',
      fr: 'Entrez la valeur nominale en kW, W ou A (ex. sécheuse 5 kW) — confirmer 25 % c. 100 % auprès de l’AC'
    },
    ruleGuidance: {
      en: 'Defaults conservatively to 100% for historical-demand additions. Full Rule 8-200 1)a)vii) calculations use 25% for loads >1,500 W when an electric range is present (100% up to 6 kW + 25% excess if no range) — confirm with AHJ.',
      fr: 'Réglé prudemment à 100 % par défaut pour un ajout sur demande historique. La règle 8-200 1)a)vii) prévoit 25 % (> 1 500 W) avec cuisinière électrique — confirmez auprès de l’AC.'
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
      en: 'Air conditioner (MCA)',
      fr: 'Climatiseur (MCA)'
    },
    typicalValues: { A: '18', kW: '4.3', W: '4320' },
    defaultInputUnit: 'A',
    defaultDemandFactorPercent: 100,
    continuous: true,
    isRemoval: false,
    zeroControlKind: 'interlock',
    inputPrompt: {
      en: 'Enter nameplate MCA (A) or power (kW / W) — 100% (non-coincident with electric heat per Rule 8-106 3))',
      fr: 'Entrez le MCA (A) ou la puissance (kW / W) — 100 % (non simultané avec chauffage électrique selon 8-106 3))'
    },
    ruleGuidance: {
      en: 'Air conditioning is calculated at 100% demand factor (Rule 8-200 1)a)iii)). Under Rule 8-106 3), where interlocked or non-coincident with electric space heating, only the larger load need be used.',
      fr: 'La climatisation est calculée à 100 % (règle 8-200 1)a)iii)). Selon la règle 8-106 3), lorsqu’elle ne fonctionne pas simultanément avec le chauffage électrique, seule la charge la plus élevée compte.'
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
    typicalValues: { A: '15', kW: '3.6', W: '3600' },
    defaultInputUnit: 'A',
    defaultDemandFactorPercent: 100,
    continuous: false,
    isRemoval: true,
    zeroControlKind: 'none',
    inputPrompt: {
      en: 'Enter removed load in A, kW, or W (deducted as negative −A credit; confirm with AHJ)',
      fr: 'Entrez la charge retirée en A, kW ou W (déduite en crédit −A; confirmer auprès de l’AC)'
    },
    ruleGuidance: {
      en: 'Applied as a negative credit (−A). Confirm acceptance and demand factor with the AHJ before deducting removed equipment from historical 12-month demand.',
      fr: 'Appliqué comme crédit négatif (−A). Confirmez l’acceptation et le facteur auprès de l’AC avant de déduire un équipement retiré de la demande historique.'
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
    typicalValues: { A: '15', kW: '3.6', W: '3600' },
    defaultInputUnit: 'A',
    defaultDemandFactorPercent: 100,
    continuous: false,
    isRemoval: false,
    zeroControlKind: 'ems',
    inputPrompt: {
      en: 'Enter load in A, kW, or W (e.g. 5 kW; negative for removal credit), demand factor %, and CEC note',
      fr: 'Entrez la charge en A, kW ou W (ex. 5 kW; valeur négative pour crédit de retrait), facteur % et note CCÉ'
    },
    ruleGuidance: {
      en: 'Apply the applicable CSA C22.1 Section 8 / Section 62 demand factor and confirm with your local Authority Having Jurisdiction.',
      fr: 'Appliquez le facteur de demande applicable de la section 8 ou 62 du CCÉ et confirmez auprès de l’autorité compétente locale.'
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
