import type {
  AnalysisState,
  BidirectionalFlags,
  IntervalDatum,
  IntervalUnit,
  JurisdictionId,
  PanelInputs,
  ReportAdminPrefill,
  UploadMode
} from '../types';
import {
  computePanelSummary,
  effectiveDemandFactorPercent,
  effectiveLoadAmps,
  provenDemandAmps,
  signedLoadBaseAmps,
  type PanelCalculationSummary
} from './calc';
import {
  getJurisdiction,
  isUsingDefaultAssumptions,
  resolveJurisdictionDefaults,
  type CompatibleWordingOption,
  type JurisdictionConfig
} from './jurisdictions';
import { formatUnitLabel, getLoadTypePreset, getZeroControlCopy, isScreeningUnit } from './loadRules';
import {
  computeSeriesCompleteness,
  hasActiveReverseFlow,
  hasBidirectionalIndicator,
  tryComputeDemandStats,
  WARN_CONTIGUOUS_GAP_HOURS
} from './parse';
import { convertToKwh, formatAmps } from './units';
import { localizeError } from '../content/i18n';

export type ReportLanguage = 'en' | 'fr';

export interface ChartPoint {
  /** Normalized X coordinate in [0, 1] across the coverage time span. */
  t: number;
  amps: number;
  timestampMs: number;
}

export interface HistoricalEvidence {
  hasIntervalData: boolean;
  isManualUnverified: boolean;
  uploadMode: UploadMode;
  defaultDataSourceText: string;
  startDate: Date | null;
  endDate: Date | null;
  coverageDays: number | null;
  intervalCount: number;
  expectedIntervalCount: number | null;
  missingIntervalCount: number;
  completenessPercent: number | null;
  maxGapHours: number | null;
  cadenceMinutes: number | null;
  originalUnit: IntervalUnit | null;
  nominalVoltage: number;
  maxAmps: number;
  maxAverageKw: number;
  maxIntervalKwh: number | null;
  percentile95Amps: number | null;
  peakTimestamp: Date | null;
  peakTimestampFormatted: string;
  zeroIntervalCount: number;
  bidirectionalFlags?: BidirectionalFlags;
  dataQualityNotes: string[];
  chartSeries: ChartPoint[];
  peakPoint: ChartPoint | null;
}

export interface LoadTableRow {
  kind: 'historical' | 'existing_extra' | 'proposed';
  name: string;
  demandFactorPercent: number;
  nameplateAmps: number;
  effectiveAmps: number;
  effectiveKw: number;
  notes: string;
}

export interface EngineeringReportModel {
  lang: ReportLanguage;
  generatedDateIso: string;
  jurisdiction: JurisdictionConfig;
  jurisdictionId: JurisdictionId;
  uploadMode: UploadMode;
  usingDefaultAssumptions: boolean;
  compatibleWordings: CompatibleWordingOption[];
  defaultWordingId: string;
  inputs: PanelInputs;
  summary: PanelCalculationSummary;
  evidence: HistoricalEvidence;
  loadRows: LoadTableRow[];
  conclusionHeadline: string;
  conclusionDetail: string;
  conclusionRequiresAttention: boolean;
  verificationItems: string[];
  prefill: Required<ReportAdminPrefill>;
}

function pad2(n: number): string {
  return n.toString().padStart(2, '0');
}

