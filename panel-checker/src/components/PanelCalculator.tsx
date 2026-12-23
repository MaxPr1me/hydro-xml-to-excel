import { type MutableRefObject, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { v4 as uuid } from 'uuid';
import {
  computePanelSummary,
  diversifiedLoad,
  effectiveDemandFactorPercent,
  provenDemandAmps,
  type PanelCalculationSummary
} from '../lib/calc';
import {
  getJurisdiction,
  isUsingDefaultAssumptions,
  resolveJurisdictionDefaults
} from '../lib/jurisdictions';
import { AnalysisState, JurisdictionId, LoadEntry, PanelInputs, PanelVerdict } from '../types';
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
  const baseline = useMemo(() => {
    if (manualMode && analysis.manualPeak) {
      return Number(analysis.manualPeak.amps.toFixed(1));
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
    setInputs((prev) => (prev.voltage === manualVoltage ? prev : { ...prev, voltage: manualVoltage }));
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
      const relabel = (items: LoadEntry[]) => {
        let changed = false;
        const next = items.map((item) => {
          const name = relabelDefault(item.name, lang);
          if (name === item.name) return item;
          changed = true;
          return { ...item, name };
        });
        return changed ? next : items;
      };
      const existingLoads = relabel(prev.existingLoads);
      const newLoads = relabel(prev.newLoads);
      return existingLoads === prev.existingLoads && newLoads === prev.newLoads ? prev : { ...prev, existingLoads, newLoads };
    });
  }, [lang]);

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
    setInputs((prev) => ({
      ...prev,
      [list]: [
        ...prev[list],
        {
          id: uuid(),
          name: list === 'newLoads' ? copy.calculator.proposedLoads : copy.report.loadFallback,
          amps: 10,
          continuous: false,
          demandFactorPercent: 100,
          notes: ''
        }
      ]
    }));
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

      <div className="grid gap-6 md:grid-cols-2">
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
            inputs.existingAdjustmentEnabled
              ? `${copy.calculator.diversifiedTotal}${copy.colon}${totalExisting.toFixed(1)} A (${copy.calculator.adjustedTo} ${adjustedExisting.toFixed(1)} A)`
              : `${copy.calculator.diversifiedTotal}${copy.colon}${totalExisting.toFixed(1)} A`
          }
        />

        <LoadList
          title={copy.calculator.proposedLoads}
          items={inputs.newLoads}
          onAdd={() => addLoad('newLoads')}
          onChange={(id, value) => updateLoad('newLoads', id, value)}
          onRemove={(id) => removeLoad('newLoads', id)}
          total={totalNew}
          showAdvancedFields
        />
      </div>

      <div className="space-y-1.5 rounded-2xl bg-slate-50 p-4 text-sm text-slate-700">
        <p className="font-semibold">{copy.calculator.availableMargin}</p>
        <p className="text-2xl font-bold text-slate-900">{verdict.availableMargin.toFixed(1)} A</p>
        <p>{translateError(verdict.message)}</p>
        <p className="text-xs text-slate-600">{copy.calculator.nonComplianceNote}</p>
        <p className="pt-1 text-slate-600">
          {copy.calculator.effectiveCapacity}{copy.colon}
          {copy.calculator.capacityDetail(
            effectiveBreaker.toFixed(1),
            limitingBreaker,
            summary.effectiveBreakerPercent
          )}
        </p>
        <p className="text-slate-600">
          {jurisdiction.terminology.existingDemandLabel[lang]}{' '}
          {inputs.existingAdjustmentEnabled ? copy.calculator.afterAdjustment : copy.calculator.entered}
          {copy.colon}
          {summary.evaluatedExistingAmps.toFixed(1)} A · {copy.calculator.additions}
          {copy.colon}
          {totalNew.toFixed(1)} A · {jurisdiction.terminology.augmentedLoadLabel[lang]}
          {copy.colon}
          {summary.totalAugmentedAmps.toFixed(1)} A ({summary.totalAugmentedKw.toFixed(2)} kW).
        </p>
      </div>
    </section>
  );
}

interface ListProps {
  title: string;
  items: LoadEntry[];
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
  onAdd,
  onRemove,
  onChange,
  total,
  lockFirst,
  showAdvancedFields,
  headerExtras,
  footerText
}: ListProps) {
  const { copy } = useI18n();
  const [draftAmpValues, setDraftAmpValues] = useState<Record<string, string>>({});

  useEffect(() => {
    setDraftAmpValues((prev) => {
      const next: Record<string, string> = {};
      items.forEach((item) => {
        const currentDraft = prev[item.id];
        if (
          currentDraft !== undefined &&
          ((currentDraft === '' && item.amps === 0) || Number(currentDraft) === item.amps)
        ) {
          next[item.id] = currentDraft;
        } else {
          next[item.id] = item.amps.toString();
        }
      });
      return next;
    });
  }, [items]);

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
            className="rounded-full border border-brand-600 px-3 py-1 text-xs font-semibold text-brand-700"
            onClick={onAdd}
          >
            {copy.calculator.addLoad}
          </button>
        )}
      </div>

      <div className="space-y-2">
        {items.map((item, index) => (
          <div key={item.id} className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm">
            <div className="grid gap-2 sm:grid-cols-[1fr,104px,72px] sm:items-center">
              <input
                className="rounded-lg border border-slate-200 px-3 py-2"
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
                  aria-label={copy.calculator.loadAmpsLabel}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-right"
                  value={draftAmpValues[item.id] ?? item.amps.toString()}
                  onChange={(event) => {
                    const value = event.target.value;
                    setDraftAmpValues((prev) => ({ ...prev, [item.id]: value }));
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
                className={`text-xs font-medium text-rose-600 hover:underline ${lockFirst && index === 0 ? 'pointer-events-none opacity-20' : ''}`}
                onClick={() => onRemove(item.id)}
                disabled={lockFirst && index === 0}
              >
                {copy.calculator.remove}
              </button>
            </div>
            {showAdvancedFields && (
              <div className="grid gap-2 sm:grid-cols-[136px,1fr] sm:items-center">
                <label className="flex items-center gap-1.5 text-xs text-slate-600">
                  <span className="whitespace-nowrap">{copy.calculator.demandFactorLabel}</span>
                  <input
                    type="number"
                    min={0}
                    max={200}
                    aria-label={copy.calculator.demandFactorLabel}
                    className="w-16 rounded-md border border-slate-200 px-2 py-1 text-right text-slate-800"
                    value={effectiveDemandFactorPercent(item)}
                    onChange={(event) => {
                      const parsed = Number(event.target.value);
                      if (Number.isFinite(parsed)) {
                        onChange(item.id, { demandFactorPercent: Math.max(0, Math.min(200, parsed)) });
                      }
                    }}
                  />
                </label>
                <input
                  type="text"
                  aria-label={copy.calculator.loadNotesLabel}
                  placeholder={copy.calculator.loadNotesPlaceholder}
                  value={item.notes ?? ''}
                  onChange={(event) => onChange(item.id, { notes: event.target.value })}
                  className="rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-700"
                />
              </div>
            )}
          </div>
        ))}
      </div>

      <p className="text-xs uppercase tracking-wide text-slate-500">
        {footerText ?? `${copy.calculator.diversifiedTotal}${copy.colon}${total.toFixed(1)} A`}
      </p>
    </div>
  );
}
