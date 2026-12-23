import assert from 'assert';
import { describe, it } from 'node:test';
import { convertToAmps, convertToKwh, toIntervalDatum } from '../src/lib/units.js';
import { calculateVerdict, diversifiedLoad } from '../src/lib/calc.js';
import { buildSummaryPdf } from '../src/lib/pdf.js';
import { en, fr, localizeError } from '../src/content/i18n.js';
import type { PanelInputs } from '../src/types.js';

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
