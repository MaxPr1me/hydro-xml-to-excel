import assert from 'assert';
import { describe, it } from 'node:test';
import { convertToAmps, convertToKwh, formatAmps, toIntervalDatum, VOLTAGE_DEFAULT } from '../src/lib/units.js';
import { calculateVerdict, computePanelSummary, diversifiedLoad, provenDemandAmps } from '../src/lib/calc.js';
import { buildSummaryPdf } from '../src/lib/pdf.js';
import { buildEngineeringReportModel } from '../src/lib/reportModel.js';
import { en, fr, localizeError } from '../src/content/i18n.js';
import type { AnalysisState, PanelInputs } from '../src/types.js';

describe('unit conversions (independent hand-verified math)', () => {
  it('converts kWh, kW, and Amps across 15/30/60-minute cadences and 120/208/240 V', () => {
    // 3.6 kWh in 15 min = 14.4 kW average = 14,400 W / 240 V = 60 A
    assert.ok(Math.abs(convertToAmps(3.6, 'kWh', 240, 15) - 60) < 1e-12);
    // 3.6 kWh in 30 min = 7.2 kW average = 7,200 W / 240 V = 30 A
    assert.ok(Math.abs(convertToAmps(3.6, 'kWh', 240, 30) - 30) < 1e-12);
    // 3.6 kWh in 60 min = 3.6 kW average = 3,600 W / 240 V = 15 A
    assert.ok(Math.abs(convertToAmps(3.6, 'kWh', 240, 60) - 15) < 1e-12);
    // 4.8 kW at 240 V = 20 A regardless of interval length
    assert.ok(Math.abs(convertToAmps(4.8, 'kW', 240, 15) - 20) < 1e-12);
    assert.ok(Math.abs(convertToAmps(4.8, 'kW', 240, 60) - 20) < 1e-12);
    // 2.08 kW at 208 V = 10 A; 1.2 kW at 120 V = 10 A
    assert.ok(Math.abs(convertToAmps(2.08, 'kW', 208, 60) - 10) < 1e-12);
    assert.ok(Math.abs(convertToAmps(1.2, 'kW', 120, 60) - 10) < 1e-12);
    // Amps pass-through
    assert.strictEqual(convertToAmps(78.5, 'Amps', 240, 15), 78.5);
  });

  it('satisfies round-trip invariant between convertToAmps and convertToKwh', () => {
    const voltages = [120, 208, 240] as const;
    const cadences = [15, 30, 60] as const;
    const kwhSamples = [0, 0.05, 1.25, 4.083, 14.96];

    for (const voltage of voltages) {
      for (const minutes of cadences) {
        for (const kwh of kwhSamples) {
          const amps = convertToAmps(kwh, 'kWh', voltage, minutes);
          const roundTrip = convertToKwh(amps, 'Amps', voltage, minutes);
          assert.ok(
            Math.abs(roundTrip - kwh) < 1e-12,
            `Failed round-trip for ${kwh} kWh @ ${voltage}V/${minutes}m: got ${roundTrip}`
          );
          const kw = kwh / (minutes / 60);
          const ampsFromKw = convertToAmps(kw, 'kW', voltage, minutes);
          assert.ok(Math.abs(ampsFromKw - amps) < 1e-12);
          assert.ok(Math.abs(convertToKwh(kw, 'kW', voltage, minutes) - kwh) < 1e-12);
        }
      }
    }
  });

  it('produces consistent IntervalDatum records', () => {
    const ts = new Date('2024-01-15T12:00:00.000Z');
    const datum = toIntervalDatum(ts, 2.4, 'kWh', 240, 15);
    assert.strictEqual(datum.timestamp, ts);
    assert.strictEqual(datum.value, 2.4);
    assert.strictEqual(datum.unit, 'kWh');
    assert.strictEqual(datum.voltage, 240);
    assert.strictEqual(datum.intervalMinutes, 15);
    assert.ok(Math.abs(datum.amps - 40) < 1e-12);
  });

  it('defaults non-positive or invalid voltage to 240 V residential standard (Issue #53)', () => {
    assert.strictEqual(VOLTAGE_DEFAULT, 240);
    const ts = new Date('2024-01-15T12:00:00.000Z');
    const datum = toIntervalDatum(ts, 2.4, 'kWh', 0, 60);
    assert.strictEqual(datum.voltage, 240);
    assert.ok(Math.abs(datum.amps - 10) < 1e-12);
    assert.ok(Math.abs(convertToAmps(2.4, 'kWh', 0, 60) - 10) < 1e-12);
    assert.ok(Math.abs(convertToAmps(2.4, 'kWh', -240, 60) - 10) < 1e-12);
    assert.ok(Math.abs(convertToAmps(2.4, 'kWh', Number.NaN, 60) - 10) < 1e-12);
    assert.ok(Math.abs(convertToKwh(10, 'Amps', 0, 60) - 2.4) < 1e-12);
  });

  it('formats amperage half-away-from-zero without IEEE-754 .05 round-down or -0.0 (Issue #53)', () => {
    assert.strictEqual(formatAmps(68.05), '68.1');
    assert.strictEqual(formatAmps(68.05, 2), '68.05');
    assert.strictEqual(formatAmps(85.0625), '85.1');
    assert.strictEqual(formatAmps(52.75), '52.8');
    assert.strictEqual(formatAmps(-15.0625), '-15.1');
    assert.strictEqual(formatAmps(-0.04), '0.0');
    assert.strictEqual(formatAmps(68.0499), '68.0');
    assert.strictEqual(formatAmps(Number.NaN), '0.0');
  });
});

