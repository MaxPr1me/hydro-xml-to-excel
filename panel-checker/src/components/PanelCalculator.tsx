import { type MutableRefObject, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { v4 as uuid } from 'uuid';
import {
  computePanelSummary,
  diversifiedLoad,
  effectiveDemandFactorPercent,
  effectiveLoadAmps,
  provenDemandAmps,
  type PanelCalculationSummary
} from '../lib/calc';
import { formatAmps } from '../lib/units';
import {
  getJurisdiction,
  isUsingDefaultAssumptions,
  resolveJurisdictionDefaults
} from '../lib/jurisdictions';
import {
  convertLoadInputToAmps,
  DEFAULT_PROPOSED_LOAD_TYPE,
  formatTypicalPlaceholder,
  formatUnitLabel,
  getLoadTypePreset,
  getZeroControlCopy,
  isDefaultPresetName,
  isDefaultPresetNote,
  isRemovalLoadType,
  isScreeningUnit,
  LOAD_TYPE_ORDER,
  LOAD_TYPE_PRESETS,
  parseLoadValueText
} from '../lib/loadRules';
import { tryComputeDemandStats, WARN_COMPLETENESS_PERCENT, WARN_CONTIGUOUS_GAP_HOURS } from '../lib/parse';
import {
  AnalysisState,
  JurisdictionId,
  LoadEntry,
  LoadInputUnit,
  PanelInputs,
  PanelVerdict,
  ProposedLoadType
} from '../types';
import InfoBubble from './InfoBubble';
import { relabelDefault, useI18n } from '../content/i18n';
import { trackAnalysisResult } from '../analytics';

interface Props {
  analysis: AnalysisState;
  jurisdictionId: JurisdictionId;
  onCalculationChange?: (inputs: PanelInputs, summary: PanelCalculationSummary) => void;
  onVerdictChange?: (verdict: PanelVerdict) => void;
  sectionRef?: MutableRefObject<HTMLElement | null>;
}

const serviceSizes = [60, 70, 80, 90, 100, 125, 150, 200];

// Survives remounts (e.g. back/forward to /results) so each analysis reports its result once.
const trackedAnalyses = new WeakSet<AnalysisState>();

export default function PanelCalculator({
  analysis,
  jurisdictionId,
  onCalculationChange,
  onVerdictChange,
  sectionRef
}: Props) {
  const { lang, copy, translateError } = useI18n();
  const uploadMode = analysis.mode ?? 'flexible';
  const jurisdiction = useMemo(() => getJurisdiction(jurisdictionId), [jurisdictionId]);
  const initialDefaults = resolveJurisdictionDefaults(jurisdictionId, uploadMode);

  const [inputs, setInputs] = useState<PanelInputs>({
    serviceRating: 100,
    mainBreaker: 100,
    breakerLoadingEnabled: initialDefaults.breakerLoadingEnabled,
    breakerLoadingPercent: initialDefaults.breakerLoadingPercent,
    busRating: 225,
    voltage: 240,
    existingLoads: [],
    newLoads: [],
    existingAdjustmentEnabled: initialDefaults.existingAdjustmentEnabled,
    existingAdjustmentPercent: initialDefaults.existingAdjustmentPercent
  });
  const [reassessedBanner, setReassessedBanner] = useState<{
    jurisdictionId: JurisdictionId;
    adjPercent: number;
    breakerPercent: number;
  } | null>(null);
  const prevJurisdictionRef = useRef<JurisdictionId>(jurisdictionId);

  const manualMode = analysis.source === 'manual' && !!analysis.manualPeak;
  const intervalStats = useMemo(
    () => (!manualMode && analysis.data.length ? tryComputeDemandStats(analysis.data) : null),
    [analysis.data, manualMode]
  );
  const hasCompletenessCaution = Boolean(
    intervalStats &&
      (intervalStats.completenessPercent < WARN_COMPLETENESS_PERCENT ||
        intervalStats.maxGapHours > WARN_CONTIGUOUS_GAP_HOURS)
  );
  const baseline = useMemo(() => {
    if (manualMode && analysis.manualPeak) {
      return analysis.manualPeak.amps;
    }
    return provenDemandAmps(analysis.data);
  }, [analysis, manualMode]);

  const resetKey = useMemo(
    () => `${analysis.source}-${analysis.data.length}-${analysis.manualPeak?.amps ?? 'none'}`,
    [analysis]
  );

  useEffect(() => {
    setInputs((prev) => {
      const baseEntry: LoadEntry = {
        id: prev.existingLoads[0]?.id ?? uuid(),
        name: manualMode ? copy.report.manualPeak : copy.chart.peakLine,
        amps: baseline,
        continuous: false,
        demandFactorPercent: 100
      };
      return {
        ...prev,
        existingLoads: [baseEntry, ...prev.existingLoads.slice(1)]
      };
    });
  }, [baseline, manualMode, resetKey]);

  useEffect(() => {
    if (!manualMode || !analysis.manualPeak) {
      return;
    }
    const manualVoltage = analysis.manualPeak.voltage;
    setInputs((prev) => {
      if (prev.voltage === manualVoltage) {
        return prev;
      }
      const nextNewLoads = prev.newLoads.map((load) => {
        if (load.inputValue === undefined || !load.inputUnit || load.inputUnit === 'A') {
          return load;
        }
        return {
          ...load,
          amps: convertLoadInputToAmps(load.inputValue, load.inputUnit, manualVoltage)
        };
      });
      return { ...prev, voltage: manualVoltage, newLoads: nextNewLoads };
    });
  }, [analysis, manualMode]);

  // Apply jurisdiction defaults when a new dataset is loaded.
  useEffect(() => {
    const defaults = resolveJurisdictionDefaults(jurisdictionId, uploadMode);
    setInputs((prev) => ({
      ...prev,
      ...defaults
    }));
    setReassessedBanner(null);
    prevJurisdictionRef.current = jurisdictionId;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploadMode, resetKey]);

  // Reassess calculation defaults transparently whenever the user switches jurisdiction on Results.
  useEffect(() => {
    if (prevJurisdictionRef.current === jurisdictionId) {
      return;
    }
    prevJurisdictionRef.current = jurisdictionId;
    const defaults = resolveJurisdictionDefaults(jurisdictionId, uploadMode);
    setInputs((prev) => ({
      ...prev,
      ...defaults
    }));
    setReassessedBanner({
      jurisdictionId,
      adjPercent: defaults.existingAdjustmentEnabled ? defaults.existingAdjustmentPercent : 100,
      breakerPercent: defaults.breakerLoadingEnabled ? defaults.breakerLoadingPercent : 100
    });
  }, [jurisdictionId, uploadMode]);

  useEffect(() => {
    setInputs((prev) => {
      const relabelExisting = (items: LoadEntry[]) => {
        let changed = false;
        const next = items.map((item) => {
          const name = relabelDefault(item.name, lang);
          if (name === item.name) return item;
          changed = true;
          return { ...item, name };
        });
        return changed ? next : items;
      };
      const relabelProposed = (items: LoadEntry[]) => {
        let changed = false;
        const next = items.map((item) => {
          const preset = item.loadType ? getLoadTypePreset(item.loadType) : null;
          const nextName =
            !item.name.trim()
              ? item.name
              : preset && isDefaultPresetName(item.name)
                ? preset.defaultName[lang]
                : relabelDefault(item.name, lang);
          const nextNotes =
            preset && isDefaultPresetNote(item.notes)
              ? preset.defaultNote(jurisdictionId)[lang]
              : item.notes;
          if (nextName === item.name && nextNotes === item.notes) return item;
          changed = true;
          return { ...item, name: nextName, notes: nextNotes };
        });
        return changed ? next : items;
      };
      const existingLoads = relabelExisting(prev.existingLoads);
      const newLoads = relabelProposed(prev.newLoads);
      return existingLoads === prev.existingLoads && newLoads === prev.newLoads
        ? prev
        : { ...prev, existingLoads, newLoads };
    });
  }, [lang, jurisdictionId]);

  const summary = useMemo<PanelCalculationSummary>(() => computePanelSummary(inputs, baseline), [inputs, baseline]);
  const verdict = summary.verdict;

  const usingDefaults = useMemo(
    () =>
      isUsingDefaultAssumptions(jurisdictionId, uploadMode, {
        existingAdjustmentEnabled: inputs.existingAdjustmentEnabled,
        existingAdjustmentPercent: inputs.existingAdjustmentPercent,
        breakerLoadingEnabled: inputs.breakerLoadingEnabled,
        breakerLoadingPercent: inputs.breakerLoadingPercent
      }),
    [
      inputs.breakerLoadingEnabled,
      inputs.breakerLoadingPercent,
      inputs.existingAdjustmentEnabled,
      inputs.existingAdjustmentPercent,
      jurisdictionId,
      uploadMode
    ]
  );

  useEffect(() => {
    onVerdictChange?.(verdict);
    onCalculationChange?.(inputs, summary);
  }, [inputs, summary, verdict, onVerdictChange, onCalculationChange]);

  useEffect(() => {
    // Wait for the baseline entry so the first settled verdict is reported, not the empty initial render.
    if (trackedAnalyses.has(analysis) || inputs.existingLoads[0]?.amps !== baseline) {
      return;
    }
    trackedAnalyses.add(analysis);
    const mode = analysis.mode === 'ns-power-smoc' ? 'ns_power' : 'flex';
    const method = manualMode ? 'manual_peak' : 'verified';
    const maxDemand = manualMode && analysis.manualPeak
      ? analysis.manualPeak.amps
      : analysis.data.reduce((max, datum) => Math.max(max, datum.amps), 0);
    trackAnalysisResult({
      mode,
      method,
      jurisdiction: jurisdictionId,
      panelRatingAmps: inputs.mainBreaker,
      maxDemandAmpsRounded: maxDemand ? Math.round(maxDemand / 5) * 5 : undefined,
      upgradeRequired: verdict.status === 'Upgrade'
    });
  }, [analysis, baseline, inputs.existingLoads, inputs.mainBreaker, jurisdictionId, manualMode, verdict]);

  const addLoad = (list: 'existingLoads' | 'newLoads') => {
    setInputs((prev) => {
      if (list === 'newLoads') {
        const preset = getLoadTypePreset(DEFAULT_PROPOSED_LOAD_TYPE);
        return {
          ...prev,
          newLoads: [
            ...prev.newLoads,
            {
              id: uuid(),
              loadType: preset.id,
              // Leave both label (manufacturer/model) and rating completely empty until the user enters them.
              name: '',
              amps: 0,
              inputValue: undefined,
              inputUnit: preset.defaultInputUnit,
              continuous: preset.continuous,
              demandFactorPercent: preset.defaultDemandFactorPercent,
              loadManagedZero: false,
              notes: preset.defaultNote(jurisdictionId)[lang]
            }
          ]
        };
      }
      return {
        ...prev,
        existingLoads: [
          ...prev.existingLoads,
          {
            id: uuid(),
            name: copy.report.loadFallback,
            amps: 0,
            inputValue: undefined,
            inputUnit: 'A',
            continuous: false,
            demandFactorPercent: 100,
            notes: ''
          }
        ]
      };
    });
  };

  const updateLoad = (list: 'existingLoads' | 'newLoads', id: string, value: Partial<LoadEntry>) => {
    setInputs((prev) => ({
      ...prev,
      [list]: prev[list].map((item) => (item.id === id ? { ...item, ...value } : item))
    }));
  };

  const removeLoad = (list: 'existingLoads' | 'newLoads', id: string) => {
    setInputs((prev) => ({
      ...prev,
      [list]: prev[list].filter((item) => item.id !== id)
    }));
  };

  const restoreJurisdictionDefaults = () => {
    const defaults = resolveJurisdictionDefaults(jurisdictionId, uploadMode);
    setInputs((prev) => ({ ...prev, ...defaults }));
  };

  const totalExisting = useMemo(() => diversifiedLoad(inputs.existingLoads), [inputs.existingLoads]);
  const totalNew = summary.proposedLoadsAmps;
  const adjustedExisting = summary.adjustedExistingAmps;
  const limitingBreaker = summary.limitingBreakerAmps;
  const effectiveBreaker = summary.effectiveCapacityAmps;

  const verdictBadge =
    verdict.status === 'OK' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800';

  return (
    <section ref={sectionRef} className="space-y-4 rounded-2xl border border-slate-200 bg-white/95 p-6 shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{copy.calculator.title}</h2>
          <p className="text-sm text-slate-600">
            {manualMode ? copy.calculator.manualIntro : copy.calculator.autoIntro}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <InfoBubble label={copy.calculator.helpLabel} closeLabel={copy.mapper.closeHelp}>
            {copy.help.panel}
          </InfoBubble>
          <span className={`rounded-full px-4 py-1 text-sm font-semibold ${verdictBadge}`}>
            {verdict.status === 'OK' ? copy.calculator.statusOk : copy.calculator.statusUpgrade}
          </span>
        </div>
      </header>

      {hasCompletenessCaution && intervalStats && (
        <div
          role="status"
          className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950"
        >
          <span className="font-semibold">{copy.chart.dataQuality}{copy.colon}</span>
          {copy.chart.completenessValue(
            intervalStats.actualIntervals.toLocaleString(copy.locale),
            intervalStats.expectedIntervals.toLocaleString(copy.locale),
            intervalStats.completenessPercent.toLocaleString(copy.locale, {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1
            })
          )}
          {' — '}
          {copy.chart.completenessDetail(
            intervalStats.missingIntervals.toLocaleString(copy.locale),
            intervalStats.maxGapHours
          )}
        </div>
      )}

      {reassessedBanner && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-xs text-brand-900"
        >
          <p>
            {copy.calculator.reassessedNotice(
              getJurisdiction(reassessedBanner.jurisdictionId).name[lang],
              reassessedBanner.adjPercent,
              reassessedBanner.breakerPercent
            )}
          </p>
          <button
            type="button"
            onClick={() => setReassessedBanner(null)}
            className="font-semibold underline hover:text-brand-700"
          >
            {copy.calculator.dismissNotice}
          </button>
        </div>
      )}

      {!usingDefaults && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
          <span>{copy.calculator.customOverrideNotice}</span>
          <button
            type="button"
            onClick={restoreJurisdictionDefaults}
            className="rounded-full border border-amber-400 bg-white px-3 py-1 font-semibold text-amber-900 hover:bg-amber-100"
          >
            {copy.calculator.restoreDefaults}
          </button>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium text-slate-700">
          {copy.calculator.serviceSize}
          <select
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
            value={inputs.serviceRating}
            onChange={(event) => {
              const value = Number(event.target.value);
              setInputs((prev) => ({ ...prev, serviceRating: value, mainBreaker: value }));
            }}
          >
            {serviceSizes.map((size) => (
              <option key={size} value={size}>
                {size} A
              </option>
            ))}
          </select>
        </label>

        <div className="space-y-2 text-sm font-medium text-slate-700">
          <label className="block">
            {copy.calculator.mainBreaker}
            <input
              type="number"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              value={inputs.mainBreaker}
              onChange={(event) => {
                const value = Number(event.target.value);
                if (Number.isFinite(value)) {
                  setInputs((prev) => ({ ...prev, mainBreaker: Math.max(0, value) }));
                }
              }}
              min={60}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={inputs.breakerLoadingEnabled}
                onChange={(event) =>
                  setInputs((prev) => ({ ...prev, breakerLoadingEnabled: event.target.checked }))
                }
              />
              {copy.calculator.breakerLoading}
            </label>
            <InfoBubble label={copy.calculator.breakerLoadingInfoLabel} closeLabel={copy.mapper.closeHelp}>
              {jurisdiction.terminology.breakerLoadingHelp[lang]}
            </InfoBubble>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={0}
                max={150}
                aria-label={copy.calculator.breakerLoadingPercentLabel}
                className="w-16 rounded-md border border-slate-300 px-2 py-1 text-right"
                value={inputs.breakerLoadingPercent}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  if (Number.isFinite(value)) {
                    setInputs((prev) => ({ ...prev, breakerLoadingPercent: Math.max(0, value) }));
                  }
                }}
                disabled={!inputs.breakerLoadingEnabled}
              />
              <span>%</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <LoadList
          title={jurisdiction.terminology.existingDemandLabel[lang]}
          items={inputs.existingLoads}
          onChange={(id, value) => updateLoad('existingLoads', id, value)}
          onRemove={(id) => removeLoad('existingLoads', id)}
          total={totalExisting}
          lockFirst
          headerExtras={
            <div className="flex items-center gap-2 rounded-full bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700">
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={inputs.existingAdjustmentEnabled}
                  onChange={(event) =>
                    setInputs((prev) => ({ ...prev, existingAdjustmentEnabled: event.target.checked }))
                  }
                />
                {copy.calculator.adjustmentFactor}
              </label>
              <InfoBubble label={copy.calculator.adjustmentFactorInfoLabel} closeLabel={copy.mapper.closeHelp}>
                {jurisdiction.terminology.adjustmentFactorHelp[lang]}
              </InfoBubble>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={0}
                  max={200}
                  aria-label={copy.calculator.adjustmentFactorPercentLabel}
                  className="w-16 rounded-md border border-slate-300 px-2 py-1 text-right"
                  value={inputs.existingAdjustmentPercent}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    if (Number.isFinite(value)) {
                      setInputs((prev) => ({ ...prev, existingAdjustmentPercent: Math.max(0, value) }));
                    }
                  }}
                  disabled={!inputs.existingAdjustmentEnabled}
                />
                <span>%</span>
              </div>
            </div>
          }
          footerText={
            summary.demandFloorApplied
              ? inputs.existingAdjustmentEnabled
                ? `${copy.calculator.diversifiedTotal}${copy.colon}${formatAmps(totalExisting)} A (${copy.calculator.adjustedTo} ${formatAmps(adjustedExisting)} A · ${copy.calculator.flooredAtPeak(formatAmps(summary.evaluatedExistingAmps))})`
                : `${copy.calculator.diversifiedTotal}${copy.colon}${formatAmps(totalExisting)} A (${copy.calculator.flooredAtPeak(formatAmps(summary.evaluatedExistingAmps))})`
              : inputs.existingAdjustmentEnabled
                ? `${copy.calculator.diversifiedTotal}${copy.colon}${formatAmps(totalExisting)} A (${copy.calculator.adjustedTo} ${formatAmps(adjustedExisting)} A)`
                : `${copy.calculator.diversifiedTotal}${copy.colon}${formatAmps(totalExisting)} A`
          }
        />

        <LoadList
          title={copy.calculator.proposedLoads}
          items={inputs.newLoads}
          jurisdictionId={jurisdictionId}
          voltage={inputs.voltage}
          onAdd={() => addLoad('newLoads')}
          onChange={(id, value) => updateLoad('newLoads', id, value)}
          onRemove={(id) => removeLoad('newLoads', id)}
          total={totalNew}
          showAdvancedFields
        />
      </div>

      <div className="space-y-1.5 rounded-2xl bg-slate-50 p-4 text-sm text-slate-700">
        <p className="font-semibold">{copy.calculator.availableMargin}</p>
        <p className="text-2xl font-bold text-slate-900">{formatAmps(verdict.availableMargin)} A</p>
        <p>{translateError(verdict.message)}</p>
        <p className="text-xs text-slate-600">{copy.calculator.nonComplianceNote}</p>
        <p className="pt-1 text-slate-600">
          {copy.calculator.effectiveCapacity}{copy.colon}
          {copy.calculator.capacityDetail(
            formatAmps(effectiveBreaker),
            limitingBreaker,
            summary.effectiveBreakerPercent
          )}
        </p>
        <p className="text-slate-600">
          {jurisdiction.terminology.existingDemandLabel[lang]}{' '}
          {inputs.existingAdjustmentEnabled ? copy.calculator.afterAdjustment : copy.calculator.entered}
          {copy.colon}
          {formatAmps(summary.evaluatedExistingAmps)} A
          {summary.demandFloorApplied
            ? ` (${copy.calculator.flooredAtPeak(formatAmps(summary.baselineDemandAmps))})`
            : ''}{' '}
          · {copy.calculator.additions}
          {copy.colon}
          {formatAmps(totalNew)} A · {jurisdiction.terminology.augmentedLoadLabel[lang]}
          {copy.colon}
          {formatAmps(summary.totalAugmentedAmps)} A ({summary.totalAugmentedKw.toFixed(2)} kW).
        </p>
      </div>
    </section>
  );
}