export function formatIsoDateUtc(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function formatIsoDateTimeUtc(date: Date): string {
  return `${formatIsoDateUtc(date)} ${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())} UTC`;
}

export function formatIsoDateLocal(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * Min-max envelope downsampling so every peak and trough is preserved cleanly in print vector graphics
 * while bounding PDF vector size for 35,000+ interval files.
 */
export function downsampleDemandSeries(records: IntervalDatum[], targetBins = 320): {
  points: ChartPoint[];
  peakPoint: ChartPoint | null;
} {
  if (!records.length) {
    return { points: [], peakPoint: null };
  }

  const startMs = records[0].timestamp.getTime();
  const endMs = records[records.length - 1].timestamp.getTime();
  const spanMs = Math.max(1, endMs - startMs);

  let peakIndex = 0;
  for (let i = 1; i < records.length; i += 1) {
    if (records[i].amps > records[peakIndex].amps) {
      peakIndex = i;
    }
  }
  const peakDatum = records[peakIndex];
  const peakPoint: ChartPoint = {
    t: (peakDatum.timestamp.getTime() - startMs) / spanMs,
    amps: peakDatum.amps,
    timestampMs: peakDatum.timestamp.getTime()
  };

  if (records.length <= targetBins * 2) {
    return {
      points: records.map((d) => ({
        t: (d.timestamp.getTime() - startMs) / spanMs,
        amps: d.amps,
        timestampMs: d.timestamp.getTime()
      })),
      peakPoint
    };
  }

  const points: ChartPoint[] = [];
  const binSize = records.length / targetBins;

  for (let bin = 0; bin < targetBins; bin += 1) {
    const startIdx = Math.floor(bin * binSize);
    const endIdx = Math.min(records.length, Math.floor((bin + 1) * binSize));
    if (startIdx >= endIdx) continue;

    let minIdx = startIdx;
    let maxIdx = startIdx;
    for (let i = startIdx + 1; i < endIdx; i += 1) {
      if (records[i].amps < records[minIdx].amps) minIdx = i;
      if (records[i].amps > records[maxIdx].amps) maxIdx = i;
    }

    const ordered = minIdx <= maxIdx ? [minIdx, maxIdx] : [maxIdx, minIdx];
    for (const idx of ordered) {
      const datum = records[idx];
      points.push({
        t: (datum.timestamp.getTime() - startMs) / spanMs,
        amps: datum.amps,
        timestampMs: datum.timestamp.getTime()
      });
    }
  }

  return { points, peakPoint };
}

export function buildHistoricalEvidence(
  analysis: AnalysisState,
  lang: ReportLanguage,
  fallbackVoltage: number
): HistoricalEvidence {
  const uploadMode: UploadMode = analysis.mode ?? 'flexible';
  const isManual = analysis.source === 'manual' && Boolean(analysis.manualPeak);
  const hasIntervalData = analysis.source === 'file' && analysis.data.length > 0;
  const notes: string[] = [];

  if (hasIntervalData) {
    const records = analysis.data;
    const stats = tryComputeDemandStats(records);
    let peakDatum = records[0];
    let zeroCount = 0;
    for (let i = 0; i < records.length; i += 1) {
      const r = records[i];
      if (r.amps > peakDatum.amps) peakDatum = r;
      if (r.value === 0 || r.amps === 0) zeroCount += 1;
    }

    const startDate = stats?.start ?? records[0].timestamp;
    const endDate = stats?.end ?? records[records.length - 1].timestamp;
    const cadenceMinutes = stats?.cadenceMinutes ?? records[0].intervalMinutes;
    const spanMs = Math.max(0, endDate.getTime() - startDate.getTime());
    const coverageDays = Math.round(spanMs / (1000 * 60 * 60 * 24));
    const completeness =
      cadenceMinutes > 0
        ? computeSeriesCompleteness(
            records.map((r) => r.timestamp),
            cadenceMinutes
          )
        : null;
    const expectedIntervalCount = completeness ? completeness.expectedIntervals : null;
    const missingIntervalCount = completeness ? completeness.missingIntervals : 0;
    const completenessPercent = completeness ? completeness.completenessPercent : null;
    const maxGapHours = completeness ? completeness.maxGapHours : null;

    const nominalVoltage = peakDatum.voltage || fallbackVoltage;
    const maxAmps = peakDatum.amps;
    const maxAverageKw = (maxAmps * nominalVoltage) / 1000;
    const originalUnit = peakDatum.unit;
    // For NS Power SMOC (measured as max single-phase peak Amps), do not invent an equivalent interval kWh figure.
    const maxIntervalKwh =
      uploadMode === 'ns-power-smoc' || originalUnit === 'Amps'
        ? null
        : convertToKwh(peakDatum.value, peakDatum.unit, nominalVoltage, peakDatum.intervalMinutes);

    const rawWarnings =
      analysis.parseWarnings && analysis.parseWarnings.length
        ? analysis.parseWarnings
        : analysis.parseWarning
          ? [analysis.parseWarning]
          : [];

    // Surface bidirectional / DER gross-demand masking notices first so they are never crowded out of PDF Section 8.
    const derFlags = analysis.bidirectionalFlags;
    if (derFlags && hasBidirectionalIndicator(derFlags)) {
      const activeDer = hasActiveReverseFlow(derFlags);
      if (activeDer) {
        const triggers: string[] = [];
        if (derFlags.hasReverseExportStream) {
          triggers.push(
            lang === 'fr' ? 'série d’exportation inverse (flowDirection=19)' : 'reverse export stream (flowDirection=19)'
          );
        }
        if (derFlags.hasNegativeNetValues) {
          triggers.push(lang === 'fr' ? 'relevés nets négatifs' : 'negative net readings');
        }
        if (derFlags.isNetLabelledColumn) {
          triggers.push(lang === 'fr' ? 'colonne nette' : 'net-labelled column');
        }
        if (derFlags.highZeroImportRatio) {
          triggers.push(lang === 'fr' ? 'forte part de relevés nuls (>15 %)' : 'high zero-import share (>15%)');
        }
        const peakStr =
          typeof derFlags.peakReverseExportAmps === 'number' && derFlags.peakReverseExportAmps > 0
            ? lang === 'fr'
              ? ` (export max. ${derFlags.peakReverseExportAmps.toFixed(1).replace('.', ',')} A / ${(derFlags.peakReverseExportKw ?? 0).toFixed(2).replace('.', ',')} kW, info - demande importée inchangée)`
              : ` (peak export ${derFlags.peakReverseExportAmps.toFixed(1)} A / ${(derFlags.peakReverseExportKw ?? 0).toFixed(2)} kW, info only - import demand unchanged)`
            : '';
        notes.push(
          lang === 'fr'
            ? `Solaire PV / batterie / flux bidirectionnel détecté : ${triggers.join(', ')}${peakStr}.`
            : `Solar PV / battery / bidirectional flow detected: ${triggers.join(', ')}${peakStr}.`
        );
        notes.push(
          lang === 'fr'
            ? 'Masquage de demande brute : solaire PV ou batterie peut masquer les pointes; l’importation n’égale pas la demande brute. Confirmer le calibre et les règles de réinjection CCÉ/NEC avec électricien/AC.'
            : 'Gross-demand masking warning: behind-the-meter solar PV or battery storage may mask peak loads; grid import does not equal gross demand. Confirm sizing & CEC/NEC backfeed rules with electrician/AHJ.'
        );
      } else if (derFlags.isNetLabelledColumn) {
        const col = derFlags.netColumnName ?? 'Net';
        notes.push(
          lang === 'fr'
            ? `Colonne nette (« ${col} ») détectée : confirmer si une installation solaire PV ou batterie fonctionnait (les exportations peuvent être plafonnées à 0 kWh).`
            : `Net-labelled column ("${col}") detected: confirm whether behind-the-meter solar PV or battery storage operated (exports may be clamped to 0 kWh).`
        );
        notes.push(
          lang === 'fr'
            ? 'Avis de masquage : en présence de solaire PV ou batterie, l’importation n’égale pas la demande brute. Confirmer le calibre et les règles de réinjection CCÉ/NEC auprès d’un électricien et de l’AC.'
            : 'Gross-demand masking notice: if solar PV or battery storage is present, grid import does not equal gross building demand. Confirm service/panel sizing and CEC/NEC backfeed rules with electrician/AHJ.'
        );
      }
    }

    let hasCompletenessWarning = false;
    let hasGapWarning = false;
    rawWarnings.forEach((warning) => {
      if (warning.includes('Interval data completeness is')) {
        hasCompletenessWarning = true;
      }
      if (warning.includes('contiguous missing gap')) {
        hasGapWarning = true;
      }
      if (warning.includes('Only the first') || warning.includes('Only the most recent')) {
        notes.push(
          lang === 'fr'
            ? 'Troncature d’importation : seules les lignes admissibles les plus récentes ou premières ont été traitées pour préserver la réactivité du navigateur.'
            : 'Import truncation notice: only the permitted row limit was processed to keep browser analysis responsive.'
        );
      } else {
        notes.push(localizeError(warning, lang));
      }
    });

    if (missingIntervalCount > 0 && completenessPercent !== null && !hasCompletenessWarning) {
      notes.push(
        lang === 'fr'
          ? `Couverture partielle : ${missingIntervalCount.toLocaleString('fr-CA').replace(/[\u00a0\u202f]/g, ' ')} intervalle(s) manquant(s) détecté(s) (complétude de ${completenessPercent.toFixed(2).replace('.', ',')} %). Vérifiez si des coupures coïncident avec la période de pointe.`
          : `Incomplete coverage: ${missingIntervalCount.toLocaleString('en-CA')} missing interval(s) detected (${completenessPercent.toFixed(2)}% completeness). Verify whether gaps coincide with peak-load periods.`
      );
    }

    if (maxGapHours !== null && maxGapHours > WARN_CONTIGUOUS_GAP_HOURS && !hasGapWarning) {
      const gapHours = Math.round(maxGapHours);
      notes.push(
        lang === 'fr'
          ? `Les données intervalle contiennent une coupure continue de ${gapHours} heures. Confirmez auprès de l’AC que cette coupure n’est pas survenue durant la période de pointe saisonnière.`
          : `Interval data contains a contiguous missing gap of ${gapHours} hours. Confirm with the AHJ that this gap did not occur during peak seasonal load.`
      );
    }

    if (records.length > 0 && zeroCount / records.length > 0.05) {
      const pct = ((zeroCount / records.length) * 100).toFixed(1);
      notes.push(
        lang === 'fr'
          ? `Relevés nuls : ${zeroCount.toLocaleString('fr-CA')} intervalles (${pct} %) indiquent 0. Confirmez s’il s’agit d’absences, de pannes ou de production solaire/batterie.`
          : `Zero-value intervals: ${zeroCount.toLocaleString('en-CA')} intervals (${pct}%) record 0. Confirm whether caused by vacancy, outages, or solar/battery offset.`
      );
    }

    if (uploadMode === 'ns-power-smoc') {
      notes.push(
        lang === 'fr'
          ? 'Mode SMOC de NS Power : l’ampérage provient du maximum par intervalle entre Max A(a) et Max A(c) (courant de phase maximal et non kWh moyen).'
          : 'NS Power SMOC mode: interval current is derived from max(Max A(a), Max A(c)) across phases (phase peak current rather than interval-averaged kWh).'
      );
    } else if (cadenceMinutes === 60) {
      notes.push(
        lang === 'fr'
          ? 'Données horaires (60 min) : les valeurs moyennées sur une heure peuvent masquer des pointes brèves; le facteur d’ajustement historique (p. ex. 125 %) vise à compenser cette diversité infra-horaire.'
          : 'Hourly (60-minute) data: hourly averages can smooth short-duration peaks; historical adjustment factors (e.g., 125%) are used where applicable to account for intra-hour diversity.'
      );
    }

    if (analysis.sourceFormat === 'xml') {
      notes.push(
        lang === 'fr'
          ? 'XML Green Button : les horodatages sont traités en instants UTC réels et seule la série de consommation livrée (importation) est retenue lorsqu’elle est présente.'
          : 'Green Button XML: timestamps are processed as UTC instants and the forward delivered-consumption stream is selected when multiple streams exist.'
      );
    }

    if (!notes.length) {
      notes.push(
        lang === 'fr'
          ? 'Aucune anomalie majeure de qualité des données détectée dans la série continue de 12 mois.'
          : 'No material data-quality anomalies detected within the continuous 12-month interval series.'
      );
    }

    const defaultDataSourceText =
      uploadMode === 'ns-power-smoc'
        ? lang === 'fr'
          ? 'Exportation XLSX SMOC de NS Power (Max A(a) / Max A(c))'
          : 'NS Power SMOC XLSX export (Max A(a) / Max A(c))'
        : analysis.sourceFormat === 'xml'
          ? lang === 'fr'
            ? 'Fichier XML Green Button du service public'
            : 'Utility Green Button XML export'
          : analysis.sourceFormat === 'excel'
            ? lang === 'fr'
              ? 'Fichier Excel (.xlsx) de données intervalle du service public'
              : 'Utility interval data Excel (.xlsx) export'
            : lang === 'fr'
              ? 'Fichier CSV de données intervalle du service public'
              : 'Utility interval data CSV export';

    const { points, peakPoint } = downsampleDemandSeries(records);

    return {
      hasIntervalData: true,
      isManualUnverified: false,
      uploadMode,
      defaultDataSourceText,
      startDate,
      endDate,
      coverageDays,
      intervalCount: records.length,
      expectedIntervalCount,
      missingIntervalCount,
      completenessPercent,
      maxGapHours,
      cadenceMinutes,
      originalUnit,
      nominalVoltage,
      maxAmps,
      maxAverageKw,
      maxIntervalKwh,
      percentile95Amps: stats?.percentile95 ?? null,
      peakTimestamp: peakDatum.timestamp,
      peakTimestampFormatted: formatIsoDateTimeUtc(peakDatum.timestamp),
      zeroIntervalCount: zeroCount,
      ...(derFlags ? { bidirectionalFlags: derFlags } : {}),
      dataQualityNotes: notes,
      chartSeries: points,
      peakPoint
    };
  }

  if (isManual && analysis.manualPeak) {
    const mp = analysis.manualPeak;
    notes.push(
      lang === 'fr'
        ? 'Saisie manuelle non vérifiée : aucun fichier de données intervalle sur 12 mois n’a été téléversé. Joignez le relevé officiel du service public ou le rapport d’enregistreur à l’appui de ce calcul.'
        : 'Unverified manual entry: no 12-month interval data file was uploaded. Attach supporting utility interval documentation or metering evidence when submitting this calculation.'
    );
    return {
      hasIntervalData: false,
      isManualUnverified: true,
      uploadMode,
      defaultDataSourceText:
        lang === 'fr'
          ? 'Pointe kWh saisie manuellement (aucun fichier téléversé — à documenter)'
          : 'Manually entered peak kWh (no interval file uploaded — attach proof)',
      startDate: null,
      endDate: null,
      coverageDays: null,
      intervalCount: 0,
      expectedIntervalCount: null,
      missingIntervalCount: 0,
      completenessPercent: null,
      maxGapHours: null,
      cadenceMinutes: mp.intervalMinutes,
      originalUnit: 'kWh',
      nominalVoltage: mp.voltage,
      maxAmps: mp.amps,
      maxAverageKw: (mp.amps * mp.voltage) / 1000,
      maxIntervalKwh: mp.kwh,
      percentile95Amps: null,
      peakTimestamp: null,
      peakTimestampFormatted: lang === 'fr' ? 'Non fourni (saisie manuelle)' : 'Not provided (manual entry)',
      zeroIntervalCount: 0,
      dataQualityNotes: notes,
      chartSeries: [],
      peakPoint: null
    };
  }

  notes.push(
    lang === 'fr'
      ? 'Aucune donnée historique disponible pour ce scénario.'
      : 'No historical metering data available for this scenario.'
  );

  return {
    hasIntervalData: false,
    isManualUnverified: false,
    uploadMode,
    defaultDataSourceText: lang === 'fr' ? 'Aucune donnée fournie' : 'No data provided',
    startDate: null,
    endDate: null,
    coverageDays: null,
    intervalCount: 0,
    expectedIntervalCount: null,
    missingIntervalCount: 0,
    completenessPercent: null,
    maxGapHours: null,
    cadenceMinutes: null,
    originalUnit: null,
    nominalVoltage: fallbackVoltage,
    maxAmps: 0,
    maxAverageKw: 0,
    maxIntervalKwh: null,
    percentile95Amps: null,
    peakTimestamp: null,
    peakTimestampFormatted: lang === 'fr' ? 's.o.' : 'n/a',
    zeroIntervalCount: 0,
    dataQualityNotes: notes,
    chartSeries: [],
    peakPoint: null
  };
}

export function buildEngineeringReportModel(options: {
  analysis: AnalysisState;
  jurisdictionId: JurisdictionId;
  inputs: PanelInputs;
  lang: ReportLanguage;
  prefill?: ReportAdminPrefill;
  generatedDate?: Date;
}): EngineeringReportModel {
  const { analysis, jurisdictionId, inputs, lang } = options;
  const jurisdiction = getJurisdiction(jurisdictionId);
  const uploadMode: UploadMode = analysis.mode ?? 'flexible';
  const isManual = analysis.source === 'manual' && Boolean(analysis.manualPeak);
  const baseline = isManual && analysis.manualPeak
    ? analysis.manualPeak.amps
    : provenDemandAmps(analysis.data);

  const summary = computePanelSummary(inputs, baseline);
  const evidence = buildHistoricalEvidence(analysis, lang, inputs.voltage);

  const usingDefaultAssumptions = isUsingDefaultAssumptions(jurisdictionId, uploadMode, {
    existingAdjustmentEnabled: inputs.existingAdjustmentEnabled,
    existingAdjustmentPercent: inputs.existingAdjustmentPercent,
    breakerLoadingEnabled: inputs.breakerLoadingEnabled,
    breakerLoadingPercent: inputs.breakerLoadingPercent
  });

  const compatibleWordings = jurisdiction.getCompatibleWordings({
    existingAdjustmentEnabled: inputs.existingAdjustmentEnabled,
    existingAdjustmentPercent: inputs.existingAdjustmentPercent,
    breakerLoadingEnabled: inputs.breakerLoadingEnabled,
    breakerLoadingPercent: inputs.breakerLoadingPercent,
    cadenceMinutes: evidence.cadenceMinutes,
    manualMode: isManual,
    uploadMode
  });
  const defaultWording = compatibleWordings.find((w) => w.isDefault) ?? compatibleWordings[0];

  const loadRows: LoadTableRow[] = [];
  const firstExisting = inputs.existingLoads[0];
  const baseObservedAmps = firstExisting ? effectiveLoadAmps(firstExisting) : baseline;
  const adjFactor = summary.effectiveAdjustmentPercent;
  const rawAdjustedBaseAmps = baseObservedAmps * (adjFactor / 100);
  // Mirror computePanelSummary's Math.max(adjustedExisting, baseline) floor so table rows always sum to totalAugmentedAmps.
  const floorDeltaAmps = Math.max(0, summary.evaluatedExistingAmps - summary.adjustedExistingAmps);
  const adjustedBaseAmps = rawAdjustedBaseAmps + floorDeltaAmps;
  const floorNote =
    summary.demandFloorApplied
      ? lang === 'fr'
        ? ` (plancher au pic observé ${formatAmps(baseline)} A)`
        : ` (floored at observed peak ${formatAmps(baseline)} A)`
      : '';

  loadRows.push({
    kind: 'historical',
    name: jurisdiction.terminology.existingDemandLabel[lang],
    demandFactorPercent: adjFactor,
    nameplateAmps: baseObservedAmps,
    effectiveAmps: adjustedBaseAmps,
    effectiveKw: (adjustedBaseAmps * inputs.voltage) / 1000,
    notes: isManual
      ? lang === 'fr'
        ? `Pointe manuelle ${formatAmps(baseObservedAmps)} A × ${adjFactor} % (non vérifiée)${floorNote}`
        : `Manual peak ${formatAmps(baseObservedAmps)} A × ${adjFactor}% (unverified)${floorNote}`
      : lang === 'fr'
        ? `Max. observé ${formatAmps(baseObservedAmps)} A × ${adjFactor} %${floorNote}`
        : `Observed max ${formatAmps(baseObservedAmps)} A × ${adjFactor}%${floorNote}`
  });

  // Any additional user-entered existing loads beyond the primary 12-month peak entry.
  inputs.existingLoads.slice(1).forEach((load) => {
    const df = effectiveDemandFactorPercent(load);
    const effAmps = effectiveLoadAmps(load) * (adjFactor / 100);
    loadRows.push({
      kind: 'existing_extra',
      name: load.name.trim() || (lang === 'fr' ? 'Charge existante supplémentaire' : 'Additional existing load'),
      demandFactorPercent: df,
      nameplateAmps: load.amps,
      effectiveAmps: effAmps,
      effectiveKw: (effAmps * inputs.voltage) / 1000,
      notes:
        load.notes?.trim() ||
        (adjFactor !== 100
          ? lang === 'fr'
            ? `Ajustée à ${adjFactor} %`
            : `Adjusted at ${adjFactor}%`
          : lang === 'fr'
            ? 'Charge existante'
            : 'Existing load')
    });
  });

  let hasRemovalCredit = false;
  let hasZeroControlledLoad = false;
  let hasAhjDependentEms = false;
  let hasScreeningEstimate = false;

  const activeProposedLoads = inputs.newLoads.filter(
    (load) => !(load.inputValue === undefined && load.amps === 0 && !load.loadManagedZero)
  );

  activeProposedLoads.forEach((load) => {
    const df = effectiveDemandFactorPercent(load);
    const baseAmps = signedLoadBaseAmps(load);
    const effAmps = effectiveLoadAmps(load);
    const preset = getLoadTypePreset(load.loadType);
    const zeroCopy = load.loadManagedZero ? getZeroControlCopy(load.loadType, jurisdictionId) : null;
    const usedScreening = Boolean(load.inputValue !== undefined && isScreeningUnit(load.inputUnit));

    if (effAmps < 0) {
      hasRemovalCredit = true;
    }
    if (usedScreening) {
      hasScreeningEstimate = true;
    }
    if (load.loadManagedZero) {
      hasZeroControlledLoad = true;
      if (zeroCopy?.requiresAhjConfirmation) {
        hasAhjDependentEms = true;
      }
    }

    let noteText: string;
    if (load.loadManagedZero) {
      const rulePart = zeroCopy
        ? zeroCopy.pdfNote[lang]
        : lang === 'fr'
          ? 'Gestion de charge / verrouillage -> 0 A'
          : 'Load managed / interlocked -> 0 A';
      const nameplateStr = `${formatAmps(Math.abs(baseAmps))} A`;
      noteText = `${nameplateStr} · ${rulePart}`;
    } else if (usedScreening && load.inputUnit && load.inputValue !== undefined) {
      const uLabel = formatUnitLabel(load.inputUnit, lang);
      noteText =
        lang === 'fr'
          ? `${load.inputValue} ${uLabel} (présélection) — confirmer MCA`
          : `${load.inputValue} ${uLabel} (screening) — confirm MCA`;
    } else if (effAmps < 0) {
      noteText =
        load.notes?.trim() ||
        (lang === 'fr' ? 'Crédit charge retirée (confirmer AC)' : 'Removed load credit (confirm AHJ)');
    } else {
      noteText =
        load.notes?.trim() ||
        (load.loadType ? preset.defaultNote(jurisdictionId)[lang] : lang === 'fr' ? 'Charge ajoutée' : 'Proposed addition');
    }

    const rowName =
      load.name.trim() ||
      (load.loadType ? preset.defaultName[lang] : lang === 'fr' ? 'Charge proposée' : 'Proposed load');

    loadRows.push({
      kind: 'proposed',
      name: rowName,
      demandFactorPercent: df,
      nameplateAmps: baseAmps,
      effectiveAmps: effAmps,
      effectiveKw: (effAmps * inputs.voltage) / 1000,
      notes: noteText
    });
  });

  const derFlags = analysis.bidirectionalFlags;
  const hasDerWarning = evidence.hasIntervalData && hasBidirectionalIndicator(derFlags);
  const conclusionRequiresAttention = summary.verdict.status === 'Upgrade' || isManual || hasDerWarning;

  let conclusionHeadline: string;
  let conclusionDetail: string;
  if (summary.serviceUpgradeNeeded) {
    conclusionHeadline =
      lang === 'fr'
        ? 'CAPACITÉ DÉPASSÉE — Évaluation de mise à niveau du service requise'
        : 'EXCEEDS EVALUATED CAPACITY — Service upgrade evaluation required';
    conclusionDetail =
      lang === 'fr'
        ? `Le calibre du disjoncteur principal (${inputs.mainBreaker} A) dépasse le calibre du service (${inputs.serviceRating} A). Vérifiez les conducteurs de branchement et les exigences de mise à niveau auprès de l’autorité compétente.`
        : `Main breaker rating (${inputs.mainBreaker} A) exceeds service rating (${inputs.serviceRating} A). Verify service conductors and upgrade requirements with the Authority Having Jurisdiction (AHJ).`;
  } else if (summary.availableMarginAmps < 0) {
    conclusionHeadline =
      lang === 'fr'
        ? 'CAPACITÉ DÉPASSÉE — Mise à niveau ou gestion de charge à évaluer'
        : 'EXCEEDS EVALUATED CAPACITY — Upgrade or load management required';
    conclusionDetail =
      lang === 'fr'
        ? `La demande augmentée calculée (${formatAmps(summary.totalAugmentedAmps)} A) dépasse la capacité de service évaluée (${formatAmps(summary.effectiveCapacityAmps)} A) de ${formatAmps(Math.abs(summary.availableMarginAmps))} A. Une mise à niveau du service, une gestion de charge (EVEMS/délester) ou une révision de conception doit être évaluée.`
        : `Calculated augmented demand (${formatAmps(summary.totalAugmentedAmps)} A) exceeds evaluated service capacity (${formatAmps(summary.effectiveCapacityAmps)} A) by ${formatAmps(Math.abs(summary.availableMarginAmps))} A. A service upgrade, load management strategy, or revised load design should be evaluated.`;
  } else if (isManual) {
    conclusionHeadline =
      lang === 'fr'
        ? 'PROVISOIRE — Dans la capacité évaluée (pointe manuelle non vérifiée)'
        : 'PROVISIONAL — Within evaluated capacity (manual peak unverified)';
    conclusionDetail =
      lang === 'fr'
        ? `Selon la pointe saisie manuellement, la demande augmentée (${formatAmps(summary.totalAugmentedAmps)} A) reste dans la capacité évaluée (${formatAmps(summary.effectiveCapacityAmps)} A; marge de ${formatAmps(summary.availableMarginAmps)} A). Ce résultat ne constitue pas une attestation de conformité : fournir la preuve de 12 mois de données et faire vérifier par l’AC.`
        : `Based on a manually entered peak, augmented demand (${formatAmps(summary.totalAugmentedAmps)} A) is within evaluated capacity (${formatAmps(summary.effectiveCapacityAmps)} A; margin ${formatAmps(summary.availableMarginAmps)} A). This does not constitute regulatory compliance: attach 12-month metering proof and confirm with the AHJ.`;
  } else {
    conclusionHeadline =
      lang === 'fr'
        ? 'DANS LA CAPACITÉ ÉVALUÉE — Sous réserve de vérification sur place et par l’AC'
        : 'WITHIN EVALUATED CAPACITY — Subject to field & AHJ verification';
    conclusionDetail =
      lang === 'fr'
        ? `La demande augmentée calculée (${formatAmps(summary.totalAugmentedAmps)} A) est inférieure à la capacité de service évaluée (${formatAmps(summary.effectiveCapacityAmps)} A), avec une marge calculée de ${formatAmps(summary.availableMarginAmps)} A (${summary.utilizationPercent.toFixed(1)} %). Ce calcul ne certifie pas à lui seul la conformité réglementaire ni l’absence de mise à niveau; vérifier les conducteurs, l’équipement et l’approbation de l’AC.`
        : `Calculated augmented demand (${formatAmps(summary.totalAugmentedAmps)} A) is within evaluated service capacity (${formatAmps(summary.effectiveCapacityAmps)} A), leaving ${formatAmps(summary.availableMarginAmps)} A calculated margin (${summary.utilizationPercent.toFixed(1)}% utilization). This sheet alone does not declare regulatory compliance or eliminate service upgrade requirements; verify conductors, equipment ratings, and AHJ acceptance.`;
  }

  const verificationItems = jurisdiction.verificationChecklist.map((item) => item[lang]);
  if (hasScreeningEstimate) {
    verificationItems.unshift(
      lang === 'fr'
        ? 'Valeurs de présélection (tonnes / BTU/h) : remplacer par le MCA exact figurant sur la plaque signalétique de l’appareil installé avant le permis.'
        : 'Capacity screening estimate (tons / BTU/h): replace with the exact nameplate MCA of the selected equipment before permit submission.'
    );
  }
  if (hasZeroControlledLoad) {
    verificationItems.unshift(
      hasAhjDependentEms
        ? lang === 'fr'
          ? 'Charges contrôlées (0 A) : confirmer auprès de l’AC l’acceptation du dispositif de gestion de charge / SGE (règle 8-500, surveillance du service, sécurité intégrée).'
          : 'Load-managed / EMS loads (0 A): confirm AHJ acceptance of non-EV EMS / load management compliance with Rule 8-500 (service monitoring, approval, fail-safe).'
        : lang === 'fr'
          ? 'Charges contrôlées / verrouillées (0 A) : confirmer l’approbation du SGEVÉ / SGE (règles 8-106 11) et 8-500) ou le verrouillage physique (règle 8-106 2)/3)).'
          : 'Load-managed / interlocked loads (0 A): confirm EVEMS / EMS approval and service monitoring (Rules 8-106 11) & 8-500) or physical interlock (Rule 8-106 2)/3)).'
    );
  }
  if (hasRemovalCredit) {
    verificationItems.unshift(
      lang === 'fr'
        ? 'Crédits de charges retirées (−A) : obtenir l’approbation explicite de l’AC; l’ampérage nominal ne prouve pas que l’équipement retiré fonctionnait à 100 % à la pointe historique.'
        : 'Removed-load credits (−A): obtain explicit AHJ acceptance; nameplate amps do not prove removed equipment operated at 100% during the 12-month historical peak.'
    );
  }
  if (!usingDefaultAssumptions) {
    const def = resolveJurisdictionDefaults(jurisdictionId, uploadMode);
    const defBreaker = def.breakerLoadingEnabled ? def.breakerLoadingPercent : 100;
    const defAdj = def.existingAdjustmentEnabled ? def.existingAdjustmentPercent : 100;
    verificationItems.unshift(
      lang === 'fr'
        ? `Hypothèses modifiées par l’utilisateur : ajustement ${summary.effectiveAdjustmentPercent} % (défaut ${defAdj} %), chargement du disjoncteur ${summary.effectiveBreakerPercent} % (défaut ${defBreaker} %). Justifier tout écart auprès de l’AC.`
        : `User-modified assumptions applied: adjustment ${summary.effectiveAdjustmentPercent}% (default ${defAdj}%), breaker loading ${summary.effectiveBreakerPercent}% (default ${defBreaker}%). Confirm deviations with the AHJ.`
    );
  }
  if (hasDerWarning && derFlags) {
    if (hasActiveReverseFlow(derFlags)) {
      const peakPart =
        typeof derFlags.peakReverseExportAmps === 'number' && derFlags.peakReverseExportAmps > 0
          ? lang === 'fr'
            ? ` (export max. ${derFlags.peakReverseExportAmps.toFixed(1).replace('.', ',')} A, info)`
            : ` (peak export ${derFlags.peakReverseExportAmps.toFixed(1)} A, info only)`
          : '';
      verificationItems.unshift(
        lang === 'fr'
          ? `Solaire PV / batterie / flux bidirectionnel détecté${peakPart} : l’importation n’égale pas la demande brute et peut masquer les pointes; valider demande brute et réinjection CCÉ/NEC avec électricien/AC.`
          : `Solar PV / battery / bidirectional flow detected${peakPart}: grid import does not equal gross building demand and may mask peaks; verify gross load & CEC/NEC backfeed rules with electrician/AHJ.`
      );
    } else if (derFlags.isNetLabelledColumn) {
      const col = derFlags.netColumnName ?? 'Net';
      verificationItems.unshift(
        lang === 'fr'
          ? `Colonne nette (« ${col} ») détectée : confirmer si solaire PV ou batterie a masqué les pointes; l’importation n’égale pas la demande brute - valider calibre et réinjection CCÉ/NEC avec électricien/AC.`
          : `Net-labelled column ("${col}") detected: confirm whether solar PV or battery storage masked peak loads; grid import does not equal gross demand - verify sizing & CEC/NEC backfeed rules with AHJ.`
      );
    }
  }

  const autoDescription = activeProposedLoads.length
    ? activeProposedLoads
        .map((l) => {
          const label =
            l.name.trim() ||
            (l.loadType ? getLoadTypePreset(l.loadType).defaultName[lang] : lang === 'fr' ? 'Charge' : 'Load');
          if (l.loadManagedZero) {
            return lang === 'fr'
              ? `${label} (${formatAmps(Math.abs(l.amps))} A, contrôlée/verrouillée -> 0 A)`
              : `${label} (${formatAmps(Math.abs(l.amps))} A, controlled/interlocked -> 0 A)`;
          }
          const eff = effectiveLoadAmps(l);
          return `${label} (${eff >= 0 ? '' : '-'}${formatAmps(Math.abs(eff))} A)`;
        })
        .join(', ')
    : '';

  const defaultUtility = jurisdiction.utilities[0]?.label[lang] ?? '';
  const defaultRole =
    jurisdiction.preparer.roles.find((r) => r.id === jurisdiction.preparer.defaultRoleId)?.label[lang] ??
    jurisdiction.preparer.roles[0]?.label[lang] ??
    '';

  const prefill: Required<ReportAdminPrefill> = {
    projectAddress: options.prefill?.projectAddress ?? '',
    permitReference: options.prefill?.permitReference ?? '',
    siteContact: options.prefill?.siteContact ?? '',
    descriptionOfWork: options.prefill?.descriptionOfWork ?? autoDescription,
    utilityName: options.prefill?.utilityName ?? defaultUtility,
    utilityOther: options.prefill?.utilityOther ?? '',
    dataSourceDescription: options.prefill?.dataSourceDescription ?? evidence.defaultDataSourceText,
    preparerName: options.prefill?.preparerName ?? '',
    preparerOrganization: options.prefill?.preparerOrganization ?? '',
    preparerRole: options.prefill?.preparerRole ?? defaultRole,
    preparerRoleOther: options.prefill?.preparerRoleOther ?? '',
    preparerLicence: options.prefill?.preparerLicence ?? '',
    administrativeNotes: options.prefill?.administrativeNotes ?? ''
  };

  return {
    lang,
    generatedDateIso: formatIsoDateLocal(options.generatedDate ?? new Date()),
    jurisdiction,
    jurisdictionId,
    uploadMode,
    usingDefaultAssumptions,
    compatibleWordings,
    defaultWordingId: defaultWording.id,
    inputs,
    summary,
    evidence,
    loadRows,
    conclusionHeadline,
    conclusionDetail,
    conclusionRequiresAttention,
    verificationItems,
    prefill
  };
}
