import { useState } from 'react';
import Uploader, { type UploadMetadata } from '../components/Uploader';
import Mapper from '../components/Mapper';
import JurisdictionSelector from '../components/JurisdictionSelector';
import { AnalysisState, CsvPreview, JurisdictionId, UploadMode } from '../types';
import type { MappingResult } from '../lib/parse';
import { useI18n } from '../content/i18n';
import { convertToAmps, formatAmps } from '../lib/units';
import {
  trackAnalysisRun,
  trackMappingCompleted,
  trackModeSelected
} from '../analytics';

interface Props {
  jurisdictionId: JurisdictionId;
  onJurisdictionChange: (next: JurisdictionId) => void;
  onAnalysisReady: (analysis: AnalysisState) => void;
}

export default function Home({ jurisdictionId, onJurisdictionChange, onAnalysisReady }: Props) {
  const [preview, setPreview] = useState<CsvPreview | null>(null);
  const [uploadMeta, setUploadMeta] = useState<UploadMetadata | undefined>(undefined);
  const [result, setResult] = useState<MappingResult | null>(null);
  const [manualPeakKwh, setManualPeakKwh] = useState('');
  const [manualCadence, setManualCadence] = useState(60);
  const [manualVoltage, setManualVoltage] = useState<120 | 208 | 240>(240);
  const [manualError, setManualError] = useState(false);
  const [showManualEntry, setShowManualEntry] = useState(false);
  const [uploadMode, setUploadMode] = useState<UploadMode>('flexible');
  const { copy, formatDate } = useI18n();

  const toAnalyticsMode = (mode: UploadMode) => (mode === 'flexible' ? 'flex' : 'ns_power');

  const trackMapping = (mappingResult: MappingResult, mode: UploadMode) => {
    const durationMs = mappingResult.coverageEnd.getTime() - mappingResult.coverageStart.getTime();
    const durationDays = Math.max(0, Math.round(durationMs / (1000 * 60 * 60 * 24)));
    trackMappingCompleted({
      timestepMinutes: mappingResult.cadenceMinutes,
      durationDays,
      mode: toAnalyticsMode(mode)
    });
  };

  const handlePreview = (parsed: CsvPreview, meta?: UploadMetadata) => {
    setPreview(parsed);
    setUploadMeta(meta);
    setResult(null);
  };

  const handleUploadReset = () => {
    setPreview(null);
    setUploadMeta(undefined);
    setResult(null);
  };

  const mergeWarnings = (meta?: UploadMetadata, mappingResult?: MappingResult): string[] | undefined => {
    const merged: string[] = [];
    const add = (list?: Array<string | undefined>) => {
      list?.forEach((item) => {
        if (item && !merged.includes(item)) merged.push(item);
      });
    };
    add(meta?.warnings ?? (meta?.warning ? [meta.warning] : undefined));
    add(mappingResult?.warnings);
    return merged.length ? merged : undefined;
  };

  const handleMapping = (mappingResult: MappingResult) => {
    setResult(mappingResult);
    trackMapping(mappingResult, uploadMode);
    trackAnalysisRun({ mode: toAnalyticsMode(uploadMode), method: 'verified', hasData: true });
    const parseWarnings = mergeWarnings(uploadMeta, mappingResult);
    onAnalysisReady({
      source: 'file',
      data: mappingResult.data,
      mode: uploadMode,
      sourceFileName: uploadMeta?.fileName,
      sourceFormat: uploadMeta?.format,
      parseWarning: parseWarnings?.[0],
      parseWarnings,
      bidirectionalFlags: mappingResult.bidirectionalFlags
    });
  };

  const handleParsedData = (mappingResult: MappingResult, meta?: UploadMetadata) => {
    setPreview(null);
    setUploadMeta(meta);
    setResult(mappingResult);
    trackMapping(mappingResult, uploadMode);
    trackAnalysisRun({ mode: toAnalyticsMode(uploadMode), method: 'verified', hasData: true });
    const parseWarnings = mergeWarnings(meta, mappingResult);
    onAnalysisReady({
      source: 'file',
      data: mappingResult.data,
      mode: uploadMode,
      sourceFileName: meta?.fileName,
      sourceFormat: meta?.format,
      parseWarning: parseWarnings?.[0],
      parseWarnings,
      bidirectionalFlags: mappingResult.bidirectionalFlags
    });
  };

  const handleManualSubmit = () => {
    const parsed = Number(manualPeakKwh);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setManualError(true);
      return;
    }
    setManualError(false);
    const amps = convertToAmps(parsed, 'kWh', manualVoltage, manualCadence);
    setPreview(null);
    setResult(null);
    trackAnalysisRun({ mode: toAnalyticsMode(uploadMode), method: 'manual_peak', hasData: false });
    onAnalysisReady({
      source: 'manual',
      data: [],
      mode: uploadMode,
      manualPeak: {
        kwh: parsed,
        intervalMinutes: manualCadence,
        voltage: manualVoltage,
        amps
      }
    });
  };

  const handleModeChange = (mode: UploadMode) => {
    setUploadMode(mode);
    setPreview(null);
    setUploadMeta(undefined);
    setResult(null);
    if (mode === 'ns-power-smoc' && jurisdictionId === 'CEC') {
      onJurisdictionChange('NS');
    }
    trackModeSelected(toAnalyticsMode(mode));
  };

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-10">
      <section className="relative overflow-hidden rounded-3xl bg-[#0F2941] p-8 text-white shadow-xl">
        <div className="absolute inset-y-0 right-[-80px] w-1/2 rounded-l-full bg-[#0F2941]/70" aria-hidden />
        <div className="relative space-y-4">
          <p className="text-sm font-semibold uppercase tracking-[0.4em] text-[#FFC933]">{copy.home.calloutLabel}</p>
          <h2 className="text-3xl font-bold">{copy.home.calloutHeading}</h2>
          <div className="h-1 w-24 bg-[#FFC933]" aria-hidden />
          <p className="max-w-2xl text-base text-brand-50">{copy.home.calloutParagraph}</p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-brand-50">
            {copy.home.bulletPoints.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </div>
      </section>

      <JurisdictionSelector
        jurisdictionId={jurisdictionId}
        onChange={onJurisdictionChange}
        variant="home"
        uploadMode={uploadMode}
      />

      <Uploader
        mode={uploadMode}
        onModeChange={handleModeChange}
        onUploadStart={handleUploadReset}
        onUploadError={handleUploadReset}
        onPreview={handlePreview}
        onParsedData={handleParsedData}
      />

      {uploadMode === 'flexible' && preview && <Mapper preview={preview} onComplete={handleMapping} />}

      {result && (
        <div className="rounded-2xl bg-[#FFC933]/20 p-4 text-sm text-[#0F2941]">
          {copy.home.summaryPrefix} {result.data.length.toLocaleString(copy.locale)} {copy.home.summaryCoverageIntro}
          {' '}
          {formatDate(result.coverageStart)} — {formatDate(result.coverageEnd)}.{' '}
          {copy.home.summaryPeakIntro} {formatAmps(result.maxAmps)} {copy.home.summaryPeakUnits}
        </div>
      )}

      <section className="rounded-3xl border border-dashed border-slate-300 bg-white/70 p-6 text-sm text-slate-700">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-brand-700">{copy.home.noFile}</p>
          <h3 className="text-xl font-semibold text-slate-900">{copy.home.jumpTitle}</h3>
          <p>
            {copy.home.jumpBody}
          </p>
        </div>
        <div className="mt-4 space-y-3 rounded-2xl border border-slate-200 bg-white/70 p-4 shadow-inner">
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              className="mt-0.5 h-5 w-5 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
              checked={showManualEntry}
              onChange={(event) => setShowManualEntry(event.target.checked)}
            />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900">{copy.home.manualToggle}</p>
              <p className="text-xs text-slate-600">
                {copy.home.manualToggleHelp}
              </p>
            </div>
          </label>

          {showManualEntry && (
            <div className="grid gap-4 md:grid-cols-4">
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {copy.home.peakInput}
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={manualPeakKwh}
                  onChange={(event) => setManualPeakKwh(event.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  placeholder={copy.home.peakPlaceholder}
                />
              </label>
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {copy.home.cadenceInput}
                <select
                  value={manualCadence}
                  onChange={(event) => setManualCadence(Number(event.target.value))}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                >
                  {[15, 30, 60].map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {copy.report.cadenceData(minutes)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {copy.home.voltageInput}
                <select
                  value={manualVoltage}
                  onChange={(event) => setManualVoltage(Number(event.target.value) as 120 | 208 | 240)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                >
                  {[120, 208, 240].map((voltage) => (
                    <option key={voltage} value={voltage}>
                      {voltage} V
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex items-end">
                <button
                  type="button"
                  className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white shadow"
                  onClick={handleManualSubmit}
                >
                  {copy.home.manualButton}
                </button>
              </div>
            </div>
          )}
          {showManualEntry && manualError && <p className="text-sm text-rose-600">{copy.home.manualError}</p>}
          <p className="text-xs text-slate-500">
            {copy.home.manualDisclaimer}
          </p>
        </div>
      </section>
    </main>
  );
}