interface ListProps {
  title: string;
  items: LoadEntry[];
  jurisdictionId?: JurisdictionId;
  voltage?: 120 | 208 | 240;
  onAdd?: () => void;
  onRemove: (id: string) => void;
  onChange: (id: string, value: Partial<LoadEntry>) => void;
  total: number;
  lockFirst?: boolean;
  showAdvancedFields?: boolean;
  headerExtras?: ReactNode;
  footerText?: string;
}

function LoadList({
  title,
  items,
  jurisdictionId = 'CEC',
  voltage = 240,
  onAdd,
  onRemove,
  onChange,
  total,
  lockFirst,
  showAdvancedFields,
  headerExtras,
  footerText
}: ListProps) {
  const { lang, copy } = useI18n();
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});

  useEffect(() => {
    setDraftValues((prev) => {
      const next: Record<string, string> = {};
      items.forEach((item) => {
        const currentDraft = prev[item.id];
        if (!showAdvancedFields) {
          if (
            currentDraft !== undefined &&
            ((currentDraft === '' && item.amps === 0) || Number(currentDraft) === item.amps)
          ) {
            next[item.id] = currentDraft;
          } else {
            next[item.id] = item.amps.toString();
          }
          return;
        }

        const hasExplicitValue = item.inputValue !== undefined;
        const preset = getLoadTypePreset(item.loadType);
        const unit: LoadInputUnit = item.inputUnit ?? preset.defaultInputUnit;
        const expectedValue = hasExplicitValue
          ? isRemovalLoadType(item.loadType)
            ? Math.abs(item.inputValue!)
            : item.inputValue!
          : item.amps !== 0
            ? isRemovalLoadType(item.loadType)
              ? Math.abs(item.amps)
              : item.amps
            : undefined;

        if (expectedValue === undefined) {
          // Keep blank so the light-grey typical placeholder shows without autofilling.
          next[item.id] =
            currentDraft !== undefined && parseLoadValueText(currentDraft, unit, preset.allowedUnits).status !== 'valid'
              ? currentDraft
              : '';
          return;
        }

        if (currentDraft !== undefined) {
          const parsedDraft = parseLoadValueText(currentDraft, unit, preset.allowedUnits);
          if (
            parsedDraft.status === 'invalid' ||
            (parsedDraft.status === 'valid' &&
              parsedDraft.unit === unit &&
              Math.abs((isRemovalLoadType(item.loadType) ? Math.abs(parsedDraft.value) : parsedDraft.value) - expectedValue) <
                1e-9)
          ) {
            next[item.id] = currentDraft;
            return;
          }
        }
        next[item.id] = expectedValue.toString();
      });
      return next;
    });
  }, [items, showAdvancedFields]);

  const handleLoadTypeChange = (item: LoadEntry, nextType: ProposedLoadType) => {
    const preset = getLoadTypePreset(nextType);
    const isBlank = item.inputValue === undefined && item.amps === 0;
    const prevUnit: LoadInputUnit = item.inputUnit ?? 'A';
    const unitSupported = preset.allowedUnits.includes(prevUnit);

    const patch: Partial<LoadEntry> = {
      loadType: nextType,
      demandFactorPercent: preset.defaultDemandFactorPercent,
      continuous: preset.continuous,
      loadManagedZero: false
    };
    if (item.name.trim() && isDefaultPresetName(item.name)) {
      patch.name = preset.defaultName[lang];
    }
    if (isDefaultPresetNote(item.notes)) {
      patch.notes = preset.defaultNote(jurisdictionId)[lang];
    }
    if (isBlank || !unitSupported) {
      // Keep blank (0 A) and adopt the new load type's intuitive unit so its typical placeholder updates cleanly.
      patch.inputUnit = preset.defaultInputUnit;
      patch.inputValue = undefined;
      patch.amps = 0;
      setDraftValues((prev) => ({ ...prev, [item.id]: '' }));
    } else {
      const rawVal = item.inputValue ?? item.amps;
      const normalizedVal = preset.isRemoval ? Math.abs(rawVal) : rawVal < 0 && nextType !== 'custom' ? Math.abs(rawVal) : rawVal;
      patch.inputValue = normalizedVal;
      patch.inputUnit = prevUnit;
      patch.amps = convertLoadInputToAmps(normalizedVal, prevUnit, voltage);
    }
    onChange(item.id, patch);
  };

  const handleUnitChange = (item: LoadEntry, nextUnit: LoadInputUnit) => {
    const loadType: ProposedLoadType = item.loadType ?? 'custom';
    const preset = getLoadTypePreset(loadType);
    const isRemoval = isRemovalLoadType(loadType);
    const currentDraft = draftValues[item.id] ?? '';
    const parsed = parseLoadValueText(currentDraft, nextUnit, preset.allowedUnits);

    if (item.inputValue === undefined && parsed.status !== 'valid') {
      // Still blank: just switch unit so the light-grey typical placeholder reflects the chosen unit.
      onChange(item.id, { inputUnit: nextUnit, inputValue: undefined, amps: 0 });
      return;
    }

    const baseVal = parsed.status === 'valid' ? parsed.value : (item.inputValue ?? item.amps);
    const normalized = isRemoval ? Math.abs(baseVal) : loadType === 'custom' ? baseVal : Math.max(0, baseVal);
    const convertedAmps = convertLoadInputToAmps(normalized, nextUnit, voltage);
    setDraftValues((prev) => ({ ...prev, [item.id]: normalized.toString() }));
    onChange(item.id, {
      inputUnit: nextUnit,
      inputValue: normalized,
      amps: convertedAmps
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold text-slate-700">{title}</p>
          {headerExtras}
        </div>
        {onAdd && (
          <button
            type="button"
            className="rounded-full border border-brand-600 px-3 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50"
            onClick={onAdd}
          >
            {copy.calculator.addLoad}
          </button>
        )}
      </div>

      <div className="space-y-3">
        {items.map((item, index) => {
          if (!showAdvancedFields) {
            const isLockedBaseline = Boolean(lockFirst && index === 0);
            return (
              <div key={item.id} className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm">
                <div className="grid gap-2 sm:grid-cols-[1fr,104px,72px] sm:items-center">
                  <input
                    className="min-w-0 rounded-lg border border-slate-200 px-3 py-2"
                    aria-label={copy.calculator.loadNameLabel}
                    value={item.name}
                    onChange={(event) => onChange(item.id, { name: event.target.value })}
                    placeholder={copy.calculator.loadPlaceholder}
                  />
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      step="0.1"
                      readOnly={isLockedBaseline}
                      title={
                        isLockedBaseline
                          ? `${formatAmps(item.amps, 2)} A — ${copy.calculator.baselineLockedHint}`
                          : undefined
                      }
                      aria-label={copy.calculator.loadAmpsLabel}
                      className={`w-full min-w-0 rounded-lg border border-slate-200 px-2.5 py-2 text-right ${
                        isLockedBaseline ? 'bg-slate-50 text-slate-600' : ''
                      }`}
                      value={isLockedBaseline ? formatAmps(item.amps) : (draftValues[item.id] ?? item.amps.toString())}
                      onChange={(event) => {
                        if (isLockedBaseline) {
                          return;
                        }
                        const value = event.target.value;
                        setDraftValues((prev) => ({ ...prev, [item.id]: value }));
                        if (value === '') {
                          onChange(item.id, { amps: 0 });
                          return;
                        }
                        const parsed = Number(value);
                        if (Number.isFinite(parsed)) {
                          onChange(item.id, { amps: Math.max(0, parsed) });
                        }
                      }}
                    />
                    <span className="text-xs font-medium text-slate-500">A</span>
                  </div>
                  <button
                    type="button"
                    className={`text-xs font-medium text-rose-600 hover:underline ${isLockedBaseline ? 'pointer-events-none opacity-20' : ''}`}
                    onClick={() => onRemove(item.id)}
                    disabled={isLockedBaseline}
                  >
                    {copy.calculator.remove}
                  </button>
                </div>
              </div>
            );
          }

          const loadType: ProposedLoadType = item.loadType ?? 'custom';
          const preset = getLoadTypePreset(loadType);
          const isRemoval = preset.isRemoval;
          const zeroControl = getZeroControlCopy(loadType, jurisdictionId);
          const unit: LoadInputUnit = preset.allowedUnits.includes(item.inputUnit ?? preset.defaultInputUnit)
            ? (item.inputUnit ?? preset.defaultInputUnit)
            : preset.defaultInputUnit;
          const effAmps = effectiveLoadAmps(item);
          const effDf = effectiveDemandFactorPercent(item);
          const isNegativeEffective = effAmps < 0;
          const isBlank = item.inputValue === undefined && item.amps === 0;
          const signedConvertedAmps = isRemoval ? -Math.abs(item.amps) : item.amps;
          const guide = preset.sizingGuide;

          return (
            <div
              key={item.id}
              className={`space-y-3 rounded-xl border p-3.5 text-sm ${
                isRemoval
                  ? 'border-amber-300 bg-amber-50/30'
                  : item.loadManagedZero
                    ? 'border-emerald-200 bg-emerald-50/30'
                    : 'border-slate-200 bg-white'
              }`}
            >
              {/* Row 1: Structured load type selector + Sizing Guide InfoBubble + Remove button */}
              <div className="flex items-end justify-between gap-2">
                <div className="min-w-0 flex-1 text-xs font-medium text-slate-600">
                  <div className="flex items-center justify-between gap-1">
                    <label htmlFor={`load-type-${item.id}`} className="block">
                      {copy.calculator.loadTypeLabel}
                    </label>
                    <InfoBubble
                      label={`${copy.calculator.sizingGuideLabel} — ${preset.label[lang]}`}
                      closeLabel={copy.mapper.closeHelp}
                      panelClassName="w-[min(34rem,calc(100vw-2rem))]"
                    >
                      <div className="space-y-2.5 text-xs leading-5 text-slate-700">
                        <p className="font-semibold text-[#0F2941]">{guide.title[lang]}</p>
                        <p>{guide.intro[lang]}</p>
                        <div className="overflow-x-auto rounded-lg border border-slate-200">
                          <table className="w-full border-collapse text-left text-[11px]">
                            <thead className="bg-slate-100 text-[#0F2941]">
                              <tr>
                                {guide.headers.map((header, hIdx) => (
                                  <th key={hIdx} className="border-b border-slate-200 px-2 py-1.5 font-semibold">
                                    {header[lang]}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {guide.rows.map((row, rIdx) => (
                                <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}>
                                  {row.map((cell, cIdx) => (
                                    <td key={cIdx} className="border-b border-slate-100 px-2 py-1 text-slate-800">
                                      {typeof cell === 'string' ? cell : cell[lang]}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        {guide.highlight && (
                          <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 font-medium text-emerald-950">
                            {guide.highlight[lang]}
                          </p>
                        )}
                        <p className="font-semibold text-amber-900">{guide.mcaReminder[lang]}</p>
                      </div>
                    </InfoBubble>
                  </div>
                  <select
                    id={`load-type-${item.id}`}
                    aria-label={copy.calculator.loadTypeLabel}
                    value={loadType}
                    onChange={(event) => handleLoadTypeChange(item, event.target.value as ProposedLoadType)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-medium text-slate-900"
                  >
                    {LOAD_TYPE_ORDER.map((id) => (
                      <option key={id} value={id}>
                        {LOAD_TYPE_PRESETS[id].label[lang]}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  className="shrink-0 pb-2 text-xs font-semibold text-rose-600 hover:underline"
                  onClick={() => onRemove(item.id)}
                >
                  {copy.calculator.remove}
                </button>
              </div>

              {/* Row 2: Manufacturer/Model label + Known Value & Device Unit (blank until entered) */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-start">
                <label className="text-xs font-medium text-slate-600 sm:col-span-6">
                  <span className="block">{copy.calculator.loadNameLabel}</span>
                  <input
                    className="mt-1 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:italic placeholder:text-slate-400"
                    aria-label={copy.calculator.loadNameLabel}
                    value={item.name}
                    onChange={(event) => onChange(item.id, { name: event.target.value })}
                    placeholder={preset.namePlaceholder[lang]}
                  />
                </label>

                <div className="text-xs font-medium text-slate-600 sm:col-span-6">
                  <label htmlFor={`load-val-${item.id}`} className="block">
                    {isRemoval ? copy.calculator.removedValueLabel : copy.calculator.loadValueLabel}
                  </label>
                  <div className="mt-1 flex items-center gap-1.5">
                    {isRemoval && (
                      <span
                        aria-hidden
                        className="inline-flex h-9 items-center rounded-lg border border-amber-300 bg-amber-100 px-2 text-sm font-bold text-amber-900"
                      >
                        −
                      </span>
                    )}
                    <input
                      id={`load-val-${item.id}`}
                      type="text"
                      inputMode="decimal"
                      aria-label={isRemoval ? copy.calculator.removedValueLabel : copy.calculator.loadValueLabel}
                      placeholder={formatTypicalPlaceholder(loadType, unit, lang)}
                      className={`w-full min-w-0 rounded-lg border bg-white px-2.5 py-2 text-right text-sm text-slate-900 placeholder:italic placeholder:text-slate-400 ${
                        isBlank && !item.loadManagedZero ? 'border-amber-300' : 'border-slate-200'
                      }`}
                      value={draftValues[item.id] ?? ''}
                      onChange={(event) => {
                        const raw = event.target.value;
                        setDraftValues((prev) => ({ ...prev, [item.id]: raw }));
                        const parsed = parseLoadValueText(raw, unit, preset.allowedUnits);
                        if (parsed.status === 'empty') {
                          onChange(item.id, { inputValue: undefined, amps: 0 });
                          return;
                        }
                        if (parsed.status === 'valid') {
                          const normalized = isRemoval
                            ? Math.abs(parsed.value)
                            : loadType === 'custom'
                              ? parsed.value
                              : Math.max(0, parsed.value);
                          const nextUnit = parsed.unit;
                          onChange(item.id, {
                            inputValue: normalized,
                            inputUnit: nextUnit,
                            amps: convertLoadInputToAmps(normalized, nextUnit, voltage)
                          });
                        }
                      }}
                      onBlur={() => {
                        const raw = draftValues[item.id] ?? '';
                        const parsed = parseLoadValueText(raw, unit, preset.allowedUnits);
                        if (parsed.status === 'empty') {
                          setDraftValues((prev) => ({ ...prev, [item.id]: '' }));
                          return;
                        }
                        if (parsed.status === 'valid') {
                          const normalized = isRemoval
                            ? Math.abs(parsed.value)
                            : loadType === 'custom'
                              ? parsed.value
                              : Math.max(0, parsed.value);
                          setDraftValues((prev) => ({ ...prev, [item.id]: normalized.toString() }));
                        }
                      }}
                    />
                    <select
                      aria-label={copy.calculator.loadUnitLabel}
                      value={unit}
                      onChange={(event) => handleUnitChange(item, event.target.value as LoadInputUnit)}
                      className="h-9 shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-700"
                    >
                      {preset.allowedUnits.map((u) => (
                        <option key={u} value={u}>
                          {formatUnitLabel(u, lang)}
                        </option>
                      ))}
                    </select>
                  </div>
                  {!isBlank && unit !== 'A' && (
                    <p
                      className={`mt-1 text-right text-[11px] font-medium ${
                        isScreeningUnit(unit) ? 'text-amber-800' : 'text-brand-700'
                      }`}
                    >
                      {isScreeningUnit(unit)
                        ? copy.calculator.screeningAmpsHint(formatAmps(signedConvertedAmps))
                        : copy.calculator.convertedAmpsHint(formatAmps(signedConvertedAmps), voltage)}
                    </p>
                  )}
                  {isBlank && (
                    <p className="mt-1 text-[11px] text-slate-400">
                      {copy.calculator.typicalNotIncludedHint}
                    </p>
                  )}
                </div>
              </div>

              {/* Row 3: Stacked Demand Factor (%) + Code/Basis Notes (guaranteed zero overlap in EN & FR) */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                <label className="text-xs font-medium text-slate-600 sm:col-span-5">
                  <span className="block">{copy.calculator.demandFactorLabel}</span>
                  <div className="mt-1 flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      max={200}
                      disabled={Boolean(item.loadManagedZero)}
                      aria-label={copy.calculator.demandFactorLabel}
                      className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-right text-sm text-slate-800 disabled:bg-slate-100 disabled:text-slate-500"
                      value={effDf}
                      onChange={(event) => {
                        const parsed = Number(event.target.value);
                        if (Number.isFinite(parsed)) {
                          onChange(item.id, { demandFactorPercent: Math.max(0, Math.min(200, parsed)) });
                        }
                      }}
                    />
                    <span className="shrink-0 text-xs font-semibold text-slate-500">%</span>
                  </div>
                </label>

                <label className="text-xs font-medium text-slate-600 sm:col-span-7">
                  <span className="block">{copy.calculator.loadNotesLabel}</span>
                  <input
                    type="text"
                    aria-label={copy.calculator.loadNotesLabel}
                    placeholder={copy.calculator.loadNotesPlaceholder}
                    value={item.notes ?? ''}
                    onChange={(event) => onChange(item.id, { notes: event.target.value })}
                    className="mt-1 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
                  />
                </label>
              </div>

              {/* Row 4: Jurisdiction-aware EVEMS / EMS / Interlock checkbox (sets contribution to 0 A) */}
              {zeroControl && (
                <label
                  className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-xs leading-relaxed ${
                    loadType === 'ev-charger'
                      ? 'border-emerald-300 bg-emerald-50/70 font-medium text-emerald-950'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-brand-600"
                    checked={Boolean(item.loadManagedZero)}
                    onChange={(event) => onChange(item.id, { loadManagedZero: event.target.checked })}
                  />
                  <span>{zeroControl.checkboxLabel[lang]}</span>
                </label>
              )}

              {/* Row 5: Calculated contribution + concise code rule guidance */}
              <div className="space-y-1.5 border-t border-slate-100 pt-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-slate-600">{preset.inputPrompt[lang]}</span>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 font-semibold ${
                      item.loadManagedZero
                        ? 'bg-emerald-100 text-emerald-800'
                        : isBlank
                          ? 'bg-amber-50 text-amber-800'
                          : isNegativeEffective
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-slate-100 text-slate-800'
                    }`}
                  >
                    {item.loadManagedZero
                      ? `${copy.calculator.effectiveContribution}${copy.colon}${copy.calculator.zeroManagedBadge}`
                      : isBlank
                        ? copy.calculator.enterValueBadge
                        : `${copy.calculator.effectiveContribution}${copy.colon}${formatAmps(effAmps)} A`}
                  </span>
                </div>
                <p className="leading-relaxed text-slate-500">{preset.ruleGuidance[lang]}</p>
                {(preset.removalWarning || isNegativeEffective) && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 leading-relaxed text-amber-950">
                    {(preset.removalWarning ?? LOAD_TYPE_PRESETS['removed-other'].removalWarning)![lang]}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-xs uppercase tracking-wide text-slate-500">
        {footerText ?? `${copy.calculator.diversifiedTotal}${copy.colon}${formatAmps(total)} A`}
      </p>
    </div>
  );
}
