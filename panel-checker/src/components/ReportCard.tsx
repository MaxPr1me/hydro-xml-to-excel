import { type MutableRefObject, useEffect, useMemo, useState } from 'react';
import { AnalysisState, JurisdictionId, PanelInputs, ReportAdminPrefill } from '../types';
import type { PanelCalculationSummary } from '../lib/calc';
import { effectiveDemandFactorPercent, effectiveLoadAmps } from '../lib/calc';
import { getJurisdiction } from '../lib/jurisdictions';
import { formatUnitLabel, getLoadTypePreset } from '../lib/loadRules';
import {
  hasActiveReverseFlow,
  hasBidirectionalIndicator,
  tryComputeDemandStats,
  WARN_COMPLETENESS_PERCENT,
  WARN_CONTIGUOUS_GAP_HOURS
} from '../lib/parse';
import { formatAmps } from '../lib/units';
import { buildEngineeringReportModel } from '../lib/reportModel';
import { buildEngineeringPdfBlob } from '../lib/pdfReport';
import { trackAnalysisError, trackSummaryDownload } from '../analytics';
import { useI18n } from '../content/i18n';

interface Props {
  analysis: AnalysisState;
  jurisdictionId: JurisdictionId;
  panelInputs: PanelInputs;
  summary: PanelCalculationSummary;
  reportSectionRef?: MutableRefObject<HTMLElement | null>;
}

