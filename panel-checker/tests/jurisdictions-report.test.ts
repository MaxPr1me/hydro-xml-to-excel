import assert from 'assert';
import { describe, it } from 'node:test';
import {
  ALL_PROVINCE_AND_TERRITORY_IDS,
  getJurisdiction,
  isJurisdictionId,
  isUsingDefaultAssumptions,
  JURISDICTION_ORDER,
  JURISDICTIONS,
  resolveJurisdictionDefaults
} from '../src/lib/jurisdictions.js';
import { computePanelSummary, effectiveDemandFactorPercent, effectiveLoadAmps } from '../src/lib/calc.js';
import {
  convertLoadInputToAmps,
  estimateHeatPumpScreeningAmps,
  EV_CHARGER_TABLE,
  formatTypicalPlaceholder,
  getLoadTypePreset,
  getZeroControlCopy,
  hasVerifiedGeneralEmsRule,
  HEAT_PUMP_SCREENING_TABLE,
  HEATING_KIT_TABLE,
  LOAD_TYPE_ORDER,
  LOAD_TYPE_PRESETS,
  parseLoadValueText
} from '../src/lib/loadRules.js';
import { buildEngineeringReportModel } from '../src/lib/reportModel.js';
import { buildEngineeringPdfBytes, encodePdfTextString } from '../src/lib/pdfReport.js';
import { toIntervalDatum } from '../src/lib/units.js';
import { en, fr } from '../src/content/i18n.js';
import type { AnalysisState, IntervalDatum, JurisdictionId, PanelInputs } from '../src/types.js';

function makeSyntheticYear(peakVal: number, cadenceMinutes = 60, unit: 'kWh' | 'Amps' = 'kWh'): IntervalDatum[] {
  const data: IntervalDatum[] = [];
  const start = Date.UTC(2025, 0, 1, 0, 0, 0);
  const steps = Math.round((365 * 24 * 60) / cadenceMinutes);
  for (let i = 0; i < steps; i += 1) {
    const ts = new Date(start + i * cadenceMinutes * 60_000);
    const base = peakVal * 0.35 + peakVal * 0.15 * Math.sin(i / 48);
    const value = i === 320 ? peakVal : Number(base.toFixed(3));
    data.push(toIntervalDatum(ts, value, unit, 240, cadenceMinutes));
  }
  return data;
}

const hourlyYear = makeSyntheticYear(9.6, 60, 'kWh'); // 9.6 kWh/h @ 240 V = 40.0 A peak

function baseInputs(jurisdictionId: JurisdictionId, mode: 'flexible' | 'ns-power-smoc' = 'flexible'): PanelInputs {
  const defaults = resolveJurisdictionDefaults(jurisdictionId, mode);
  return {
    serviceRating: 100,
    mainBreaker: 100,
    busRating: 225,
    voltage: 240,
    ...defaults,
    existingLoads: [{ id: 'peak', name: 'One-year peak', amps: 40.0, continuous: false, demandFactorPercent: 100 }],
    newLoads: [
      { id: 'hp', name: 'Air-Source Heat Pump (MCA)', amps: 25.0, continuous: true, demandFactorPercent: 100, notes: 'Nameplate MCA' }
    ]
  };
}

