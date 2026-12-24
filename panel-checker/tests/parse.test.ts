import assert from 'assert';
import { describe, it } from 'node:test';
import * as XLSX from 'xlsx';
import {
  buildGreenButtonPreview,
  computeDemandStats,
  excelSerialDateToDate,
  guessTimestampColumn,
  guessValueColumn,
  hasActiveReverseFlow,
  hasBidirectionalIndicator,
  inferCadenceMinutes,
  mapRecords,
  parseCsv,
  parseExcel,
  parseNsPowerSmocRows,
  parseNumericValue,
  parseTimestampString,
  resolveKnownXmlMapping,
  tryComputeDemandStats,
  type GreenButtonFeed,
  type GreenButtonReading
} from '../src/lib/parse.js';
import type { CsvPreview, IntervalDatum } from '../src/types.js';

const HOURS_PER_YEAR = 365 * 24;

function hourlyReadings(startSeconds: number, count: number, value: number): GreenButtonReading[] {
  return Array.from({ length: count }, (_, index) => ({ start: startSeconds + index * 3600, value }));
}

function peakAmps(preview: CsvPreview): number {
  return preview.rows.reduce((max, row) => Math.max(max, Number(row.amps)), 0);
}

function formatLocalTimestamp(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  let hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  const suffix = hours >= 12 ? 'p.m.' : 'a.m.';
  hours = hours % 12 || 12;
  const hourString = String(hours).padStart(2, '0');
  return `${year}-${month}-${day} ${hourString}:${minutes}:${seconds} ${suffix}`;
}

function buildSmocPreview(
  columns: string[],
  intervalMinutes: number,
  days: number,
  ampsA: number,
  ampsC?: number
): CsvPreview {
  const rows: Record<string, string>[] = [];
  const totalIntervals = Math.floor((days * 24 * 60) / intervalMinutes);
  const start = new Date('2024-01-01T00:00:00');
  for (let i = 0; i < totalIntervals; i += 1) {
    const timestamp = new Date(start.getTime() + i * intervalMinutes * 60_000);
    const record: Record<string, string> = {};
    columns.forEach((column) => {
      if (column.toLowerCase().includes('timestamp')) {
        record[column] = formatLocalTimestamp(timestamp);
      } else if (column.toLowerCase().includes('max a(a)')) {
        record[column] = (ampsA + (i % 3)).toString();
      } else if (column.toLowerCase().includes('max a(c)')) {
        record[column] = ampsC !== undefined ? (ampsC + (i % 2)).toString() : '';
      } else {
        record[column] = 'spare';
      }
    });
    rows.push(record);
  }
  return { columns, rows };
}

describe('timestamp detection', () => {
  it('finds timestamp when not first column', () => {
    const preview: CsvPreview = {
      columns: ['kWh', 'reading time', 'value'],
      rows: [
        { kWh: '1.2', 'reading time': '2024-01-01T00:00:00Z', value: '3.3' },
        { kWh: '1.4', 'reading time': '2024-01-01T00:15:00Z', value: '3.7' }
      ]
    };
    const detected = guessTimestampColumn(preview);
    assert.equal(detected, 'reading time');
  });
});

describe('value column detection', () => {
  it('prefers energy headers over numeric account or meter numbers', () => {
    const preview: CsvPreview = {
      columns: ['Account Number', 'Interval Start Date/Time', 'Net Consumption (kWh)'],
      rows: [
        { 'Account Number': '1234567', 'Interval Start Date/Time': '2024-01-01 00:00', 'Net Consumption (kWh)': '0.52' },
        { 'Account Number': '1234567', 'Interval Start Date/Time': '2024-01-01 01:00', 'Net Consumption (kWh)': '' }
      ]
    };
    assert.equal(guessValueColumn(preview, 'Interval Start Date/Time'), 'Net Consumption (kWh)');
  });

  it('skips identifier columns when no energy header exists', () => {
    const preview: CsvPreview = {
      columns: ['Meter Number', 'Timestamp', 'Reading'],
      rows: [
        { 'Meter Number': '998877', Timestamp: '2024-01-01 00:00', Reading: '1.1' },
        { 'Meter Number': '998877', Timestamp: '2024-01-01 01:00', Reading: '0.9' }
      ]
    };
    assert.equal(guessValueColumn(preview, 'Timestamp'), 'Reading');
  });
});

