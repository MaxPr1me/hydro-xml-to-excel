import { useState } from 'react';
import {
  getJurisdiction,
  JURISDICTION_ORDER,
  JURISDICTIONS,
  resolveJurisdictionDefaults
} from '../lib/jurisdictions';
import { useI18n } from '../content/i18n';
import type { JurisdictionId, UploadMode } from '../types';

interface Props {
  jurisdictionId: JurisdictionId;
  onChange: (next: JurisdictionId) => void;
  variant: 'home' | 'results';
  uploadMode?: UploadMode;
}

export default function JurisdictionSelector({
  jurisdictionId,
  onChange,
  variant,
  uploadMode = 'flexible'
}: Props) {
  const { lang, copy } = useI18n();
  const [showDetails, setShowDetails] = useState(false);

  const config = getJurisdiction(jurisdictionId);
  const defaults = resolveJurisdictionDefaults(jurisdictionId, uploadMode);
  const adjPct = defaults.existingAdjustmentEnabled ? defaults.existingAdjustmentPercent : 100;
  const breakerPct = defaults.breakerLoadingEnabled ? defaults.breakerLoadingPercent : 100;

  const provinces = JURISDICTION_ORDER.filter((id) => JURISDICTIONS[id].category === 'province');
  const territories = JURISDICTION_ORDER.filter((id) => JURISDICTIONS[id].category === 'territory');

  const isVerified = config.regulatoryStatus === 'verified_bulletin';
  const statusPillClass = isVerified
    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
    : 'bg-amber-50 text-amber-900 border-amber-200';
  const statusPillText = isVerified ? copy.jurisdiction.verifiedBadge : copy.jurisdiction.fallbackBadge;

  const selectControl = (
    <select
      id={`jurisdiction-select-${variant}`}
      aria-label={copy.jurisdiction.selectLabel}
      value={jurisdictionId}
      onChange={(event) => onChange(event.target.value as JurisdictionId)}
      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-[#0F2941] shadow-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-200"
    >
      <optgroup label={copy.jurisdiction.groupGeneral}>
        <option value="CEC">{JURISDICTIONS.CEC.name[lang]}</option>
      </optgroup>
      <optgroup label={copy.jurisdiction.groupProvinces}>
        {provinces.map((id) => (
          <option key={id} value={id}>
            {JURISDICTIONS[id].name[lang]}
          </option>
        ))}
      </optgroup>
      <optgroup label={copy.jurisdiction.groupTerritories}>
        {territories.map((id) => (
          <option key={id} value={id}>
            {JURISDICTIONS[id].name[lang]}
          </option>
        ))}
      </optgroup>
    </select>
  );

  if (variant === 'results') {
    return (
      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white/95 p-5 shadow-sm">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div className="flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="jurisdiction-select-results" className="text-xs font-semibold uppercase tracking-wide text-[#0F2941]">
                {copy.jurisdiction.switchLabel}
              </label>
              <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusPillClass}`}>
                {statusPillText}
              </span>
            </div>
            <p className="text-xs text-slate-600">{copy.jurisdiction.switchHint}</p>
          </div>
          <div className="w-full md:w-80">{selectControl}</div>
        </div>

        <div className="grid gap-3 rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-700 sm:grid-cols-3">
          <div>
            <p className="font-semibold uppercase tracking-wide text-slate-500">{copy.jurisdiction.authorityLabel}</p>
            <p className="mt-0.5 font-medium text-slate-900">{config.authorityName[lang]}</p>
          </div>
          <div>
            <p className="font-semibold uppercase tracking-wide text-slate-500">{copy.jurisdiction.codeLabel}</p>
            <p className="mt-0.5 font-medium text-slate-900">{config.adoptedCode[lang]}</p>
          </div>
          <div>
            <p className="font-semibold uppercase tracking-wide text-slate-500">{copy.jurisdiction.defaultsLabel}</p>
            <p className="mt-0.5 font-medium text-slate-900">{copy.jurisdiction.defaultsSummary(adjPct, breakerPct)}</p>
          </div>
        </div>

        {config.fallbackNotice && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs leading-relaxed text-amber-950">
            {config.fallbackNotice[lang]}
          </div>
        )}

        <div>
          <button
            type="button"
            onClick={() => setShowDetails((prev) => !prev)}
            aria-expanded={showDetails}
            className="text-xs font-semibold text-brand-700 underline hover:text-brand-900"
          >
            {copy.jurisdiction.guidanceToggle} {showDetails ? '▲' : '▼'}
          </button>

          {showDetails && (
            <div className="mt-3 grid gap-4 rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-700 md:grid-cols-2">
              <div className="space-y-2">
                <p className="font-semibold uppercase tracking-wide text-[#0F2941]">{copy.jurisdiction.referencesHeading}</p>
                <ul className="space-y-2">
                  {config.references.map((ref) => (
                    <li key={ref.id} className="leading-relaxed">
                      <span className="font-semibold text-slate-900">
                        {ref.url ? (
                          <a href={ref.url} target="_blank" rel="noopener noreferrer" className="underline hover:text-brand-700">
                            {ref.citation[lang]}
                          </a>
                        ) : (
                          ref.citation[lang]
                        )}
                      </span>
                      <span className="block text-slate-600">{ref.detail[lang]}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="space-y-2">
                <p className="font-semibold uppercase tracking-wide text-[#0F2941]">{copy.jurisdiction.verificationsHeading}</p>
                <ul className="list-disc space-y-1.5 pl-4 leading-relaxed">
                  {config.resultsGuidance.map((item, idx) => (
                    <li key={`g-${idx}`}>{item[lang]}</li>
                  ))}
                  {config.verificationChecklist.map((item, idx) => (
                    <li key={`v-${idx}`}>{item[lang]}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white/95 p-6 shadow-sm">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-700">
              {copy.jurisdiction.stepLabel}
            </span>
            <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusPillClass}`}>
              {statusPillText}
            </span>
          </div>
          <h2 className="text-lg font-semibold text-[#0F2941]">{copy.jurisdiction.title}</h2>
          <p className="text-sm text-slate-600">{copy.jurisdiction.subtitle}</p>
        </div>
        <div className="w-full md:w-80">
          <label htmlFor="jurisdiction-select-home" className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
            {copy.jurisdiction.selectLabel}
          </label>
          {selectControl}
        </div>
      </div>

      <div className="grid gap-3 rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-700 sm:grid-cols-3">
        <div>
          <p className="font-semibold uppercase tracking-wide text-slate-500">{copy.jurisdiction.authorityLabel}</p>
          <p className="mt-0.5 font-medium text-slate-900">{config.authorityName[lang]}</p>
        </div>
        <div>
          <p className="font-semibold uppercase tracking-wide text-slate-500">{copy.jurisdiction.codeLabel}</p>
          <p className="mt-0.5 font-medium text-slate-900">{config.adoptedCode[lang]}</p>
        </div>
        <div>
          <p className="font-semibold uppercase tracking-wide text-slate-500">{copy.jurisdiction.defaultsLabel}</p>
          <p className="mt-0.5 font-medium text-slate-900">{copy.jurisdiction.defaultsSummary(adjPct, breakerPct)}</p>
        </div>
      </div>

      {config.uploadNote && (
        <p className="text-xs text-brand-800">{config.uploadNote[lang]}</p>
      )}
      {config.supportsSmocHighlight && (
        <p className="text-xs font-medium text-brand-700">{copy.jurisdiction.smocAvailableHint}</p>
      )}
      {config.fallbackNotice && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-2.5 text-xs leading-relaxed text-amber-950">
          {config.fallbackNotice[lang]}
        </div>
      )}
    </section>
  );
}