describe('jurisdiction configuration coverage and regulatory integrity', () => {
  it('supports all 13 Canadian provinces and territories plus General CEC', () => {
    assert.strictEqual(ALL_PROVINCE_AND_TERRITORY_IDS.length, 13);
    assert.strictEqual(JURISDICTION_ORDER.length, 14);
    const expected: JurisdictionId[] = [
      'AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT'
    ];
    for (const id of expected) {
      assert.ok(isJurisdictionId(id), `Expected jurisdiction ${id}`);
      const cfg = getJurisdiction(id);
      assert.ok(cfg.name.en.length > 0 && cfg.name.fr.length > 0);
      assert.ok(cfg.authorityName.en.length > 0 && cfg.authorityName.fr.length > 0);
      assert.ok(cfg.adoptedCode.en.length > 0 && cfg.adoptedCode.fr.length > 0);
      assert.ok(cfg.references.length >= 1, `${id} should have at least one reference`);
      assert.ok(cfg.utilities.some((u) => u.id === 'other'), `${id} utilities should include Other`);
      assert.ok(cfg.preparer.roles.some((r) => r.id === 'other'), `${id} preparer roles should include Other`);
    }
    assert.strictEqual(getJurisdiction(undefined).id, 'CEC');
  });

  it('distinguishes verified bulletins (BC, ON) from General CEC fallbacks without inventing bulletins', () => {
    assert.strictEqual(JURISDICTIONS.BC.regulatoryStatus, 'verified_bulletin');
    assert.strictEqual(JURISDICTIONS.ON.regulatoryStatus, 'verified_bulletin');
    assert.ok(JURISDICTIONS.BC.references.some((r) => r.citation.en.includes('IB-EL 2023-01')));
    assert.ok(JURISDICTIONS.ON.references.some((r) => r.citation.en.includes('8-3-16')));

    const fallbackIds: JurisdictionId[] = ['CEC', 'NS', 'AB', 'SK', 'MB', 'QC', 'NB', 'PE', 'NL', 'YT', 'NT', 'NU'];
    for (const id of fallbackIds) {
      assert.notStrictEqual(JURISDICTIONS[id].regulatoryStatus, 'verified_bulletin', `${id} must not claim an unverified bulletin`);
      assert.ok(JURISDICTIONS[id].fallbackNotice, `${id} should display an explicit verification/fallback notice`);
    }
  });

  it('reassesses defaults transparently when switching jurisdictions without re-uploading data', () => {
    const analysis: AnalysisState = { source: 'file', data: hourlyYear, mode: 'flexible', sourceFormat: 'xml' };

    // BC: 125% adjustment, 100% breaker loading -> 40*1.25 + 25 = 75 A <= 100 A -> margin +25 A (OK)
    const bcModel = buildEngineeringReportModel({
      analysis,
      jurisdictionId: 'BC',
      inputs: baseInputs('BC'),
      lang: 'en'
    });
    assert.strictEqual(bcModel.summary.effectiveBreakerPercent, 100);
    assert.strictEqual(bcModel.summary.effectiveCapacityAmps, 100);
    assert.strictEqual(bcModel.summary.totalAugmentedAmps, 75);
    assert.strictEqual(bcModel.summary.availableMarginAmps, 25);
    assert.strictEqual(bcModel.summary.verdict.status, 'OK');

    // Switch same data & proposed loads to Nova Scotia: 125% adjustment, 80% breaker loading -> 75 A <= 80 A -> margin +5 A
    const nsInputs = baseInputs('NS');
    const nsModel = buildEngineeringReportModel({
      analysis,
      jurisdictionId: 'NS',
      inputs: nsInputs,
      lang: 'en'
    });
    assert.strictEqual(nsModel.summary.effectiveBreakerPercent, 80);
    assert.strictEqual(nsModel.summary.effectiveCapacityAmps, 80);
    assert.strictEqual(nsModel.summary.availableMarginAmps, 5);

    // Add a 10 A load -> OK in BC/ON (+15 A), Upgrade in NS (-5 A)
    const heavyNsInputs: PanelInputs = {
      ...nsInputs,
      newLoads: [...nsInputs.newLoads, { id: 'ev', name: 'EV', amps: 10, continuous: true, demandFactorPercent: 100 }]
    };
    const heavyNs = computePanelSummary(heavyNsInputs, 40);
    assert.strictEqual(heavyNs.verdict.status, 'Upgrade');
    assert.strictEqual(heavyNs.availableMarginAmps, -5);

    const heavyOnInputs: PanelInputs = { ...heavyNsInputs, ...resolveJurisdictionDefaults('ON', 'flexible') };
    const heavyOn = computePanelSummary(heavyOnInputs, 40);
    assert.strictEqual(heavyOn.verdict.status, 'OK');
    assert.strictEqual(heavyOn.availableMarginAmps, 15);
  });

  it('applies optional demand factors on proposed loads while preserving 100% default', () => {
    assert.strictEqual(effectiveLoadAmps({ amps: 40 }), 40);
    assert.strictEqual(effectiveLoadAmps({ amps: 40, demandFactorPercent: 75 }), 30);
    const inputs: PanelInputs = {
      ...baseInputs('ON'),
      newLoads: [{ id: 'heat', name: 'Supplemental heat', amps: 40, continuous: false, demandFactorPercent: 75 }]
    };
    // 40*1.25 = 50 + 30 = 80 A -> margin 20 A
    const summary = computePanelSummary(inputs, 40);
    assert.strictEqual(summary.proposedLoadsAmps, 30);
    assert.strictEqual(summary.totalAugmentedAmps, 80);
    assert.strictEqual(summary.availableMarginAmps, 20);
  });

  it('detects custom assumption overrides accurately', () => {
    assert.strictEqual(
      isUsingDefaultAssumptions('BC', 'flexible', resolveJurisdictionDefaults('BC', 'flexible')),
      true
    );
    assert.strictEqual(
      isUsingDefaultAssumptions('BC', 'flexible', {
        existingAdjustmentEnabled: false,
        existingAdjustmentPercent: 125,
        breakerLoadingEnabled: false,
        breakerLoadingPercent: 80
      }),
      false
    );
  });

  it('keeps preparer fields generic by default and enables licence/seal only where configured', () => {
    assert.strictEqual(JURISDICTIONS.CEC.preparer.includeLicenceField, false);
    assert.strictEqual(JURISDICTIONS.CEC.preparer.includeSealBox, false);
    assert.strictEqual(JURISDICTIONS.AB.preparer.includeSealBox, false);
    assert.strictEqual(JURISDICTIONS.ON.preparer.includeLicenceField, true);
    assert.strictEqual(JURISDICTIONS.ON.preparer.includeSealBox, false);
    assert.strictEqual(JURISDICTIONS.BC.preparer.includeLicenceField, true);
    assert.strictEqual(JURISDICTIONS.BC.preparer.includeSealBox, true);
  });
});