describe('CSV parsing', () => {
  it('ignores extra trailing fields beyond the header row', () => {
    const preview = parseCsv('timestamp,kWh\n2024-01-01 00:00,0.5,\n2024-01-01 01:00,0.7,,\n');
    assert.deepEqual(preview.columns, ['timestamp', 'kWh']);
    assert.equal(preview.rows[1].kWh, '0.7');
    assert.ok(!('__parsed_extra' in preview.rows[0]));
  });
});

describe('record mapping', () => {
  it('skips rows with invalid timestamps such as a trailing totals row', () => {
    const start = new Date('2024-01-01T00:00:00Z').getTime();
    const rows = Array.from({ length: HOURS_PER_YEAR }, (_, index) => ({
      time: new Date(start + index * 3_600_000).toISOString(),
      kwh: '1'
    }));
    rows.push({ time: 'Total', kwh: String(HOURS_PER_YEAR) });

    const result = mapRecords({ columns: ['time', 'kwh'], rows }, { timeColumn: 'time', valueColumn: 'kwh', unit: 'kWh', voltage: 240 });
    assert.equal(result.data.length, HOURS_PER_YEAR);
    assert.ok(result.data.every((item) => !Number.isNaN(item.timestamp.getTime())));
    assert.equal(result.cadenceMinutes, 60);
  });
});

describe('Green Button feeds', () => {
  const start = Date.UTC(2024, 0, 1, 5) / 1000;
  const delivered = { flowDirection: 1, accumulationBehaviour: 4, intervalLength: 3600, powerOfTenMultiplier: -3 };

  it('accepts exactly one year of hourly readings', () => {
    const readings = hourlyReadings(start, HOURS_PER_YEAR, 1_000_000);
    const feed: GreenButtonFeed = { tzOffsetSeconds: -18000, streams: [{ readingType: delivered, readings }], allReadings: readings, firstMultiplier: -3 };
    assert.equal(buildGreenButtonPreview(feed).rows.length, HOURS_PER_YEAR);
  });

  it('uses only the delivered interval stream and its multiplier', () => {
    const register = hourlyReadings(start, HOURS_PER_YEAR, 95_000_000);
    const net = hourlyReadings(start, HOURS_PER_YEAR, 500_000);
    const forward = hourlyReadings(start, HOURS_PER_YEAR, 2_000_000);
    const feed: GreenButtonFeed = {
      tzOffsetSeconds: -18000,
      streams: [
        { readingType: { flowDirection: 1, accumulationBehaviour: 1, intervalLength: 86400, powerOfTenMultiplier: 0 }, readings: register },
        { readingType: { ...delivered, flowDirection: 4 }, readings: net },
        { readingType: delivered, readings: forward }
      ],
      allReadings: [...register, ...net, ...forward],
      firstMultiplier: 0
    };

    const preview = buildGreenButtonPreview(feed);
    assert.equal(preview.rows.length, HOURS_PER_YEAR);
    // 2,000,000 x 10^-3 Wh = 2 kWh per hour -> 2 kW / 240 V = 8.33 A
    assert.equal(peakAmps(preview), 8.33);
  });

  it('falls back to every reading when no delivered interval stream is linked', () => {
    const readings = hourlyReadings(start, HOURS_PER_YEAR, 1_200_000);
    const feed: GreenButtonFeed = { tzOffsetSeconds: -18000, streams: [], allReadings: readings, firstMultiplier: -3 };
    assert.equal(peakAmps(buildGreenButtonPreview(feed)), 5);
  });

  it('rejects linked non-delivered streams rather than falling back to allReadings', () => {
    const exported = hourlyReadings(start, HOURS_PER_YEAR, 2_000_000);
    const register = hourlyReadings(start, HOURS_PER_YEAR, 95_000_000);
    const feed: GreenButtonFeed = {
      tzOffsetSeconds: -18000,
      streams: [
        { readingType: { ...delivered, flowDirection: 19 }, readings: exported },
        { readingType: { flowDirection: 1, accumulationBehaviour: 1, intervalLength: 86400, powerOfTenMultiplier: 0 }, readings: register }
      ],
      allReadings: [...exported, ...register],
      firstMultiplier: -3
    };
    assert.throws(
      () => buildGreenButtonPreview(feed),
      /does not contain a delivered interval electricity consumption stream/
    );
  });

  it('keeps true UTC instants and aligns hourly rows to local half-hour zones', () => {
    // Newfoundland (UTC-3:30): local midnight is 03:30 UTC.
    const nlStart = Date.UTC(2024, 0, 1, 3, 30) / 1000;
    const readings = hourlyReadings(nlStart, HOURS_PER_YEAR, 1_000_000);
    const feed: GreenButtonFeed = { tzOffsetSeconds: -12600, streams: [{ readingType: delivered, readings }], allReadings: readings, firstMultiplier: -3 };

    const preview = buildGreenButtonPreview(feed);
    assert.equal(preview.rows.length, HOURS_PER_YEAR);
    assert.equal(preview.rows[0].timestamp, '2024-01-01T03:30:00.000Z');
  });
});

