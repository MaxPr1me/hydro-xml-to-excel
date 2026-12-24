import assert from 'assert';
import { describe, it } from 'node:test';
import { en, fr, localizeError, relabelDefault } from '../src/content/i18n.js';

describe('localizeError', () => {
  it('translates static source messages to French and leaves English unchanged', () => {
    const message = 'Worksheet is empty.';
    assert.strictEqual(localizeError(message, 'fr'), fr.messages.worksheetEmpty);
    assert.strictEqual(localizeError(message, 'en'), message);
    assert.strictEqual(localizeError(en.home.manualError, 'fr'), fr.home.manualError);
    assert.strictEqual(localizeError(en.messages.xmlNonElectricity, 'fr'), fr.messages.xmlNonElectricity);
    assert.strictEqual(localizeError(en.messages.xmlUnsupportedUnit, 'fr'), fr.messages.xmlUnsupportedUnit);
    assert.strictEqual(localizeError(en.messages.xmlCumulativeOnly, 'fr'), fr.messages.xmlCumulativeOnly);
    assert.strictEqual(localizeError(en.messages.xmlNoDeliveredStream, 'fr'), fr.messages.xmlNoDeliveredStream);
    assert.strictEqual(localizeError(en.messages.xmlAmbiguousStreams, 'fr'), fr.messages.xmlAmbiguousStreams);
    assert.strictEqual(localizeError(en.messages.xmlMicroKwhAdjusted, 'fr'), fr.messages.xmlMicroKwhAdjusted);
    assert.strictEqual(localizeError(en.messages.xmlMixedDurations, 'fr'), fr.messages.xmlMixedDurations);
    assert.strictEqual(localizeError(en.messages.smocGaps, 'fr'), fr.messages.smocGaps);
    assert.strictEqual(localizeError(en.messages.irregularIntervals, 'fr'), fr.messages.irregularIntervals);
  });

  it('translates dynamic messages while keeping their values', () => {
    assert.strictEqual(
      localizeError('We expected 15/30/60-minute data; detected 5-minute cadence.', 'fr'),
      'Données aux 15/30/60 minutes attendues; cadence de 5 minutes détectée.'
    );
    assert.strictEqual(
      localizeError('Only the first 200,000 rows were processed to keep the browser responsive on GitHub Pages.', 'fr'),
      fr.messages.rowLimit('200,000')
    );
    assert.strictEqual(
      localizeError('Only the most recent 100,000 rows were processed to keep the browser responsive on GitHub Pages.', 'fr'),
      fr.messages.rowLimitRecent('100,000')
    );
    assert.strictEqual(
      localizeError('Skipped 250 rows with invalid timestamps or non-numeric readings during import.', 'fr'),
      fr.messages.skippedInvalidRows('250')
    );
    assert.strictEqual(
      localizeError(
        'Not enough data for analysis. At least one year of data is required (about 65 days missing; 300 days provided).',
        'fr'
      ),
      fr.messages.insufficientCoverageDays('65', '300')
    );
    assert.strictEqual(
      localizeError(
        'Not enough data for analysis. At least one year of data is required (about 1 day missing; 364 days provided).',
        'fr'
      ),
      fr.messages.insufficientCoverageDays('1', '364')
    );
    assert.strictEqual(
      localizeError(
        'Historical data may be outdated: the latest reading is from 2024-04-02 (more than 12 months ago). Calculations are supposed to use the latest year of utility data; confirm acceptance with the AHJ.',
        'fr'
      ),
      fr.messages.staleDataWarning('2024-04-02')
    );
    assert.strictEqual(
      localizeError('Resolved 4 duplicate timestamps with conflicting values by keeping the highest reading.', 'fr'),
      fr.messages.xmlDuplicateResolved('4')
    );
    assert.strictEqual(
      localizeError(
        'Multiple eligible electricity streams (2) were found in this Green Button XML; the most complete stream was selected automatically.',
        'fr'
      ),
      fr.messages.xmlMultipleStreams('2')
    );
    assert.strictEqual(
      localizeError(
        'Mixed interval cadences detected across the series (both 15-minute and 60-minute intervals). Upload a file with a single consistent cadence.',
        'fr'
      ),
      fr.messages.mixedCadence('15', '60')
    );
    assert.strictEqual(
      localizeError(
        'Interval data is too incomplete for analysis (0.6% complete: 51 of 8,761 expected intervals; at least 90% is required).',
        'fr'
      ),
      fr.messages.insufficientCompleteness('0.6', '51', '8,761', '90')
    );
    assert.strictEqual(
      localizeError(
        'Interval data has a contiguous missing gap of 30.0 days (maximum allowed is 14 days). Continuous 12-month coverage is required to establish demonstrated peak demand.',
        'fr'
      ),
      fr.messages.excessiveContiguousGap('30.0', '14')
    );
    assert.strictEqual(
      localizeError(
        'Interval data completeness is 95.0% (438 missing of 8,761 expected intervals). Confirm that missing readings do not coincide with peak demand.',
        'fr'
      ),
      fr.messages.completenessWarning('95.0', '438', '8,761')
    );
    assert.strictEqual(
      localizeError(
        'Interval data contains a contiguous missing gap of 72 hours. Confirm with the AHJ that this gap did not occur during peak seasonal load.',
        'fr'
      ),
      fr.messages.contiguousGapWarning('72')
    );
  });

  it('passes unknown messages through untouched', () => {
    assert.strictEqual(localizeError('Something unexpected', 'fr'), 'Something unexpected');
  });

  it('has a French string for every English message', () => {
    for (const key of Object.keys(en.messages) as Array<keyof typeof en.messages>) {
      assert.strictEqual(typeof fr.messages[key], typeof en.messages[key], key);
      if (typeof en.messages[key] === 'string') {
        assert.notStrictEqual(fr.messages[key], en.messages[key], key);
      }
    }
  });
});

describe('relabelDefault', () => {
  it('switches default load names between languages but keeps custom names', () => {
    assert.strictEqual(relabelDefault(en.chart.peakLine, 'fr'), fr.chart.peakLine);
    assert.strictEqual(relabelDefault(fr.calculator.proposedLoads, 'en'), en.calculator.proposedLoads);
    assert.strictEqual(relabelDefault('Heat pump', 'fr'), 'Heat pump');
  });
});
