import DemandChart from '../components/DemandChart';
import { useCallback, useRef, useState } from 'react';
import PanelCalculator from '../components/PanelCalculator';
import ReportCard from '../components/ReportCard';
import JurisdictionSelector from '../components/JurisdictionSelector';
import { AnalysisState, JurisdictionId, PanelInputs } from '../types';
import type { PanelCalculationSummary } from '../lib/calc';
import { useI18n } from '../content/i18n';

interface Props {
  analysis: AnalysisState;
  jurisdictionId: JurisdictionId;
  onJurisdictionChange: (next: JurisdictionId) => void;
}

export default function Results({ analysis, jurisdictionId, onJurisdictionChange }: Props) {
  const { copy, translateError } = useI18n();
  const [calcState, setCalcState] = useState<{ inputs: PanelInputs; summary: PanelCalculationSummary } | null>(null);
  const chartRef = useRef<HTMLDivElement | null>(null);
  const demandSectionRef = useRef<HTMLElement | null>(null);
  const reportSectionRef = useRef<HTMLElement | null>(null);
  const panelSectionRef = useRef<HTMLElement | null>(null);

  const handleCalculationChange = useCallback((inputs: PanelInputs, summary: PanelCalculationSummary) => {
    setCalcState({ inputs, summary });
  }, []);

  const hasIntervalData = analysis.source === 'file' && analysis.data.length > 0;
  const manualMode = analysis.source === 'manual' && !!analysis.manualPeak;
  const smocMode = analysis.mode === 'ns-power-smoc';
  const parseWarnings =
    analysis.parseWarnings && analysis.parseWarnings.length
      ? analysis.parseWarnings
      : analysis.parseWarning
        ? [analysis.parseWarning]
        : [];

  if (!hasIntervalData && !manualMode) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-10">
        <div className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600">
          {copy.results.unlock}
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-10">
      <JurisdictionSelector
        jurisdictionId={jurisdictionId}
        onChange={onJurisdictionChange}
        variant="results"
        uploadMode={analysis.mode ?? 'flexible'}
      />

      {hasIntervalData ? (
        <DemandChart data={analysis.data} chartRef={chartRef} sectionRef={demandSectionRef} />
      ) : (
        <section
          ref={demandSectionRef}
          className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/90 p-6 text-center text-slate-600"
        >
          <p className="text-lg font-semibold text-slate-800">{copy.results.noGraph}</p>
          <p className="mt-2 text-sm">
            {copy.results.noGraphBody}
          </p>
        </section>
      )}
      {smocMode && hasIntervalData && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
          {copy.results.smocBanner}
        </div>
      )}
      {parseWarnings.length > 0 && (
        <div role="status" className="space-y-1.5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          {parseWarnings.map((warning) => (
            <p key={warning}>{translateError(warning)}</p>
          ))}
        </div>
      )}
      <section className="space-y-6">
        <PanelCalculator
          analysis={analysis}
          jurisdictionId={jurisdictionId}
          onCalculationChange={handleCalculationChange}
          sectionRef={panelSectionRef}
        />
        {manualMode && (
          <div className="rounded-2xl border border-amber-500 bg-amber-50 p-4 text-sm text-amber-900">
            {copy.results.manualBanner}
          </div>
        )}
        {calcState && (
          <ReportCard
            analysis={analysis}
            jurisdictionId={jurisdictionId}
            panelInputs={calcState.inputs}
            summary={calcState.summary}
            reportSectionRef={reportSectionRef}
          />
        )}
      </section>
    </main>
  );
}