describe('fillable AcroForm PDF report integrity and methodology locking', () => {
  const analysis: AnalysisState = { source: 'file', data: hourlyYear, mode: 'flexible', sourceFormat: 'xml' };

  it('prevents incompatible cross-jurisdiction or modified-methodology wording options in PDF dropdowns', () => {
    // BC with standard 125% hourly calculation -> offers IB-EL 2023-01 and general CEC, never ESA/NS
    const bcStandard = buildEngineeringReportModel({
      analysis,
      jurisdictionId: 'BC',
      inputs: baseInputs('BC'),
      lang: 'en'
    });
    const bcLabels = bcStandard.compatibleWordings.map((w) => w.label.en);
    assert.ok(bcLabels.some((l) => l.includes('IB-EL 2023-01')));
    assert.ok(bcLabels.every((l) => !l.includes('ESA') && !l.includes('Nova Scotia')));

    // BC with user-modified 100% adjustment (adjustment unchecked) -> must NOT falsely offer IB-EL 2023-01
    const bcModified = buildEngineeringReportModel({
      analysis,
      jurisdictionId: 'BC',
      inputs: { ...baseInputs('BC'), existingAdjustmentEnabled: false },
      lang: 'en'
    });
    assert.strictEqual(bcModified.usingDefaultAssumptions, false);
    assert.ok(bcModified.compatibleWordings.every((w) => !w.label.en.includes('IB-EL 2023-01')));

    // ON with standard 125% hourly calculation -> offers ESA 8-3-16, never TSBC/NS
    const onStandard = buildEngineeringReportModel({
      analysis,
      jurisdictionId: 'ON',
      inputs: baseInputs('ON'),
      lang: 'en'
    });
    const onLabels = onStandard.compatibleWordings.map((w) => w.label.en);
    assert.ok(onLabels.some((l) => l.includes('ESA Bulletin 8-3-16')));
    assert.ok(onLabels.every((l) => !l.includes('IB-EL 2023-01') && !l.includes('Nova Scotia')));

    // ON with 15-min data -> does not claim strict hourly-only ESA 8-3-16 wording without confirmation
    const on15Min = buildEngineeringReportModel({
      analysis: { source: 'file', data: makeSyntheticYear(2.4, 15, 'kWh'), mode: 'flexible', sourceFormat: 'xml' },
      jurisdictionId: 'ON',
      inputs: baseInputs('ON'),
      lang: 'en'
    });
    assert.ok(on15Min.compatibleWordings.every((w) => !w.label.en.includes('ESA Bulletin 8-3-16')));
  });

  it('produces valid 2-page AcroForm PDFs in English and Canadian French with exact xref offsets and no JS/XFA', () => {
    for (const lang of ['en', 'fr'] as const) {
      const model = buildEngineeringReportModel({
        analysis,
        jurisdictionId: lang === 'fr' ? 'QC' : 'BC',
        inputs: baseInputs(lang === 'fr' ? 'QC' : 'BC'),
        lang,
        generatedDate: new Date('2026-03-10T12:00:00Z'),
        prefill: {
          projectAddress: lang === 'fr' ? '450, rue Saint-Laurent, Montréal (Québec)' : '1234 Oak St, Victoria, BC',
          preparerName: lang === 'fr' ? 'Élodie Côté' : 'Alex Morgan'
        }
      });
      const bytes = buildEngineeringPdfBytes(model);
      const latin1 = Buffer.from(bytes).toString('latin1');

      assert.ok(latin1.startsWith('%PDF-1.7\n'));
      assert.ok(latin1.includes('/AcroForm <<'));
      assert.ok(latin1.includes('/NeedAppearances true'));
      assert.ok(latin1.includes('/Count 2'));
      assert.ok(!latin1.includes('/JavaScript'));
      assert.ok(!latin1.includes('/XFA'));
      assert.ok(!latin1.includes('NaN'));
      assert.ok(!latin1.includes('Infinity'));

      // Exact xref byte offset verification
      const actualXref = latin1.indexOf('\nxref\n') + 1;
      const match = latin1.match(/startxref\n(\d+)\n%%EOF/);
      assert.ok(match, 'PDF should end with startxref and %%EOF');
      assert.strictEqual(Number(match[1]), actualXref);

      // Verify locked calculation values appear in static content AND are not editable fields
      assert.ok(latin1.includes('/T (regulatory_wording)'));
      assert.ok(latin1.includes('/T (project_address)'));
      assert.ok(latin1.includes('/T (preparer_role)'));
      assert.ok(!latin1.includes('/T (jurisdiction)'));
      assert.ok(!latin1.includes('/T (available_margin)'));
      assert.ok(!latin1.includes('/T (total_augmented)'));

      // Verify authoritative app summary figures match PDF static content
      assert.ok(latin1.includes(model.summary.totalAugmentedAmps.toFixed(1)));
      assert.ok(latin1.includes(model.summary.effectiveCapacityAmps.toFixed(1)));

      if (lang === 'fr') {
        // Non-ASCII AcroForm values use UTF-16BE BOM hex strings
        assert.ok(latin1.includes(encodePdfTextString('Élodie Côté')));
        assert.ok(latin1.includes(encodePdfTextString('Hydro-Québec')));
      }
    }
  });

  it('paginates large numbers of proposed loads cleanly onto 3+ pages without losing AcroForm fields', () => {
    const loads16 = Array.from({ length: 16 }, (_, i) => ({
      id: `l-${i}`,
      name: `Proposed Load ${i + 1}`,
      amps: 3.0,
      continuous: false,
      demandFactorPercent: 100,
      notes: 'CEC 8-200'
    }));
    const model16 = buildEngineeringReportModel({
      analysis,
      jurisdictionId: 'ON',
      inputs: { ...baseInputs('ON'), serviceRating: 200, mainBreaker: 200, newLoads: loads16 },
      lang: 'en',
      generatedDate: new Date('2026-03-10T12:00:00Z')
    });
    const content16 = Buffer.from(buildEngineeringPdfBytes(model16)).toString('latin1');
    assert.ok(content16.includes('/Count 3'), '16 proposed loads should paginate to 3 pages');
    assert.ok(content16.includes('/T (preparer_signature)'), 'Preparer fields must remain present on continuation page');
    assert.ok(content16.includes('/T (data_source_description)'), 'Evidence page field must remain present on final page');

    // Stress test: 55 proposed loads -> 4 pages (Page 1 + 2 continuation pages + Evidence page)
    const loads55 = Array.from({ length: 55 }, (_, i) => ({
      id: `m-${i}`,
      name: `Load Item ${i + 1}`,
      amps: 2.0,
      continuous: false,
      demandFactorPercent: 100
    }));
    const model55 = buildEngineeringReportModel({
      analysis,
      jurisdictionId: 'CEC',
      inputs: { ...baseInputs('CEC'), serviceRating: 200, mainBreaker: 200, newLoads: loads55 },
      lang: 'en'
    });
    const content55 = Buffer.from(buildEngineeringPdfBytes(model55)).toString('latin1');
    assert.ok(content55.includes('/Count 4'), '55 proposed loads should paginate across 4 pages');
    assert.ok(content55.includes('/T (preparer_signature)'));
    assert.ok(content55.includes('Page 4 of 4'));
  });

  it('handles exceptional conditions: manual peak mode, incomplete coverage, high zeros, and Excel truncation', () => {
    // 1. Manual peak mode
    const manualAnalysis: AnalysisState = {
      source: 'manual',
      data: [],
      mode: 'flexible',
      manualPeak: { kwh: 8.4, intervalMinutes: 60, voltage: 240, amps: 35.0 }
    };
    const manualModel = buildEngineeringReportModel({
      analysis: manualAnalysis,
      jurisdictionId: 'CEC',
      inputs: {
        ...baseInputs('CEC'),
        existingLoads: [{ id: '1', name: 'Manual peak (kWh)', amps: 35.0, continuous: false }]
      },
      lang: 'en'
    });
    assert.strictEqual(manualModel.evidence.isManualUnverified, true);
    assert.strictEqual(manualModel.evidence.hasIntervalData, false);
    assert.ok(manualModel.conclusionHeadline.includes('PROVISIONAL'));
    const manualPdf = Buffer.from(buildEngineeringPdfBytes(manualModel)).toString('latin1');
    assert.ok(manualPdf.includes('Historical Demand Profile Unavailable'));

    // 2. Incomplete coverage + high zero share + Excel truncation warning
    const sparse = hourlyYear.filter((_, idx) => idx % 5 !== 0).map((d, idx) =>
      idx % 4 === 0 ? { ...d, value: 0, amps: 0 } : d
    );
    const sparseModel = buildEngineeringReportModel({
      analysis: {
        source: 'file',
        data: sparse,
        mode: 'flexible',
        sourceFormat: 'excel',
        parseWarning: 'Only the first 100,000 rows were processed to keep the browser responsive on GitHub Pages.'
      },
      jurisdictionId: 'AB',
      inputs: baseInputs('AB'),
      lang: 'en'
    });
    assert.ok(sparseModel.evidence.missingIntervalCount > 1000);
    assert.ok(sparseModel.evidence.dataQualityNotes.some((n) => n.includes('Incomplete coverage')));
    assert.ok(sparseModel.evidence.dataQualityNotes.some((n) => n.includes('Zero-value intervals')));
    assert.ok(sparseModel.evidence.dataQualityNotes.some((n) => n.includes('Import truncation')));

    // Micro-kWh compatibility warning is preserved verbatim (EN) and localized (FR), never mislabeled as truncation
    const microEnModel = buildEngineeringReportModel({
      analysis: {
        source: 'file',
        data: hourlyYear,
        mode: 'flexible',
        sourceFormat: 'xml',
        parseWarning: en.messages.xmlMicroKwhAdjusted
      },
      jurisdictionId: 'ON',
      inputs: baseInputs('ON'),
      lang: 'en'
    });
    assert.ok(microEnModel.evidence.dataQualityNotes.includes(en.messages.xmlMicroKwhAdjusted));
    assert.ok(microEnModel.evidence.dataQualityNotes.every((n) => !n.includes('Import truncation')));

    const microFrModel = buildEngineeringReportModel({
      analysis: {
        source: 'file',
        data: hourlyYear,
        mode: 'flexible',
        sourceFormat: 'xml',
        parseWarning: en.messages.xmlMicroKwhAdjusted
      },
      jurisdictionId: 'ON',
      inputs: baseInputs('ON'),
      lang: 'fr'
    });
    assert.ok(microFrModel.evidence.dataQualityNotes.includes(fr.messages.xmlMicroKwhAdjusted));

    // 3. NS Power SMOC does not invent interval kWh from phase max amps
    const smocModel = buildEngineeringReportModel({
      analysis: { source: 'file', data: makeSyntheticYear(64, 15, 'Amps'), mode: 'ns-power-smoc', sourceFormat: 'excel' },
      jurisdictionId: 'NS',
      inputs: baseInputs('NS', 'ns-power-smoc'),
      lang: 'en'
    });
    assert.strictEqual(smocModel.evidence.maxIntervalKwh, null);
    assert.ok(smocModel.evidence.dataQualityNotes.some((n) => n.includes('Max A(a)')));
  });

  it('maintains complete EN-CA and FR-CA copy parity for jurisdiction, results, calculator, and report strings', () => {
    const cognates = new Set(['groupProvinces', 'cadence', 'verdict']);
    for (const section of ['jurisdiction', 'results', 'calculator', 'report'] as const) {
      const enObj = en[section] as Record<string, unknown>;
      const frObj = fr[section] as Record<string, unknown>;
      for (const key of Object.keys(enObj)) {
        assert.strictEqual(typeof frObj[key], typeof enObj[key], `Missing/mismatched FR key ${section}.${key}`);
        if (typeof enObj[key] === 'string' && !cognates.has(key)) {
          assert.notStrictEqual(frObj[key], enObj[key], `Untranslated FR key ${section}.${key}`);
        }
      }
    }
  });

  it('surfaces bilingual EN-CA and FR-CA solar PV / bidirectional flow disclaimers in PDF reports without altering demand calculations', () => {
    const cleanModel = buildEngineeringReportModel({
      analysis,
      jurisdictionId: 'ON',
      inputs: baseInputs('ON'),
      lang: 'en',
      generatedDate: new Date('2026-03-10T12:00:00Z')
    });

    const solarAnalysis: AnalysisState = {
      ...analysis,
      bidirectionalFlags: {
        hasReverseExportStream: true,
        peakReverseExportAmps: 21.33,
        peakReverseExportKw: 5.12,
        reverseExportIntervalCount: 8959,
        hasNegativeNetValues: true,
        negativeIntervalCount: 7844,
        isNetLabelledColumn: false,
        highZeroImportRatio: true,
        zeroImportRatio: 0.1774
      }
    };

    for (const lang of ['en', 'fr'] as const) {
      const model = buildEngineeringReportModel({
        analysis: solarAnalysis,
        jurisdictionId: lang === 'fr' ? 'QC' : 'ON',
        inputs: baseInputs(lang === 'fr' ? 'QC' : 'ON'),
        lang,
        generatedDate: new Date('2026-03-10T12:00:00Z')
      });

      // Demonstrated demand & verdict math remain strictly identical to clean import data
      assert.strictEqual(model.summary.baselineDemandAmps, cleanModel.summary.baselineDemandAmps);
      assert.strictEqual(model.summary.totalAugmentedAmps, cleanModel.summary.totalAugmentedAmps);
      assert.strictEqual(model.summary.verdict.status, cleanModel.summary.verdict.status);
      assert.strictEqual(model.conclusionRequiresAttention, true);

      // Page 1 verification checklist & Page 2 data-quality notices include gross-demand masking + peak export info
      if (lang === 'en') {
        assert.ok(model.verificationItems[0].includes('Solar PV / battery / bidirectional flow'));
        assert.ok(model.verificationItems[0].includes('21.3 A'));
        assert.ok(model.evidence.dataQualityNotes[0].includes('flowDirection=19'));
        assert.ok(model.evidence.dataQualityNotes[0].includes('21.3 A'));
        assert.ok(model.evidence.dataQualityNotes[1].includes('Gross-demand masking warning'));
        assert.ok(model.evidence.dataQualityNotes[1].includes('CEC/NEC backfeed'));
      } else {
        assert.ok(model.verificationItems[0].includes('Solaire PV / batterie / flux bidirectionnel'));
        assert.ok(model.verificationItems[0].includes('21,3 A'));
        assert.ok(model.evidence.dataQualityNotes[0].includes('flowDirection=19'));
        assert.ok(model.evidence.dataQualityNotes[0].includes('21,3 A'));
        assert.ok(model.evidence.dataQualityNotes[1].includes('Masquage de demande brute'));
        assert.ok(model.evidence.dataQualityNotes[1].includes('CCÉ/NEC'));
      }

      const bytes = buildEngineeringPdfBytes(model);
      const latin1 = Buffer.from(bytes).toString('latin1');
      assert.ok(latin1.includes('/Count 2'));
      const actualXref = latin1.indexOf('\nxref\n') + 1;
      const match = latin1.match(/startxref\n(\d+)\n%%EOF/);
      assert.ok(match);
      assert.strictEqual(Number(match[1]), actualXref);
      // Confirm no WinAnsi replacement '?' appeared inside the rendered DER disclaimer text
      assert.ok(!latin1.includes('gross demand?'));
      assert.ok(!latin1.includes('demande brute?'));
      if (lang === 'en') {
        assert.ok(latin1.includes('Gross-demand masking warning'));
        assert.ok(latin1.includes('21.3 A'));
      } else {
        assert.ok(latin1.includes('Masquage de demande brute'));
        assert.ok(latin1.includes('21,3 A'));
      }
    }

    // Net-labelled column only (no negative values) also surfaces bilingual notice in PDF
    const netOnlyAnalysis: AnalysisState = {
      ...analysis,
      sourceFormat: 'excel',
      bidirectionalFlags: {
        hasReverseExportStream: false,
        hasNegativeNetValues: false,
        isNetLabelledColumn: true,
        netColumnName: 'Net Consumption (kWh)',
        highZeroImportRatio: false,
        zeroImportRatio: 0.0035
      }
    };
    const netEn = buildEngineeringReportModel({
      analysis: netOnlyAnalysis,
      jurisdictionId: 'BC',
      inputs: baseInputs('BC'),
      lang: 'en'
    });
    const netFr = buildEngineeringReportModel({
      analysis: netOnlyAnalysis,
      jurisdictionId: 'QC',
      inputs: baseInputs('QC'),
      lang: 'fr'
    });
    assert.ok(netEn.verificationItems[0].includes('Net Consumption (kWh)'));
    assert.ok(netEn.evidence.dataQualityNotes[0].includes('Net Consumption (kWh)'));
    assert.ok(netEn.evidence.dataQualityNotes[1].includes('Gross-demand masking notice'));
    assert.ok(netFr.verificationItems[0].includes('Net Consumption (kWh)'));
    assert.ok(netFr.evidence.dataQualityNotes[0].includes('Net Consumption (kWh)'));
    assert.ok(netFr.evidence.dataQualityNotes[1].includes('Avis de masquage'));
  });
});