describe('panel calculator verdict logic', () => {
  const baseInputs = (overrides: Partial<PanelInputs> = {}): PanelInputs => ({
    serviceRating: 100,
    mainBreaker: 100,
    breakerLoadingEnabled: false,
    breakerLoadingPercent: 80,
    busRating: 225,
    voltage: 240,
    existingLoads: [{ id: '1', name: 'One-year peak', amps: 40, continuous: false }],
    newLoads: [{ id: '2', name: 'Heat pump', amps: 30, continuous: true }],
    existingAdjustmentEnabled: true,
    existingAdjustmentPercent: 125,
    ...overrides
  });

  it('computes diversified load and OK verdict when margin >= 0', () => {
    // 40 * 1.25 = 50 A existing + 30 A new = 80 A <= 100 A -> OK, margin 20 A
    const verdict = calculateVerdict(baseInputs(), 40);
    assert.strictEqual(verdict.status, 'OK');
    assert.strictEqual(verdict.diversifiedLoad, 80);
    assert.strictEqual(verdict.availableMargin, 20);
  });

  it('treats exact zero margin as OK and negative margin as Upgrade', () => {
    // 40 * 1.25 + 50 = 100 A -> margin 0 -> OK
    const exact = calculateVerdict(
      baseInputs({ newLoads: [{ id: '2', name: 'EV', amps: 50, continuous: true }] }),
      40
    );
    assert.strictEqual(exact.status, 'OK');
    assert.strictEqual(exact.availableMargin, 0);

    // 40 * 1.25 + 50.1 = 100.1 A -> margin -0.1 -> Upgrade
    const over = calculateVerdict(
      baseInputs({ newLoads: [{ id: '2', name: 'EV', amps: 50.1, continuous: true }] }),
      40
    );
    assert.strictEqual(over.status, 'Upgrade');
    assert.ok(over.availableMargin < 0);
    assert.strictEqual(over.message, en.messages.verdictExceeds);
  });

  it('applies 80% breaker loading when enabled (NS Power SMOC default)', () => {
    // Effective capacity = 100 * 0.8 = 80 A; 40 * 1.25 + 35 = 85 A -> margin -5 A -> Upgrade
    const verdict = calculateVerdict(
      baseInputs({
        breakerLoadingEnabled: true,
        breakerLoadingPercent: 80,
        newLoads: [{ id: '2', name: 'Heat pump', amps: 35, continuous: true }]
      }),
      40
    );
    assert.strictEqual(verdict.status, 'Upgrade');
    assert.strictEqual(verdict.availableMargin, -5);
  });

  it('requires service upgrade when main breaker exceeds service rating', () => {
    const verdict = calculateVerdict(baseInputs({ serviceRating: 100, mainBreaker: 200 }), 40);
    assert.strictEqual(verdict.status, 'Upgrade');
    assert.strictEqual(verdict.message, en.messages.verdictServiceUpgrade);
  });

  it('sums loads via diversifiedLoad', () => {
    assert.strictEqual(
      diversifiedLoad([
        { id: 'a', name: 'A', amps: 12.5, continuous: false },
        { id: 'b', name: 'B', amps: 27.5, continuous: true }
      ]),
      40
    );
  });

  it('maintains exact arithmetic invariant and flags demonstrated-demand floor when adjustment < 100% (Issue #53)', () => {
    const cases: Array<{ label: string; inputs: PanelInputs; demand: number; expectFloor: boolean }> = [
      {
        label: 'standard 125% adjustment',
        inputs: baseInputs({ existingLoads: [{ id: '1', name: 'One-year peak', amps: 50, continuous: false }] }),
        demand: 50,
        expectFloor: false
      },
      {
        label: 'sub-100% adjustment (75%) triggers demonstrated-demand floor',
        inputs: baseInputs({
          existingLoads: [{ id: '1', name: 'One-year peak', amps: 50, continuous: false }],
          existingAdjustmentEnabled: true,
          existingAdjustmentPercent: 75
        }),
        demand: 50,
        expectFloor: true
      },
      {
        label: 'existing load below demonstrated peak triggers floor',
        inputs: baseInputs({
          existingLoads: [{ id: '1', name: 'One-year peak', amps: 37.5, continuous: false }],
          existingAdjustmentEnabled: false
        }),
        demand: 50,
        expectFloor: true
      }
    ];

    for (const tc of cases) {
      const summary = computePanelSummary(tc.inputs, tc.demand);
      assert.strictEqual(summary.demandFloorApplied, tc.expectFloor, tc.label);
      const expectedMargin =
        summary.effectiveCapacityAmps - (summary.evaluatedExistingAmps + summary.proposedLoadsAmps);
      assert.ok(
        Math.abs(expectedMargin - summary.availableMarginAmps) < 1e-12,
        `${tc.label}: displayed terms must sum to effectiveCapacity - availableMargin`
      );
      assert.strictEqual(summary.verdict.availableMargin, summary.availableMarginAmps);
    }

    // Confirm reportModel reflects the floor transparently in both EN and FR
    const flooredInputs = baseInputs({
      existingLoads: [{ id: '1', name: 'One-year peak', amps: 50, continuous: false }],
      existingAdjustmentEnabled: true,
      existingAdjustmentPercent: 75
    });
    const sampleRecords = [
      toIntervalDatum(new Date('2024-01-15T08:00:00.000Z'), 5, 'kWh', 240, 60),
      toIntervalDatum(new Date('2024-01-15T09:00:00.000Z'), 6, 'kWh', 240, 60),
      toIntervalDatum(new Date('2024-01-15T10:00:00.000Z'), 7, 'kWh', 240, 60),
      toIntervalDatum(new Date('2024-01-15T11:00:00.000Z'), 8, 'kWh', 240, 60),
      toIntervalDatum(new Date('2024-01-15T12:00:00.000Z'), 12, 'kWh', 240, 60) // 50 A peak
    ];
    const analysis: AnalysisState = { source: 'file', data: sampleRecords, mode: 'flexible', sourceFormat: 'csv' };
    const enModel = buildEngineeringReportModel({ analysis, jurisdictionId: 'CEC', inputs: flooredInputs, lang: 'en' });
    const frModel = buildEngineeringReportModel({ analysis, jurisdictionId: 'CEC', inputs: flooredInputs, lang: 'fr' });
    assert.strictEqual(enModel.summary.demandFloorApplied, true);
    assert.ok(enModel.loadRows[0].notes.includes('floored at observed peak 50.0 A'));
    assert.ok(frModel.loadRows[0].notes.includes('plancher au pic observé 50.0 A'));
  });

  it('preserves full unrounded 68.05 A peak through provenDemandAmps and 125% adjustment (Issue #53)', () => {
    // 4.083 kWh in 15 min @ 240 V = 16.332 kW = exactly 68.05 A
    const peakRecord = toIntervalDatum(new Date('2024-11-29T22:30:00.000Z'), 4.083, 'kWh', 240, 15);
    assert.ok(Math.abs(peakRecord.amps - 68.05) < 1e-12);
    const baseline = provenDemandAmps([peakRecord]);
    assert.ok(Math.abs(baseline - 68.05) < 1e-12, `Expected unrounded 68.05 A, got ${baseline}`);

    const summary = computePanelSummary(
      baseInputs({
        existingLoads: [{ id: '1', name: 'One-year peak', amps: baseline, continuous: false }],
        newLoads: [{ id: '2', name: 'Heat pump', amps: 30, continuous: true }],
        existingAdjustmentEnabled: true,
        existingAdjustmentPercent: 125
      }),
      baseline
    );
    // 68.05 * 1.25 = 85.0625 A (previously rounded down to 68.0 * 1.25 = 85.0 A)
    assert.ok(Math.abs(summary.evaluatedExistingAmps - 85.0625) < 1e-12);
    assert.ok(Math.abs(summary.totalAugmentedAmps - 115.0625) < 1e-12);
    assert.ok(Math.abs(summary.availableMarginAmps - -15.0625) < 1e-12);
    assert.strictEqual(formatAmps(summary.evaluatedExistingAmps), '85.1');
    assert.strictEqual(formatAmps(summary.availableMarginAmps), '-15.1');
  });
});