describe('XML auto-mapping detection', () => {
  it('returns a mapping for canonical Green Button previews', () => {
    const preview: CsvPreview = {
      columns: ['timestamp', 'energy_kwh', 'amps'],
      rows: [
        { timestamp: '2024-01-01T00:00:00Z', energy_kwh: '0.5', amps: '4.2' },
        { timestamp: '2024-01-01T01:00:00Z', energy_kwh: '0.4', amps: '3.9' }
      ]
    };

    const mapping = resolveKnownXmlMapping(preview);
    assert.ok(mapping);
    assert.equal(mapping?.timeColumn, 'timestamp');
    assert.equal(mapping?.valueColumn, 'energy_kwh');
    assert.equal(mapping?.unit, 'kWh');
    assert.equal(mapping?.voltage, 240);
  });

  it('returns null when timestamp or value columns cannot be inferred', () => {
    const preview: CsvPreview = {
      columns: ['foo', 'bar'],
      rows: [{ foo: 'a', bar: 'b' }]
    };

    const mapping = resolveKnownXmlMapping(preview);
    assert.equal(mapping, null);
  });
});

describe('cadence inference', () => {
  it('uses the dominant interval across many samples', () => {
    const timestamps = [0, 15, 30, 45, 60, 75, 90].map(
      (offset) => new Date(new Date('2024-01-01T00:00:00Z').getTime() + offset * 60_000)
    );
    const cadence = inferCadenceMinutes(timestamps);
    assert.equal(cadence, 15);
  });
});

describe('demand statistics for display', () => {
  it('returns null instead of throwing when cadence cannot be validated', () => {
    const records: IntervalDatum[] = [0, 7, 20, 26].map((offset) => ({
      timestamp: new Date(Date.UTC(2024, 0, 1, 0, offset)),
      value: 1,
      unit: 'kWh',
      amps: 10,
      voltage: 240,
      intervalMinutes: 15
    }));

    assert.throws(() => computeDemandStats(records));
    assert.equal(tryComputeDemandStats(records), null);
  });
});

describe('NS Power SMOC parser', () => {
  it('parses typical files using the max amps across phases', () => {
    const preview = buildSmocPreview(
      ['Max A(c)', 'Interval Period End Timestamp Local', 'Max A(a)'],
      60,
      365,
      12,
      8
    );
    const result = parseNsPowerSmocRows(preview.columns, preview.rows);
    assert.equal(result.cadenceMinutes, 60);
    assert.equal(result.unit, 'Amps');
    assert.ok(result.maxAmps > 12);
  });

  it('falls back to a single Max A column when only one exists', () => {
    const preview = buildSmocPreview(['Interval Period End Timestamp Local', 'Max A(a)'], 60, 365, 15);
    const result = parseNsPowerSmocRows(preview.columns, preview.rows);
    assert.equal(result.cadenceMinutes, 60);
    assert.equal(result.unit, 'Amps');
  });

  it('tolerates occasional missing intervals that line up with the detected cadence', () => {
    const preview = buildSmocPreview(
      ['Interval Period End Timestamp Local', 'Max A(a)', 'Max A(c)'],
      15,
      370,
      10,
      12
    );

    const trimmedRows = preview.rows.filter((_, index) => (index + 1) % 50 !== 0);
    const result = parseNsPowerSmocRows(preview.columns, trimmedRows);

    assert.equal(result.cadenceMinutes, 15);
    assert.ok(result.data.length < preview.rows.length);
  });

  it('merges duplicate timestamps by keeping the highest amperage', () => {
    const preview = buildSmocPreview(
      ['Interval Period End Timestamp Local', 'Max A(a)', 'Max A(c)'],
      15,
      370,
      8,
      10
    );

    const duplicatedRows = [...preview.rows];
    duplicatedRows.push({ ...preview.rows[preview.rows.length - 1], 'Max A(a)': '30' });
    duplicatedRows.push({ ...preview.rows[preview.rows.length - 3], 'Max A(c)': '25' });

    const result = parseNsPowerSmocRows(preview.columns, duplicatedRows);

    const uniqueTimestamps = new Set(result.data.map((item) => item.timestamp.getTime()));

    assert.equal(result.data.length, uniqueTimestamps.size);
    assert.ok(result.maxAmps >= 30);
  });

  it('throws on malformed timestamps', () => {
    const preview: CsvPreview = {
      columns: ['Interval Period End Timestamp Local', 'Max A(a)', 'Max A(c)'],
      rows: [
        {
          'Interval Period End Timestamp Local': 'not-a-date',
          'Max A(a)': '10',
          'Max A(c)': '12'
        }
      ]
    };

    assert.throws(() => parseNsPowerSmocRows(preview.columns, preview.rows));
  });
});