export default function ReportCard({
  analysis,
  jurisdictionId,
  panelInputs,
  summary,
  reportSectionRef
}: Props) {
  const { lang, copy, formatDate, translateError } = useI18n();
  const [exportError, setExportError] = useState<string | null>(null);
  const [showPrefill, setShowPrefill] = useState(false);
  const [prefill, setPrefill] = useState<ReportAdminPrefill>({});

  const jurisdiction = useMemo(() => getJurisdiction(jurisdictionId), [jurisdictionId]);
  const verdict = summary.verdict;
  const data = analysis.data;
  const stats = useMemo(() => tryComputeDemandStats(data), [data]);
  const manualMode = analysis.source === 'manual' && !!analysis.manualPeak;
  const hasIntervalData = analysis.source === 'file' && analysis.data.length > 0;
  const derFlags = analysis.bidirectionalFlags;
  const hasDerWarning = hasIntervalData && hasBidirectionalIndicator(derFlags);
  const hasActiveDer = hasActiveReverseFlow(derFlags);

  // Keep utility/role prefill valid when jurisdiction or language changes.
  useEffect(() => {
    setPrefill((prev) => ({
      ...prev,
      utilityName: undefined,
      preparerRole: undefined
    }));
  }, [jurisdictionId, lang]);

  const updatePrefill = (patch: Partial<ReportAdminPrefill>) => {
    setPrefill((prev) => ({ ...prev, ...patch }));
  };

  const downloadReport = () => {
    setExportError(null);
    try {
      const model = buildEngineeringReportModel({
        analysis,
        jurisdictionId,
        inputs: panelInputs,
        lang,
        prefill
      });
      const pdf = buildEngineeringPdfBlob(model);

      const link = document.createElement('a');
      const url = URL.createObjectURL(pdf);
      link.href = url;
      link.download =
        lang === 'fr'
          ? `leep-spark-calcul-charge-${jurisdictionId}-${lang}.pdf`
          : `leep-spark-load-calculation-${jurisdictionId}-${lang}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      // Revoking immediately can cancel the download in Safari/Firefox before it starts.
      window.setTimeout(() => URL.revokeObjectURL(url), 40_000);
      trackSummaryDownload({ format: 'pdf', method: manualMode ? 'manual_peak' : 'verified', hasData: hasIntervalData });
    } catch (error) {
      setExportError((error as Error)?.message || 'Unable to generate the PDF report.');
      trackAnalysisError({ stage: 'report', errorCode: 'REPORT_EXPORT_FAILED' });
      console.error('Failed to generate report PDF', error);
    }
  };

  const verdictLabel = verdict.status === 'OK' ? copy.calculator.statusOk : copy.calculator.statusUpgrade;

  return (
    <section ref={reportSectionRef} className="space-y-4 rounded-2xl border border-slate-200 bg-white/95 p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-slate-900">{copy.report.title}</h2>
          <p className="text-sm text-slate-600">{copy.report.subtitle}</p>
          <p className="text-xs text-slate-500">{copy.report.pdfInfoNote}</p>
        </div>
        <button
          type="button"
          onClick={downloadReport}
          className="rounded-full bg-[#0F2941] px-5 py-2.5 text-sm font-semibold text-white shadow transition hover:bg-brand-800"
          data-export-exclude="true"
        >
          {copy.report.download}
        </button>
      </div>
      {exportError && (
        <p role="alert" className="text-sm text-rose-600" data-export-exclude="true">
          {translateError(exportError)}
        </p>
      )}

      {stats && (
        <dl className="grid gap-4 sm:grid-cols-2">
          <Stat label={copy.report.coverage} value={`${formatDate(stats.start)} — ${formatDate(stats.end)}`} />
          <Stat label={copy.report.cadence} value={copy.report.cadenceData(stats.cadenceMinutes)} />
          <Stat label={copy.report.peakAmps} value={`${formatAmps(stats.maxAmps)} A`} />
          <Stat
            label={copy.chart.dataQuality}
            value={copy.chart.completenessValue(
              stats.actualIntervals.toLocaleString(copy.locale),
              stats.expectedIntervals.toLocaleString(copy.locale),
              stats.completenessPercent.toLocaleString(copy.locale, {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1
              })
            )}
            note={
              stats.completenessPercent < WARN_COMPLETENESS_PERCENT || stats.maxGapHours > WARN_CONTIGUOUS_GAP_HOURS
                ? copy.chart.completenessDetail(
                    stats.missingIntervals.toLocaleString(copy.locale),
                    stats.maxGapHours
                  )
                : undefined
            }
          />
          <Stat
            className={
              hasDerWarning && derFlags?.peakReverseExportAmps && derFlags.peakReverseExportAmps > 0
                ? ''
                : 'sm:col-span-2'
            }
            label={copy.report.verdict}
            value={`${verdictLabel} (${formatAmps(verdict.availableMargin)} A ${copy.report.margin})`}
          />
          {hasDerWarning && derFlags?.peakReverseExportAmps && derFlags.peakReverseExportAmps > 0 && (
            <Stat
              label={copy.report.peakReverseExport}
              value={
                derFlags.peakReverseExportKw
                  ? `${formatAmps(derFlags.peakReverseExportAmps)} A (${derFlags.peakReverseExportKw.toFixed(2)} kW)`
                  : `${formatAmps(derFlags.peakReverseExportAmps)} A`
              }
              note={copy.report.peakReverseExportNote}
            />
          )}
        </dl>
      )}
      {!stats && !manualMode && (
        <dl className="grid gap-4 sm:grid-cols-2">
          <Stat
            label={copy.report.verdict}
            value={`${verdictLabel} (${formatAmps(verdict.availableMargin)} A ${copy.report.margin})`}
          />
        </dl>
      )}
      {manualMode && analysis.manualPeak && (
        <dl className="grid gap-4 sm:grid-cols-2">
          <Stat label={copy.report.manualPeak} value={analysis.manualPeak.kwh.toString()} />
          <Stat label={copy.report.manualCadence} value={copy.report.manualCadenceValue(analysis.manualPeak.intervalMinutes)} />
          <Stat label={copy.report.manualAmps} value={`${formatAmps(analysis.manualPeak.amps)} A`} />
          <Stat
            label={copy.report.verdict}
            value={`${verdictLabel} (${formatAmps(verdict.availableMargin)} A ${copy.report.margin})`}
          />
        </dl>
      )}

      <div className="rounded-xl border border-slate-200 p-4">
        <p className="text-xs uppercase tracking-wide text-slate-500">{copy.calculator.proposedLoads}</p>
        {(() => {
          const activeLoads = verdict.proposedLoads.filter(
            (load) => !(load.inputValue === undefined && load.amps === 0 && !load.loadManagedZero)
          );
          if (!activeLoads.length) {
            return <p className="mt-2 text-sm text-slate-600">{copy.report.noLoads}</p>;
          }
          return (
            <ul className="mt-2 space-y-1.5 text-sm text-slate-700">
              {activeLoads.map((load, index) => {
                const df = effectiveDemandFactorPercent(load);
                const eff = effectiveLoadAmps(load);
                const displayName =
                  load.name?.trim() ||
                  (load.loadType ? getLoadTypePreset(load.loadType).defaultName[lang] : copy.report.loadFallback);
                return (
                  <li key={`${displayName}-${index}`} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {displayName}
                      {load.inputValue !== undefined && load.inputUnit && load.inputUnit !== 'A' ? (
                        <span className="ml-1.5 text-xs text-slate-500">
                          ({load.inputValue} {formatUnitLabel(load.inputUnit, lang)})
                        </span>
                      ) : null}
                      {load.loadManagedZero ? (
                        <span className="ml-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-xs font-medium text-emerald-800">
                          {copy.calculator.zeroManagedBadge}
                        </span>
                      ) : df !== 100 ? (
                        <span className="ml-1.5 text-xs text-slate-500">({df}%)</span>
                      ) : null}
                      {load.notes?.trim() ? <span className="ml-2 text-xs text-slate-500">— {load.notes.trim()}</span> : null}
                    </span>
                    <span className={`font-semibold ${eff < 0 ? 'text-amber-800' : 'text-slate-900'}`}>
                      {formatAmps(eff)} A
                    </span>
                  </li>
                );
              })}
            </ul>
          );
        })()}
      </div>

      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4" data-export-exclude="true">
        <button
          type="button"
          onClick={() => setShowPrefill((prev) => !prev)}
          aria-expanded={showPrefill}
          className="flex w-full items-center justify-between text-left text-xs font-semibold text-[#0F2941]"
        >
          <span>{copy.report.prefillToggle}</span>
          <span>{showPrefill ? '▲' : '▼'}</span>
        </button>

        {showPrefill && (
          <div className="mt-3 space-y-3">
            <p className="text-xs text-slate-600">{copy.report.prefillHint}</p>
            <div className="grid gap-3 text-xs sm:grid-cols-2">
              <label className="font-medium text-slate-700">
                {copy.report.prefillProjectAddress}
                <textarea
                  rows={2}
                  value={prefill.projectAddress ?? ''}
                  onChange={(e) => updatePrefill({ projectAddress: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                />
              </label>
              <label className="font-medium text-slate-700">
                {copy.report.prefillWorkDescription}
                <textarea
                  rows={2}
                  value={prefill.descriptionOfWork ?? ''}
                  onChange={(e) => updatePrefill({ descriptionOfWork: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                />
              </label>
              <label className="font-medium text-slate-700">
                {copy.report.prefillPermitRef}
                <input
                  type="text"
                  value={prefill.permitReference ?? ''}
                  onChange={(e) => updatePrefill({ permitReference: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                />
              </label>
              <label className="font-medium text-slate-700">
                {copy.report.prefillSiteContact}
                <input
                  type="text"
                  value={prefill.siteContact ?? ''}
                  onChange={(e) => updatePrefill({ siteContact: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                />
              </label>
              <label className="font-medium text-slate-700">
                {copy.report.prefillUtility}
                <select
                  value={prefill.utilityName ?? jurisdiction.utilities[0]?.label[lang] ?? ''}
                  onChange={(e) => updatePrefill({ utilityName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                >
                  {jurisdiction.utilities.map((u) => (
                    <option key={u.id} value={u.label[lang]}>
                      {u.label[lang]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="font-medium text-slate-700">
                {copy.report.prefillUtilityOther}
                <input
                  type="text"
                  value={prefill.utilityOther ?? ''}
                  onChange={(e) => updatePrefill({ utilityOther: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                />
              </label>
              <label className="font-medium text-slate-700">
                {copy.report.prefillPreparerName}
                <input
                  type="text"
                  value={prefill.preparerName ?? ''}
                  onChange={(e) => updatePrefill({ preparerName: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                />
              </label>
              <label className="font-medium text-slate-700">
                {copy.report.prefillPreparerOrg}
                <input
                  type="text"
                  value={prefill.preparerOrganization ?? ''}
                  onChange={(e) => updatePrefill({ preparerOrganization: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                />
              </label>
              <label className="font-medium text-slate-700">
                {copy.report.prefillPreparerRole}
                <select
                  value={
                    prefill.preparerRole ??
                    jurisdiction.preparer.roles.find((r) => r.id === jurisdiction.preparer.defaultRoleId)?.label[lang] ??
                    jurisdiction.preparer.roles[0]?.label[lang] ??
                    ''
                  }
                  onChange={(e) => updatePrefill({ preparerRole: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                >
                  {jurisdiction.preparer.roles.map((r) => (
                    <option key={r.id} value={r.label[lang]}>
                      {r.label[lang]}
                    </option>
                  ))}
                </select>
              </label>
              {jurisdiction.preparer.includeLicenceField ? (
                <label className="font-medium text-slate-700">
                  {jurisdiction.preparer.licenceLabel[lang]}
                  <input
                    type="text"
                    value={prefill.preparerLicence ?? ''}
                    onChange={(e) => updatePrefill({ preparerLicence: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                  />
                </label>
              ) : (
                <label className="font-medium text-slate-700">
                  {copy.report.prefillPreparerRoleOther}
                  <input
                    type="text"
                    value={prefill.preparerRoleOther ?? ''}
                    onChange={(e) => updatePrefill({ preparerRoleOther: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                  />
                </label>
              )}
            </div>
            <label className="block text-xs font-medium text-slate-700">
              {copy.report.prefillAdminNotes}
              <textarea
                rows={2}
                value={prefill.administrativeNotes ?? ''}
                onChange={(e) => updatePrefill({ administrativeNotes: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
              />
            </label>
          </div>
        )}
      </div>

      {hasDerWarning && (
        <div role="note" className="rounded-xl border border-amber-400 bg-amber-50 p-3.5 text-xs font-medium text-amber-950">
          {hasActiveDer ? copy.report.derDisclaimerActive : copy.report.derDisclaimerNetColumn}
        </div>
      )}

      <p className={`text-xs ${manualMode ? 'text-amber-700' : 'text-slate-500'}`}>
        {translateError(manualMode ? copy.report.manualDisclaimer : copy.report.toolDisclaimer)}
      </p>
    </section>
  );
}

function Stat({
  label,
  value,
  note,
  className = ''
}: {
  label: string;
  value: string;
  note?: string;
  className?: string;
}) {
  return (
    <div className={`rounded-xl border border-slate-200 p-4 ${className}`.trim()}>
      <dt className="text-xs uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="text-lg font-semibold text-slate-900">{value}</dd>
      {note && <p className="mt-0.5 text-xs font-medium text-amber-800">{note}</p>}
    </div>
  );
}