describe('structured proposed load types, EVEMS/EMS zero-control, and removed-load credits', () => {
  const analysis: AnalysisState = { source: 'file', data: hourlyYear, mode: 'flexible', sourceFormat: 'xml' };

  it('provides distinct bilingual presets including separate supplementary heat and backup heat options', () => {
    assert.ok(LOAD_TYPE_ORDER.includes('heat-pump'));
    assert.ok(LOAD_TYPE_ORDER.includes('supplementary-heat'));
    assert.ok(LOAD_TYPE_ORDER.includes('backup-heat'));
    assert.ok(LOAD_TYPE_ORDER.includes('ev-charger'));
    assert.ok(LOAD_TYPE_ORDER.includes('removed-baseboards'));
    assert.notStrictEqual(
      LOAD_TYPE_PRESETS['supplementary-heat'].label.en,
      LOAD_TYPE_PRESETS['backup-heat'].label.en
    );
    assert.notStrictEqual(
      LOAD_TYPE_PRESETS['supplementary-heat'].label.fr,
      LOAD_TYPE_PRESETS['backup-heat'].label.fr
    );

    for (const id of LOAD_TYPE_ORDER) {
      const preset = getLoadTypePreset(id);
      assert.ok(preset.label.en.length > 0 && preset.label.fr.length > 0, id);
      assert.ok(preset.defaultName.en.length > 0 && preset.defaultName.fr.length > 0, id);
      assert.ok(preset.inputPrompt.en.length > 0 && preset.inputPrompt.fr.length > 0, id);
      assert.ok(preset.ruleGuidance.en.length > 0 && preset.ruleGuidance.fr.length > 0, id);
      const onNote = preset.defaultNote('ON');
      assert.ok(onNote.en.length > 0 && onNote.fr.length > 0, id);
    }

    assert.strictEqual(LOAD_TYPE_PRESETS['heat-pump'].defaultDemandFactorPercent, 100);
    assert.ok(LOAD_TYPE_PRESETS['heat-pump'].inputPrompt.en.includes('MCA'));
    assert.ok(LOAD_TYPE_PRESETS['heat-pump'].defaultNote('ON').en.includes('ESA 8-3-16'));
  });

  it('reduces EVSE / EMS / interlocked loads to 0 A while preserving nameplate amps and jurisdiction-aware verification', () => {
    assert.strictEqual(hasVerifiedGeneralEmsRule('ON'), true);
    assert.strictEqual(hasVerifiedGeneralEmsRule('BC'), false);
    assert.strictEqual(hasVerifiedGeneralEmsRule('NS'), false);

    // EVSE EVEMS is verified in ON, BC, NS, and CEC
    assert.strictEqual(getZeroControlCopy('ev-charger', 'ON')?.requiresAhjConfirmation, false);
    assert.strictEqual(getZeroControlCopy('ev-charger', 'BC')?.requiresAhjConfirmation, false);
    assert.strictEqual(getZeroControlCopy('ev-charger', 'CEC')?.requiresAhjConfirmation, false);

    // Non-EV general EMS is verified in ON (OESC 2024 8-106 11) & 8-500) and requires AHJ confirmation elsewhere
    assert.strictEqual(getZeroControlCopy('hot-tub-pool', 'ON')?.requiresAhjConfirmation, false);
    assert.strictEqual(getZeroControlCopy('hot-tub-pool', 'BC')?.requiresAhjConfirmation, true);
    assert.strictEqual(getZeroControlCopy('hot-tub-pool', 'NS')?.requiresAhjConfirmation, true);

    const managedEv = {
      id: 'ev1',
      loadType: 'ev-charger' as const,
      name: 'EV Charger (EVSE)',
      amps: 48,
      continuous: true,
      demandFactorPercent: 100,
      loadManagedZero: true,
      notes: 'OESC 8-200 1)a)vi)'
    };
    const interlockedBackup = {
      id: 'bk1',
      loadType: 'backup-heat' as const,
      name: 'Backup electric heat',
      amps: 25,
      continuous: true,
      demandFactorPercent: 100,
      loadManagedZero: true,
      notes: 'OESC 8-106 2)'
    };
    assert.strictEqual(effectiveDemandFactorPercent(managedEv), 0);
    assert.strictEqual(effectiveLoadAmps(managedEv), 0);
    assert.strictEqual(effectiveLoadAmps(interlockedBackup), 0);

    // 40 * 1.25 = 50 A existing + 25 A HP + 0 A EVEMS + 0 A interlocked backup = 75 A -> margin 25 A
    const inputs: PanelInputs = {
      ...baseInputs('ON'),
      newLoads: [
        { id: 'hp1', loadType: 'heat-pump', name: 'Heat pump (MCA)', amps: 25, continuous: true, demandFactorPercent: 100 },
        managedEv,
        interlockedBackup
      ]
    };
    const model = buildEngineeringReportModel({ analysis, jurisdictionId: 'ON', inputs, lang: 'en' });
    assert.strictEqual(model.summary.proposedLoadsAmps, 25);
    assert.strictEqual(model.summary.totalAugmentedAmps, 75);
    assert.strictEqual(model.summary.availableMarginAmps, 25);
    const evRow = model.loadRows.find((r) => r.name === 'EV Charger (EVSE)');
    assert.ok(evRow);
    assert.strictEqual(evRow.demandFactorPercent, 0);
    assert.strictEqual(evRow.effectiveAmps, 0);
    assert.ok(evRow.notes.includes('48.0 A'));
    assert.ok(evRow.notes.includes('8-106 11)'));
    assert.ok(model.verificationItems.some((v) => v.includes('8-500')));

    // Verify PDF compiles cleanly with 0 A EVEMS row (parentheses are escaped in PDF literal strings)
    const pdfStr = Buffer.from(buildEngineeringPdfBytes(model)).toString('latin1');
    assert.ok(pdfStr.includes('EV Charger \\(EVSE\\)'));
    assert.ok(pdfStr.includes('48.0 A'));
  });

  it('deducts removed electric baseboards as negative amps, clamps total >= 0, and surfaces AHJ verification', () => {
    const removedPos = {
      id: 'rem1',
      loadType: 'removed-baseboards' as const,
      name: 'Removed electric baseboards',
      amps: 20, // entered as positive magnitude -> auto-deducted as -20 A
      continuous: false,
      demandFactorPercent: 100
    };
    const removedNeg = { ...removedPos, amps: -20 };
    assert.strictEqual(effectiveLoadAmps(removedPos), -20);
    assert.strictEqual(effectiveLoadAmps(removedNeg), -20);

    // 40 * 1.25 = 50 A existing + 30 A HP - 20 A removed baseboards = 60 A -> margin +40 A
    const inputs: PanelInputs = {
      ...baseInputs('BC'),
      newLoads: [
        { id: 'hp', loadType: 'heat-pump', name: 'Heat pump (MCA)', amps: 30, continuous: true, demandFactorPercent: 100 },
        removedPos
      ]
    };
    const model = buildEngineeringReportModel({ analysis, jurisdictionId: 'BC', inputs, lang: 'en' });
    assert.strictEqual(model.summary.proposedLoadsAmps, 10);
    assert.strictEqual(model.summary.totalAugmentedAmps, 60);
    assert.strictEqual(model.summary.availableMarginAmps, 40);
    assert.ok(model.verificationItems.some((v) => v.includes('Removed-load credits')));

    const remRow = model.loadRows.find((r) => r.name === 'Removed electric baseboards');
    assert.ok(remRow);
    assert.strictEqual(remRow.effectiveAmps, -20);
    assert.ok(remRow.effectiveKw < 0);

    // Oversized removal credit clamps totalAugmentedAmps at 0 A (never negative total service demand)
    const clamped = computePanelSummary(
      { ...baseInputs('BC'), newLoads: [{ ...removedPos, amps: 120 }] },
      40
    );
    assert.strictEqual(clamped.totalAugmentedAmps, 0);
    assert.strictEqual(clamped.availableMarginAmps, 100);

    // French report with removed baseboards also includes French AHJ verification note
    const frModel = buildEngineeringReportModel({ analysis, jurisdictionId: 'QC', inputs, lang: 'fr' });
    assert.ok(frModel.verificationItems.some((v) => v.includes('Crédits de charges retirées')));
    const frPdf = Buffer.from(buildEngineeringPdfBytes(frModel)).toString('latin1');
    assert.ok(frPdf.includes('-20.0'));
  });

  it('converts A, kW, W, tons, and BTU/h inputs accurately, verifies all sizing guide tables, and keeps blank loads at 0 A', () => {
    // 1. Exact Heat Pump screening table verification (all 9 rows in tons and BTU/h)
    assert.strictEqual(HEAT_PUMP_SCREENING_TABLE.length, 9);
    for (const row of HEAT_PUMP_SCREENING_TABLE) {
      assert.strictEqual(estimateHeatPumpScreeningAmps(row.tons), row.suggestedScreeningAmps);
      assert.strictEqual(convertLoadInputToAmps(row.tons, 'tons', 240), row.suggestedScreeningAmps);
      assert.strictEqual(convertLoadInputToAmps(row.btuh, 'BTU/h', 240), row.suggestedScreeningAmps);
    }
    assert.strictEqual(convertLoadInputToAmps(3, 'tons', 240), 30);
    assert.strictEqual(convertLoadInputToAmps(36_000, 'BTU/h', 240), 30);

    // 2. Exact Heating Kit table verification (all 6 rows @ 240 V)
    assert.strictEqual(HEATING_KIT_TABLE.length, 6);
    for (const kit of HEATING_KIT_TABLE) {
      const computed = convertLoadInputToAmps(kit.kw, 'kW', 240);
      assert.strictEqual(Number(computed.toFixed(1)), kit.nominalAmps240V, `${kit.kw} kW`);
    }

    // 3. Exact EV charging table (10 rows, 3 columns — no charging power / typical breaker) + EVEMS highlight
    assert.strictEqual(EV_CHARGER_TABLE.length, 10);
    const evGuide = LOAD_TYPE_PRESETS['ev-charger'].sizingGuide;
    assert.strictEqual(evGuide.headers.length, 3);
    assert.ok(evGuide.highlight && evGuide.highlight.en.includes('EVEMS'));
    assert.ok(evGuide.highlight && evGuide.highlight.fr.includes('SGEVÉ'));

    // 4. Baseboard defaults to W (with kW & A available) and converts accurately
    assert.strictEqual(LOAD_TYPE_PRESETS['removed-baseboards'].defaultInputUnit, 'W');
    assert.strictEqual(LOAD_TYPE_PRESETS['electric-space-heating'].defaultInputUnit, 'W');
    assert.ok(Math.abs(convertLoadInputToAmps(5, 'kW', 240) - 5000 / 240) < 1e-12);
    assert.ok(Math.abs(convertLoadInputToAmps(5000, 'W', 240) - 5000 / 240) < 1e-12);
    assert.ok(Math.abs(convertLoadInputToAmps(5, 'kW', 208) - 5000 / 208) < 1e-12);
    assert.strictEqual(convertLoadInputToAmps(25, 'A', 240), 25);

    // 5. Inline unit parsing across A, kW, W, tons, BTU/h, thousands commas, and French decimals
    assert.deepStrictEqual(parseLoadValueText('3 tons', 'A', LOAD_TYPE_PRESETS['heat-pump'].allowedUnits), {
      status: 'valid',
      value: 3,
      unit: 'tons',
      unitExplicit: true
    });
    assert.deepStrictEqual(parseLoadValueText('2,5 tonnes', 'A', LOAD_TYPE_PRESETS['heat-pump'].allowedUnits), {
      status: 'valid',
      value: 2.5,
      unit: 'tons',
      unitExplicit: true
    });
    assert.deepStrictEqual(parseLoadValueText('36,000 BTU/h', 'A', LOAD_TYPE_PRESETS['heat-pump'].allowedUnits), {
      status: 'valid',
      value: 36_000,
      unit: 'BTU/h',
      unitExplicit: true
    });
    // Disallowed unit (e.g. tons on baseboards) is rejected cleanly
    assert.deepStrictEqual(parseLoadValueText('3 tons', 'W', LOAD_TYPE_PRESETS['removed-baseboards'].allowedUnits), {
      status: 'invalid'
    });
    assert.deepStrictEqual(parseLoadValueText('5kW', 'W'), {
      status: 'valid',
      value: 5,
      unit: 'kW',
      unitExplicit: true
    });
    assert.deepStrictEqual(parseLoadValueText('5,5 kW', 'W'), {
      status: 'valid',
      value: 5.5,
      unit: 'kW',
      unitExplicit: true
    });
    assert.deepStrictEqual(parseLoadValueText('5,000 W', 'kW'), {
      status: 'valid',
      value: 5000,
      unit: 'W',
      unitExplicit: true
    });
    assert.deepStrictEqual(parseLoadValueText('32 A', 'kW'), {
      status: 'valid',
      value: 32,
      unit: 'A',
      unitExplicit: true
    });
    assert.deepStrictEqual(parseLoadValueText('-5kW', 'A'), {
      status: 'valid',
      value: -5,
      unit: 'kW',
      unitExplicit: true
    });
    assert.deepStrictEqual(parseLoadValueText('', 'W'), { status: 'empty' });
    assert.deepStrictEqual(parseLoadValueText('5k', 'W'), { status: 'invalid' });

    // 6. Every preset has bilingual sizing guide, MCA reminder, namePlaceholder, and typical placeholders for allowedUnits
    for (const id of LOAD_TYPE_ORDER) {
      const preset = getLoadTypePreset(id);
      assert.ok(preset.allowedUnits.includes('A'), `${id} must allow Amps`);
      assert.ok(preset.allowedUnits.includes(preset.defaultInputUnit), `${id} default unit must be allowed`);
      assert.ok(preset.namePlaceholder.en.length > 0 && preset.namePlaceholder.fr.length > 0, id);
      assert.ok(preset.sizingGuide.rows.length >= 2, `${id} sizing guide rows`);
      assert.ok(preset.sizingGuide.mcaReminder.en.includes('MCA'), `${id} EN MCA reminder`);
      assert.ok(preset.sizingGuide.mcaReminder.fr.includes('MCA'), `${id} FR MCA reminder`);
      for (const u of preset.allowedUnits) {
        assert.ok(formatTypicalPlaceholder(id, u, 'en').startsWith('e.g. '), `${id}/${u}/en`);
        assert.ok(formatTypicalPlaceholder(id, u, 'fr').startsWith('ex. '), `${id}/${u}/fr`);
      }
    }

    // 7. Blank newly added load contributes 0 A and is excluded from PDF loadRows
    const blankInputs: PanelInputs = {
      ...baseInputs('ON'),
      newLoads: [
        {
          id: 'blank-hp',
          loadType: 'heat-pump',
          name: '',
          amps: 0,
          inputValue: undefined,
          inputUnit: 'A',
          continuous: true,
          demandFactorPercent: 100
        }
      ]
    };
    const blankSummary = computePanelSummary(blankInputs, 40);
    assert.strictEqual(blankSummary.proposedLoadsAmps, 0);
    assert.strictEqual(blankSummary.totalAugmentedAmps, 50); // 40 * 1.25 only
    const blankModel = buildEngineeringReportModel({ analysis, jurisdictionId: 'ON', inputs: blankInputs, lang: 'en' });
    assert.strictEqual(blankModel.loadRows.filter((r) => r.kind === 'proposed').length, 0);

    // 8. 3-ton HP screening input converts to 30 A, falls back to "Heat pump" when name is empty, and adds MCA verification bullet
    const screeningModel = buildEngineeringReportModel({
      analysis,
      jurisdictionId: 'ON',
      inputs: {
        ...baseInputs('ON'),
        newLoads: [
          {
            id: 'hp-3ton',
            loadType: 'heat-pump',
            name: '',
            amps: convertLoadInputToAmps(3, 'tons', 240),
            inputValue: 3,
            inputUnit: 'tons',
            continuous: true,
            demandFactorPercent: 100
          }
        ]
      },
      lang: 'en'
    });
    const hpRow = screeningModel.loadRows.find((r) => r.kind === 'proposed');
    assert.ok(hpRow);
    assert.strictEqual(hpRow.name, 'Heat pump');
    assert.strictEqual(hpRow.effectiveAmps, 30);
    assert.ok(hpRow.notes.includes('3 tons'));
    assert.ok(hpRow.notes.includes('MCA'));
    assert.ok(screeningModel.verificationItems.some((v) => v.includes('nameplate MCA')));
  });
});