describe('Excel & CSV hardening (Issue #50)', () => {
  it('decodes Excel serial dates via Date.UTC without browser-TZ shift and ignores non-date numbers', async () => {
    // 43831 = 2020-01-01 00:00:00, 43831.041666666664 = 2020-01-01 01:00:00 (with IEEE-754 float tail)
    assert.strictEqual(
      excelSerialDateToDate(43831, XLSX.SSF.parse_date_code)?.toISOString(),
      '2020-01-01T00:00:00.000Z'
    );
    assert.strictEqual(
      excelSerialDateToDate(43831.041666666664, XLSX.SSF.parse_date_code)?.toISOString(),
      '2020-01-01T01:00:00.000Z'
    );
    // Non-date numbers (kWh reading 0.33, Account Number 1635773) are rejected cleanly
    assert.strictEqual(excelSerialDateToDate(0.33, XLSX.SSF.parse_date_code), null);
    assert.strictEqual(excelSerialDateToDate(1635773, XLSX.SSF.parse_date_code), null);

    // Workbook with serial dates parses identically in UTC regardless of host browser TZ
    const aoa: Array<Array<string | number>> = [['Account', 'Date', 'kWh']];
    for (let i = 0; i < 48; i += 1) {
      aoa.push([1635773, 44197 + i / 24, 1.25]);
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Sheet1');
    const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const { preview } = await parseExcel(out);
    assert.strictEqual(preview.rows[0].Date, '2021-01-01T00:00:00.000Z');
    assert.strictEqual(preview.rows[1].Date, '2021-01-01T01:00:00.000Z');
    assert.strictEqual(preview.rows[24].Date, '2021-01-02T00:00:00.000Z');
  });

  it('retains the most recent 100,000 rows for oldest-first >100k-row Excel workbooks (capturing latest peak)', async () => {
    // 105,000 15-min rows (~3 years oldest-first): inject a 12 kWh peak (= 200 A) in the very last month (row 104,500)
    const totalRows = 105_000;
    const startSerial = 44562; // 2022-01-01 00:00:00
    const aoa: Array<Array<string | number>> = [['Timestamp', 'Usage (kWh)']];
    for (let i = 0; i < totalRows; i += 1) {
      aoa.push([startSerial + i / 96, i === 104_500 ? 12 : 0.6]);
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Interval');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const { preview, warning } = await parseExcel(buf);
    assert.strictEqual(preview.rows.length, 100_000);
    assert.ok(warning && warning.includes('Only the most recent'), `Expected tail warning, got: ${warning}`);

    const mapped = mapRecords(preview, {
      timeColumn: 'Timestamp',
      valueColumn: 'Usage (kWh)',
      unit: 'kWh',
      voltage: 240
    });
    // 12 kWh in 15 min = 48 kW = 200 A @ 240 V — would have been LOST under oldest-first slice(0, 100_000)!
    assert.ok(Math.abs(mapped.maxAmps - 200) < 1e-6, `Expected 200 A latest peak, got ${mapped.maxAmps}`);
  });

  it('merges duplicate CSV timestamps deterministically via Math.max without skewing percentile95', () => {
    const start = Date.UTC(2025, 0, 1, 0, 0, 0);
    const baseRows = Array.from({ length: HOURS_PER_YEAR }, (_, i) => ({
      timestamp: new Date(start + i * 3_600_000).toISOString(),
      kwh: '1.2'
    }));
    // Inject conflicting duplicate on hour 500 (1.2 vs 4.8 kWh = 20 A) + 100 identical duplicates on hour 10
    const dupLowFirst = [
      ...baseRows,
      ...Array.from({ length: 100 }, () => ({ timestamp: baseRows[10].timestamp, kwh: '1.2' })),
      { timestamp: baseRows[500].timestamp, kwh: '4.8' }
    ];
    const dupHighFirst = [
      { timestamp: baseRows[500].timestamp, kwh: '4.8' },
      ...baseRows,
      ...Array.from({ length: 100 }, () => ({ timestamp: baseRows[10].timestamp, kwh: '1.2' }))
    ];

    const r1 = mapRecords(
      { columns: ['timestamp', 'kwh'], rows: dupLowFirst },
      { timeColumn: 'timestamp', valueColumn: 'kwh', unit: 'kWh', voltage: 240 }
    );
    const r2 = mapRecords(
      { columns: ['timestamp', 'kwh'], rows: dupHighFirst },
      { timeColumn: 'timestamp', valueColumn: 'kwh', unit: 'kWh', voltage: 240 }
    );

    assert.strictEqual(r1.data.length, HOURS_PER_YEAR);
    assert.strictEqual(r2.data.length, HOURS_PER_YEAR);
    assert.ok(Math.abs(r1.maxAmps - 20) < 1e-6);
    assert.ok(Math.abs(r2.maxAmps - 20) < 1e-6);
    assert.strictEqual(computeDemandStats(r1.data)?.percentile95, computeDemandStats(r2.data)?.percentile95);
    assert.ok(r1.warnings?.some((w) => w.includes('Resolved 1 duplicate timestamp with conflicting values')));
  });

  it('handles DD/MM/YYYY dates, DST spring-forward naive strings, metadata preambles, French decimal commas, and discardedRowCount', () => {
    // 1. Timezone-naive DST spring-forward string never collides with next hour
    assert.strictEqual(parseTimestampString('3/10/2024, 2:45:00 AM', 'MDY')?.toISOString(), '2024-03-10T02:45:00.000Z');
    assert.strictEqual(parseTimestampString('3/10/2024, 3:45:00 AM', 'MDY')?.toISOString(), '2024-03-10T03:45:00.000Z');

    // 2. French decimal comma parsing
    assert.strictEqual(parseNumericValue('0,45'), 0.45);
    assert.strictEqual(parseNumericValue('12,75'), 12.75);
    assert.strictEqual(parseNumericValue('not-a-number'), null);

    // 3. Utility CSV with multi-line preamble + UTF-8 BOM + DD/MM/YYYY + semicolon + French decimal comma + trailing Total row
    const startUtc = Date.UTC(2025, 0, 1, 0, 0, 0);
    const lines = [
      '\uFEFFCompte;99887766',
      'Adresse;123 rue Principale',
      '',
      'Date;Consommation (kWh)'
    ];
    for (let i = 0; i < HOURS_PER_YEAR; i += 1) {
      const d = new Date(startUtc + i * 3_600_000);
      const dd = String(d.getUTCDate()).padStart(2, '0');
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const yyyy = d.getUTCFullYear();
      const hh = String(d.getUTCHours()).padStart(2, '0');
      const val = i === 100 ? '4,80' : '1,20';
      lines.push(`${dd}/${mm}/${yyyy} ${hh}:00;${val}`);
    }
    lines.push('Total;10515,60');

    const preview = parseCsv(lines.join('\n'));
    assert.deepStrictEqual(preview.columns, ['Date', 'Consommation (kWh)']);
    const mapped = mapRecords(preview, {
      timeColumn: 'Date',
      valueColumn: 'Consommation (kWh)',
      unit: 'kWh',
      voltage: 240
    });
    assert.strictEqual(mapped.data.length, HOURS_PER_YEAR);
    assert.strictEqual(mapped.discardedRowCount, 1);
    assert.strictEqual(mapped.coverageStart.toISOString(), '2025-01-01T00:00:00.000Z');
    assert.ok(Math.abs(mapped.maxAmps - 20) < 1e-6);
  });
});

describe('Interval completeness and full-series cadence validation (Issue #51)', () => {
  it('rejects sparse datasets spanning 365 days with < 90% completeness (50 rows + 1 row a year later)', () => {
    const start = Date.UTC(2025, 0, 1, 0, 0, 0);
    const rows = Array.from({ length: 50 }, (_, i) => ({
      timestamp: new Date(start + i * 3_600_000).toISOString(),
      kwh: '1.2'
    }));
    rows.push({ timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, 0)).toISOString(), kwh: '1.5' });

    assert.throws(
      () =>
        mapRecords(
          { columns: ['timestamp', 'kwh'], rows },
          { timeColumn: 'timestamp', valueColumn: 'kwh', unit: 'kWh', voltage: 240 }
        ),
      /Interval data is too incomplete for analysis \(0\.6% complete: 51 of 8,761 expected intervals; at least 90% is required\)/
    );
  });

  it('rejects datasets with a contiguous 30-day winter missing gap (> 14 days)', () => {
    const start = Date.UTC(2024, 0, 1, 0, 0, 0);
    // 365 days hourly, dropping hours 240..959 (30 full days = 720 hours) -> 91.8% complete overall, but 30-day contiguous gap
    const rows = Array.from({ length: HOURS_PER_YEAR + 1 }, (_, i) => ({
      timestamp: new Date(start + i * 3_600_000).toISOString(),
      kwh: '1.5'
    })).filter((_, i) => i < 240 || i >= 960);

    assert.throws(
      () =>
        mapRecords(
          { columns: ['timestamp', 'kwh'], rows },
          { timeColumn: 'timestamp', valueColumn: 'kwh', unit: 'kWh', voltage: 240 }
        ),
      /Interval data has a contiguous missing gap of 30\.0 days \(maximum allowed is 14 days\)/
    );
  });

  it('rejects mixed-cadence datasets across the full series (50 hourly rows + 35,000 15-min rows, and reverse)', () => {
    const start = Date.UTC(2024, 0, 1, 0, 0, 0);
    const hourly50 = Array.from({ length: 50 }, (_, i) => ({
      timestamp: new Date(start + i * 3_600_000).toISOString(),
      kwh: '2.4'
    }));
    const start15 = start + 50 * 3_600_000;
    const quarter35k = Array.from({ length: 35_000 }, (_, i) => ({
      timestamp: new Date(start15 + i * 900_000).toISOString(),
      kwh: '0.6'
    }));

    assert.throws(
      () =>
        mapRecords(
          { columns: ['timestamp', 'kwh'], rows: [...hourly50, ...quarter35k] },
          { timeColumn: 'timestamp', valueColumn: 'kwh', unit: 'kWh', voltage: 240 }
        ),
      /Mixed interval cadences detected across the series \(both 15-minute and 60-minute intervals\)/
    );

    // Reverse: full year of hourly rows with 50 15-minute rows injected mid-year
    const hourlyYear = Array.from({ length: HOURS_PER_YEAR }, (_, i) => ({
      timestamp: new Date(start + i * 3_600_000).toISOString(),
      kwh: '1.2'
    }));
    const mid15 = Array.from({ length: 50 }, (_, i) => ({
      timestamp: new Date(start + 4000 * 3_600_000 + (i + 1) * 900_000).toISOString(),
      kwh: '0.4'
    }));
    assert.throws(
      () =>
        mapRecords(
          { columns: ['timestamp', 'kwh'], rows: [...hourlyYear, ...mid15] },
          { timeColumn: 'timestamp', valueColumn: 'kwh', unit: 'kWh', voltage: 240 }
        ),
      /Mixed interval cadences detected across the series \(both 15-minute and 60-minute intervals\)/
    );
  });

  it('warns (non-blocking) for 90%–98% completeness and >24h contiguous gaps, and passes realistic 99.5% files cleanly', () => {
    const start = Date.UTC(2025, 0, 1, 0, 0, 0);

    // 1. 95% complete (scattered single-hour drops) -> passes with completeness warning and no gap warning
    const rows95 = Array.from({ length: HOURS_PER_YEAR + 1 }, (_, i) => ({
      timestamp: new Date(start + i * 3_600_000).toISOString(),
      kwh: i === 100 ? '4.8' : '1.2'
    })).filter((_, i) => i === 0 || i === HOURS_PER_YEAR || i % 20 !== 10);

    const res95 = mapRecords(
      { columns: ['timestamp', 'kwh'], rows: rows95 },
      { timeColumn: 'timestamp', valueColumn: 'kwh', unit: 'kWh', voltage: 240 }
    );
    assert.ok(res95.completeness && res95.completeness.completenessPercent >= 94.9 && res95.completeness.completenessPercent < 96);
    assert.ok(res95.warnings?.some((w) => w.includes('Interval data completeness is 95.0%')));
    assert.ok(!res95.warnings?.some((w) => w.includes('contiguous missing gap')));
    const stats95 = computeDemandStats(res95.data);
    assert.ok(stats95 && stats95.expectedIntervals === HOURS_PER_YEAR + 1);
    assert.strictEqual(stats95.missingIntervals, res95.completeness?.missingIntervals);

    // 2. 72-hour contiguous outage (>24h, <=14d) at 99.2% overall completeness -> passes with gap warning
    const rowsGap72 = Array.from({ length: HOURS_PER_YEAR + 1 }, (_, i) => ({
      timestamp: new Date(start + i * 3_600_000).toISOString(),
      kwh: '1.2'
    })).filter((_, i) => i < 1000 || i >= 1072);

    const resGap72 = mapRecords(
      { columns: ['timestamp', 'kwh'], rows: rowsGap72 },
      { timeColumn: 'timestamp', valueColumn: 'kwh', unit: 'kWh', voltage: 240 }
    );
    assert.ok(resGap72.warnings?.some((w) => w.includes('contiguous missing gap of 72 hours')));
    assert.ok(!resGap72.warnings?.some((w) => w.includes('Interval data completeness is')));

    // 3. Realistic 99.5% complete file with 2 missing DST hours -> passes with zero completeness/gap warnings
    const rows995 = Array.from({ length: HOURS_PER_YEAR + 1 }, (_, i) => ({
      timestamp: new Date(start + i * 3_600_000).toISOString(),
      kwh: '1.2'
    })).filter((_, i) => i !== 1600 && i !== 1601 && (i % 250 !== 125));

    const res995 = mapRecords(
      { columns: ['timestamp', 'kwh'], rows: rows995 },
      { timeColumn: 'timestamp', valueColumn: 'kwh', unit: 'kWh', voltage: 240 }
    );
    assert.ok(res995.completeness && res995.completeness.completenessPercent >= 99.4);
    assert.ok(!res995.warnings?.some((w) => w.includes('completeness') || w.includes('missing gap')));
  });

  it('distinguishes off-grid timestamp alignment errors from large missing gaps in NS Power SMOC data', () => {
    const base = buildSmocPreview(['Interval Period End Timestamp Local', 'Max A(a)', 'Max A(c)'], 60, 365, 12, 10);

    // Off-grid timestamp drift (+7 minutes on row 200) -> accurate off-grid error message
    const offGridRows = base.rows.map((row, index) =>
      index === 200
        ? { ...row, 'Interval Period End Timestamp Local': '2024-01-09 08:07:00 a.m.' }
        : row
    );
    assert.throws(
      () => parseNsPowerSmocRows(base.columns, offGridRows),
      /Detected off-grid timestamps that do not align with the expected cadence in the NS Power SMOC data/
    );

    // Contiguous 20-day missing gap on aligned timestamps -> rejected with contiguous missing gap error
    const gappedRows = base.rows.filter((_, index) => index < 500 || index >= 500 + 20 * 24);
    assert.throws(
      () => parseNsPowerSmocRows(base.columns, gappedRows),
      /Interval data has a contiguous missing gap of 20\.0 days \(maximum allowed is 14 days\)/
    );
  });
});