describe('Category A PDF and i18n defensive regressions', () => {
  it('encodes French WinAnsi ligatures (Œ, œ, Ÿ, ™) without turning them into ?', async () => {
    const blob = buildSummaryPdf({
      documentTitle: 'Mise en œuvre — Cœur du panneau™',
      sections: [{ title: 'Résumé', placeholder: 'Œuvre complète' }]
    });
    const content = Buffer.from(await blob.arrayBuffer()).toString('latin1');
    assert.ok(content.includes('Mise en \\234uvre \\227 C\\234ur du panneau\\231'));
    assert.ok(content.includes('\\214uvre compl\\350te'));
  });

  it('guards against zero-dimension images without emitting NaN or Infinity in PDF', async () => {
    const blob = buildSummaryPdf({
      documentTitle: 'Zero Dimension Guard',
      sections: [
        {
          title: 'Invalid image fallback',
          image: { data: new Uint8Array([255, 216, 255, 217]), width: 0, height: 0 },
          placeholder: 'No chart available'
        }
      ]
    });
    const content = Buffer.from(await blob.arrayBuffer()).toString('latin1');
    assert.ok(!content.includes('NaN'));
    assert.ok(!content.includes('Infinity'));
    assert.ok(content.includes('No chart available'));
  });

  it('produces exact xref byte offsets matching startxref', async () => {
    const blob = buildSummaryPdf({
      documentTitle: 'Rapport sommaire',
      sections: [{ title: 'Profil', placeholder: 'Aucun graphique' }],
      disclaimer: 'Outil de présélection seulement.'
    });
    const content = Buffer.from(await blob.arrayBuffer()).toString('latin1');
    const actualXref = content.indexOf('\nxref\n') + 1;
    const match = content.match(/startxref\n(\d+)\n%%EOF/);
    assert.ok(match);
    assert.strictEqual(Number(match[1]), actualXref);
  });

  it('localizes newly added defensive error messages to French', () => {
    assert.strictEqual(
      localizeError('Uploaded XML cannot contain DOCTYPE or entity declarations.', 'fr'),
      fr.messages.xmlDoctypeNotAllowed
    );
    assert.strictEqual(
      localizeError('At least one section is required to build the PDF.', 'fr'),
      fr.messages.pdfSectionRequired
    );
    assert.strictEqual(
      localizeError('Unable to generate the PDF report.', 'fr'),
      fr.messages.unableGeneratePdf
    );
  });
});