describe('bidirectional / solar PV / battery detection (Issue #52)', () => {
  it('keeps bidirectionalFlags all false for standard consumption-only CSVs (including >15% zero-only vacancies)', () => {
    const start = Date.UTC(2025, 0, 1, 0, 0, 0);
    // 20% zero hours (e.g. seasonal cottage) with no negative values and non-net header -> no DER false positive
    const rows = Array.from({ length: HOURS_PER_YEAR }, (_, i) => ({
      Timestamp: new Date(start + i * 3_600_000).toISOString(),
      'Network Usage (kWh)': i === 100 ? '9.6' : i % 5 === 0 ? '0' : '1.2'
    }));
    const result = mapRecords(
      { columns: ['Timestamp', 'Network Usage (kWh)'], rows },
      { timeColumn: 'Timestamp', valueColumn: 'Network Usage (kWh)', unit: 'kWh', voltage: 240 }
    );
    assert.ok(Math.abs(result.maxAmps - 40) < 1e-6);
    assert.strictEqual(hasBidirectionalIndicator(result.bidirectionalFlags), false);
    assert.deepStrictEqual(result.bidirectionalFlags, {
      hasReverseExportStream: false,
      hasNegativeNetValues: false,
      isNetLabelledColumn: false,
      highZeroImportRatio: false
    });
  });

  it('detects negative net values in CSV and records peak reverse export Amps without changing import peak', () => {
    const start = Date.UTC(2025, 0, 1, 0, 0, 0);
    const rows = Array.from({ length: HOURS_PER_YEAR }, (_, i) => ({
      timestamp: new Date(start + i * 3_600_000).toISOString(),
      kwh: i === 50 ? '9.6' : i === 200 ? '-4.8' : i % 4 === 0 ? '0' : i % 10 === 1 ? '-1.2' : '1.2'
    }));
    const result = mapRecords(
      { columns: ['timestamp', 'kwh'], rows },
      { timeColumn: 'timestamp', valueColumn: 'kwh', unit: 'kWh', voltage: 240 }
    );
    // Peak import remains 9.6 kWh/h = 40.0 A; peak reverse export is |-4.8| kWh/h = 20.0 A / 4.8 kW
    assert.ok(Math.abs(result.maxAmps - 40) < 1e-6);
    assert.strictEqual(hasBidirectionalIndicator(result.bidirectionalFlags), true);
    assert.strictEqual(hasActiveReverseFlow(result.bidirectionalFlags), true);
    assert.strictEqual(result.bidirectionalFlags?.hasReverseExportStream, false);
    assert.strictEqual(result.bidirectionalFlags?.hasNegativeNetValues, true);
    assert.strictEqual(result.bidirectionalFlags?.isNetLabelledColumn, false);
    assert.strictEqual(result.bidirectionalFlags?.highZeroImportRatio, true);
    assert.strictEqual(result.bidirectionalFlags?.peakReverseExportAmps, 20);
    assert.strictEqual(result.bidirectionalFlags?.peakReverseExportKw, 4.8);
    assert.ok((result.bidirectionalFlags?.negativeIntervalCount ?? 0) > 500);
  });

  it('detects English and French net-labelled column headers without requiring negative values', () => {
    const start = Date.UTC(2025, 0, 1, 0, 0, 0);
    for (const header of ['Net Consumption (kWh)', 'Consommation nette (kWh)']) {
      const rows = Array.from({ length: HOURS_PER_YEAR }, (_, i) => ({
        timestamp: new Date(start + i * 3_600_000).toISOString(),
        [header]: i === 10 ? '7.2' : '0.9'
      }));
      const result = mapRecords(
        { columns: ['timestamp', header], rows },
        { timeColumn: 'timestamp', valueColumn: header, unit: 'kWh', voltage: 240 }
      );
      assert.ok(Math.abs(result.maxAmps - 30) < 1e-6);
      assert.strictEqual(hasBidirectionalIndicator(result.bidirectionalFlags), true);
      assert.strictEqual(hasActiveReverseFlow(result.bidirectionalFlags), false);
      assert.strictEqual(result.bidirectionalFlags?.isNetLabelledColumn, true);
      assert.strictEqual(result.bidirectionalFlags?.netColumnName, header);
      assert.strictEqual(result.bidirectionalFlags?.hasNegativeNetValues, false);
      assert.strictEqual(result.bidirectionalFlags?.hasReverseExportStream, false);
      assert.strictEqual(result.bidirectionalFlags?.highZeroImportRatio, false);
    }
  });
});
