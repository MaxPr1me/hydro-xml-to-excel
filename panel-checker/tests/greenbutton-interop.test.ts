import assert from 'assert';
import { describe, it } from 'node:test';
import {
  buildStaleDataWarning,
  computeDemandStats,
  ESPI_MICRO_KWH_WARNING,
  mapRecords,
  parseGreenButtonXml,
  parseXml,
  resolveKnownXmlMapping,
  resolveWhToKwhScaleFactor
} from '../src/lib/parse.js';
import { installXmlDomParser } from './xmlDomHelper.js';

installXmlDomParser();

const HOURS_PER_YEAR = 365 * 24;
const QUARTERS_PER_YEAR = 365 * 96;

interface SyntheticReading {
  start?: number | string | null;
  duration?: number;
  value?: number | string | null;
  quality?: number;
}

interface SyntheticStreamSpec {
  usagePointId?: string;
  serviceKind?: number;
  meterReadingId: string;
  readingTypeId: string;
  flowDirection: number;
  accumulationBehaviour: number;
  intervalLength: number;
  powerOfTenMultiplier: number;
  uom?: number | null;
  commodity?: number | null;
  kind?: number | null;
  readings: SyntheticReading[];
  splitBlocks?: number;
}

interface SyntheticFeedOptions {
  tzOffset?: number;
  dstOffset?: number;
  espiPrefix?: string; // '' means inline default xmlns="http://naesb.org/espi"
  atomPrefix?: string;
  hostPrefix?: string;
  reverseEntryOrder?: boolean;
  includeLinks?: boolean;
  streams: SyntheticStreamSpec[];
}

function buildGreenButtonXml(opts: SyntheticFeedOptions): string {
  const ep = opts.espiPrefix ?? 'espi';
  const ap = opts.atomPrefix ?? '';
  const aTag = (name: string) => (ap ? `${ap}:${name}` : name);
  const eTag = (name: string) => (ep ? `${ep}:${name}` : name);
  const espiInlineAttr = ep === '' ? ' xmlns="http://naesb.org/espi"' : '';
  const host = opts.hostPrefix ?? 'https://utility.example.test/espi/1_1/resource';
  const includeLinks = opts.includeLinks ?? true;
  const tzOffset = opts.tzOffset ?? -18000;
  const dstOffset = opts.dstOffset ?? 3600;

  const entries: string[] = [];

  // LocalTimeParameters entry
  entries.push(`
    <${aTag('entry')}>
      <${aTag('id')}>urn:uuid:ltp-1</${aTag('id')}>
      ${includeLinks ? `<${aTag('link')} rel="self" href="${host}/LocalTimeParameters/1"/>` : ''}
      <${aTag('content')}>
        <${eTag('LocalTimeParameters')}${espiInlineAttr}>
          <${eTag('dstEndRule')}>B40E2000</${eTag('dstEndRule')}>
          <${eTag('dstOffset')}>${dstOffset}</${eTag('dstOffset')}>
          <${eTag('dstStartRule')}>360E2000</${eTag('dstStartRule')}>
          <${eTag('tzOffset')}>${tzOffset}</${eTag('tzOffset')}>
        </${eTag('LocalTimeParameters')}>
      </${aTag('content')}>
    </${aTag('entry')}>`);

  const seenUsagePoints = new Set<string>();
  const seenReadingTypes = new Set<string>();
  for (const s of opts.streams) {
    const upPath = s.usagePointId ? `/UsagePoint/${s.usagePointId}` : '/UsagePoint/UP1';
    if (s.serviceKind !== undefined && !seenUsagePoints.has(upPath)) {
      seenUsagePoints.add(upPath);
      entries.push(`
        <${aTag('entry')}>
          <${aTag('id')}>urn:uuid:up-${s.usagePointId ?? 'UP1'}</${aTag('id')}>
          ${includeLinks ? `<${aTag('link')} rel="self" href="${host}${upPath}"/>` : ''}
          <${aTag('content')}>
            <${eTag('UsagePoint')}${espiInlineAttr}>
              <${eTag('ServiceCategory')}><${eTag('kind')}>${s.serviceKind}</${eTag('kind')}></${eTag('ServiceCategory')}>
            </${eTag('UsagePoint')}>
          </${aTag('content')}>
        </${aTag('entry')}>`);
    }
    if (!seenReadingTypes.has(s.readingTypeId)) {
      seenReadingTypes.add(s.readingTypeId);
      const commodityXml =
        s.commodity === null ? '' : `<${eTag('commodity')}>${s.commodity ?? 1}</${eTag('commodity')}>`;
      const kindXml = s.kind === null ? '' : `<${eTag('kind')}>${s.kind ?? 12}</${eTag('kind')}>`;
      const uomXml = s.uom === null ? '' : `<${eTag('uom')}>${s.uom ?? 72}</${eTag('uom')}>`;
      entries.push(`
        <${aTag('entry')}>
          <${aTag('id')}>urn:uuid:rt-${s.readingTypeId}</${aTag('id')}>
          ${includeLinks ? `<${aTag('link')} rel="self" href="${host}/ReadingType/${s.readingTypeId}"/>` : ''}
          <${aTag('content')}>
            <${eTag('ReadingType')}${espiInlineAttr}>
              <${eTag('accumulationBehaviour')}>${s.accumulationBehaviour}</${eTag('accumulationBehaviour')}>
              ${commodityXml}
              <${eTag('flowDirection')}>${s.flowDirection}</${eTag('flowDirection')}>
              <${eTag('intervalLength')}>${s.intervalLength}</${eTag('intervalLength')}>
              ${kindXml}
              <${eTag('powerOfTenMultiplier')}>${s.powerOfTenMultiplier}</${eTag('powerOfTenMultiplier')}>
              ${uomXml}
            </${eTag('ReadingType')}>
          </${aTag('content')}>
        </${aTag('entry')}>`);
    }

    entries.push(`
      <${aTag('entry')}>
        <${aTag('id')}>urn:uuid:mr-${s.usagePointId ?? 'UP1'}-${s.meterReadingId}</${aTag('id')}>
        ${
          includeLinks
            ? `<${aTag('link')} rel="self" href="${host}${upPath}/MeterReading/${s.meterReadingId}"/>
               <${aTag('link')} rel="related" href="${host}/ReadingType/${s.readingTypeId}"/>`
            : ''
        }
        <${aTag('content')}><${eTag('MeterReading')}${espiInlineAttr}/></${aTag('content')}>
      </${aTag('entry')}>`);

    const blocks = s.splitBlocks ?? 1;
    const chunkSize = Math.max(1, Math.ceil(s.readings.length / blocks));
    for (let b = 0; b < blocks; b += 1) {
      const slice = s.readings.slice(b * chunkSize, (b + 1) * chunkSize);
      if (!slice.length) continue;
      const irXml = slice
        .map((r) => {
          const startTag =
            r.start === undefined
              ? ''
              : r.start === null
                ? `<${eTag('start')}></${eTag('start')}>`
                : `<${eTag('start')}>${r.start}</${eTag('start')}>`;
          const durTag = r.duration !== undefined ? `<${eTag('duration')}>${r.duration}</${eTag('duration')}>` : '';
          const valTag =
            r.value === undefined
              ? ''
              : r.value === null
                ? `<${eTag('value')}></${eTag('value')}>`
                : `<${eTag('value')}>${r.value}</${eTag('value')}>`;
          const qualTag =
            r.quality !== undefined
              ? `<${eTag('ReadingQuality')}><${eTag('quality')}>${r.quality}</${eTag('quality')}></${eTag('ReadingQuality')}>`
              : '';
          return `<${eTag('IntervalReading')}>${qualTag}<${eTag('timePeriod')}>${durTag}${startTag}</${eTag('timePeriod')}>${valTag}</${eTag('IntervalReading')}>`;
        })
        .join('');

      entries.push(`
        <${aTag('entry')}>
          <${aTag('id')}>urn:uuid:ib-${s.meterReadingId}-${b}</${aTag('id')}>
          ${
            includeLinks
              ? `<${aTag('link')} rel="up" href="${host}${upPath}/MeterReading/${s.meterReadingId}/IntervalBlock"/>
                 <${aTag('link')} rel="self" href="${host}${upPath}/MeterReading/${s.meterReadingId}/IntervalBlock/${b + 1}"/>`
              : ''
          }
          <${aTag('content')}>
            <${eTag('IntervalBlock')}${espiInlineAttr}>${irXml}</${eTag('IntervalBlock')}>
          </${aTag('content')}>
        </${aTag('entry')}>`);
    }
  }

  const ordered = opts.reverseEntryOrder ? [...entries].reverse() : entries;
  const atomNsAttr = ap ? `xmlns:${ap}="http://www.w3.org/2005/Atom"` : 'xmlns="http://www.w3.org/2005/Atom"';
  const espiRootAttr = ep ? ` xmlns:${ep}="http://naesb.org/espi"` : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<${aTag('feed')} ${atomNsAttr}${espiRootAttr}>
  <${aTag('title')}>Synthetic Green Button Test Feed</${aTag('title')}>
  ${ordered.join('\n')}
</${aTag('feed')}>`;
}

function makeSeries(
  startUtcSeconds: number,
  count: number,
  stepSeconds: number,
  valueFn: (index: number) => number
): SyntheticReading[] {
  return Array.from({ length: count }, (_, i) => ({
    start: startUtcSeconds + i * stepSeconds,
    duration: stepSeconds,
    value: valueFn(i)
  }));
}

function endToEndXml(xml: string) {
  const preview = parseGreenButtonXml(xml);
  const mapping = resolveKnownXmlMapping(preview);
  assert.ok(mapping, 'Expected auto-mapping for Green Button preview');
  return { preview, mapped: mapRecords(preview, mapping!) };
}

describe('Green Button end-to-end XML interoperability suite', () => {
  const start2024 = Date.UTC(2024, 0, 1, 5, 0, 0) / 1000;

  it('Scenario 1: parses standard consumption-only XML across espi:, custom ns0:, and inline default namespaces', () => {
    // Peak = 4,800,000 * 10^-3 Wh = 4,800 Wh = 4.8 kWh/h -> 4800 W / 240 V = 20.0 A
    const readings = makeSeries(start2024, HOURS_PER_YEAR, 3600, (i) => (i === 100 ? 4_800_000 : 1_200_000));
    const stream: SyntheticStreamSpec = {
      meterReadingId: 'MR1',
      readingTypeId: 'RT1',
      flowDirection: 1,
      accumulationBehaviour: 4,
      intervalLength: 3600,
      powerOfTenMultiplier: -3,
      readings
    };

    for (const prefix of ['espi', 'ns0', '']) {
      const xml = buildGreenButtonXml({ espiPrefix: prefix, streams: [stream] });
      const { mapped } = endToEndXml(xml);
      assert.strictEqual(mapped.cadenceMinutes, 60);
      assert.strictEqual(mapped.data.length, HOURS_PER_YEAR);
      assert.ok(Math.abs(mapped.maxAmps - 20) < 1e-6, `prefix=${prefix}: got ${mapped.maxAmps}`);
    }
  });

  it('Scenario 2 & 3: selects forward import stream over reverse solar export, net, and cumulative registers', () => {
    // Forward delivered: peak 2.4 kWh per 15 min -> 9.6 kW -> 40.0 A
    const forward = makeSeries(start2024, QUARTERS_PER_YEAR, 900, (i) => (i === 500 ? 2_400_000 : 300_000));
    // Solar export (flowDirection 19): higher export 3.6 kWh / 15 min (60 A) must not replace import
    const reverse = makeSeries(start2024, QUARTERS_PER_YEAR, 900, (i) => (i === 600 ? 3_600_000 : 0));
    // Net stream (flowDirection 4): signed negative during solar export
    const net = makeSeries(start2024, QUARTERS_PER_YEAR, 900, (i) => (i === 600 ? -3_600_000 : 300_000));
    // Cumulative daily register (accumulationBehaviour 1): huge odometer value
    const register = makeSeries(start2024, 365, 86400, (i) => 50_000_000_000 + i * 25_000_000);

    const xml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-REG',
          readingTypeId: 'RT-REG',
          flowDirection: 1,
          accumulationBehaviour: 1,
          intervalLength: 86400,
          powerOfTenMultiplier: -3,
          readings: register
        },
        {
          meterReadingId: 'MR-EXP',
          readingTypeId: 'RT-EXP',
          flowDirection: 19,
          accumulationBehaviour: 4,
          intervalLength: 900,
          powerOfTenMultiplier: -3,
          readings: reverse
        },
        {
          meterReadingId: 'MR-NET',
          readingTypeId: 'RT-NET',
          flowDirection: 4,
          accumulationBehaviour: 4,
          intervalLength: 900,
          powerOfTenMultiplier: -3,
          readings: net
        },
        {
          meterReadingId: 'MR-FWD',
          readingTypeId: 'RT-FWD',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 900,
          powerOfTenMultiplier: -3,
          readings: forward,
          splitBlocks: 12
        }
      ]
    });

    const { mapped } = endToEndXml(xml);
    assert.strictEqual(mapped.cadenceMinutes, 15);
    assert.strictEqual(mapped.data.length, QUARTERS_PER_YEAR);
    assert.ok(Math.abs(mapped.maxAmps - 40) < 1e-6);
  });

  it('Scenario 4: preserves explicit zero consumption intervals (e.g. battery discharge) distinct from missing values', () => {
    // Alternating explicit 0 kWh (battery covering home load) and 1.2 kWh (5 A @ 240V hourly), with 1 peak of 6.0 kWh (25 A)
    const readings = makeSeries(start2024, HOURS_PER_YEAR, 3600, (i) =>
      i === 400 ? 6_000 : i % 2 === 0 ? 0 : 1_200
    );
    const xml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-BAT',
          readingTypeId: 'RT-BAT',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings
        }
      ]
    });

    const { mapped } = endToEndXml(xml);
    assert.strictEqual(mapped.data.length, HOURS_PER_YEAR);
    assert.strictEqual(mapped.data.filter((d) => d.value === 0).length, HOURS_PER_YEAR / 2 - 1);
    assert.ok(Math.abs(mapped.maxAmps - 25) < 1e-6);
  });

  it('Scenario 5: keeps separate UsagePoint/MeterReading streams distinct rather than merging meters', () => {
    // Meter 1 (hourly, 25 A peak) and Meter 2 (15-min, 15 A peak) on separate UsagePoints
    const meter1 = makeSeries(start2024, HOURS_PER_YEAR, 3600, (i) => (i === 10 ? 6_000 : 1_000));
    const meter2 = makeSeries(start2024, QUARTERS_PER_YEAR, 900, (i) => (i === 10 ? 900 : 200));
    const xml = buildGreenButtonXml({
      streams: [
        {
          usagePointId: 'UP-A',
          meterReadingId: '1',
          readingTypeId: 'RT-60',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: meter1
        },
        {
          usagePointId: 'UP-B',
          meterReadingId: '1',
          readingTypeId: 'RT-15',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 900,
          powerOfTenMultiplier: 0,
          readings: meter2
        }
      ]
    });

    const { mapped } = endToEndXml(xml);
    // Selects finest stream (15-min, UP-B) cleanly without merging Meter 1's 25 A spike into Meter 2
    assert.strictEqual(mapped.cadenceMinutes, 15);
    assert.ok(Math.abs(mapped.maxAmps - 15) < 1e-6);
  });

  it('Scenario 6: supports 30-minute intervals and rejects >60-minute daily-only streams', () => {
    const halfHourly = makeSeries(start2024, 365 * 48, 1800, (i) => (i === 20 ? 3_600 : 500));
    const xml30 = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-30',
          readingTypeId: 'RT-30',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 1800,
          powerOfTenMultiplier: 0,
          readings: halfHourly
        }
      ]
    });
    const { mapped } = endToEndXml(xml30);
    // 3.6 kWh in 30 min = 7.2 kW -> 30 A @ 240V
    assert.strictEqual(mapped.cadenceMinutes, 30);
    assert.ok(Math.abs(mapped.maxAmps - 30) < 1e-6);

    const daily = makeSeries(start2024, 366, 86400, () => 25_000);
    const xmlDaily = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-DAY',
          readingTypeId: 'RT-DAY',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 86400,
          powerOfTenMultiplier: 0,
          readings: daily
        }
      ]
    });
    assert.throws(() => parseGreenButtonXml(xmlDaily), /Data timestep is larger than 1 hour/);
  });

  it('Scenario 7 & Invariant 1: equivalent physical Wh across powerOfTenMultiplier 0, -3, and 3 yields identical amps', () => {
    // Physical energy = 12,000 Wh (12 kWh) hourly peak -> 50.0 A @ 240 V
    // Base = 2,000 Wh (2 kWh)
    const configs = [
      { mult: 0, base: 2_000, peak: 12_000 },
      { mult: -3, base: 2_000_000, peak: 12_000_000 },
      { mult: 3, base: 2, peak: 12 }
    ];

    const outputs = configs.map(({ mult, base, peak }) => {
      const xml = buildGreenButtonXml({
        streams: [
          {
            meterReadingId: `MR-${mult}`,
            readingTypeId: `RT-${mult}`,
            flowDirection: 1,
            accumulationBehaviour: 4,
            intervalLength: 3600,
            powerOfTenMultiplier: mult,
            readings: makeSeries(start2024, HOURS_PER_YEAR, 3600, (i) => (i === 123 ? peak : base))
          }
        ]
      });
      return endToEndXml(xml).mapped;
    });

    outputs.forEach((res) => {
      assert.strictEqual(res.data.length, HOURS_PER_YEAR);
      assert.ok(Math.abs(res.maxAmps - 50) < 1e-6);
    });
    assert.ok(Math.abs(outputs[0].maxAmps - outputs[1].maxAmps) < 1e-9);
    assert.ok(Math.abs(outputs[0].maxAmps - outputs[2].maxAmps) < 1e-9);
  });

  it('Scenario 8 & Invariant 6: missing <value> or <start> is never coerced to 0 kWh or epoch 0 (Category A regression)', () => {
    const readings = makeSeries(start2024, HOURS_PER_YEAR, 3600, () => 2_400);
    // Inject one reading with missing <value>, one with empty <value></value>, and one with missing <start>
    readings[50] = { start: start2024 + 50 * 3600, duration: 3600 }; // missing <value>
    readings[51] = { start: start2024 + 51 * 3600, duration: 3600, value: null }; // empty <value>
    readings.push({ duration: 3600, value: 99_999 }); // missing <start>

    const xml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-MISS',
          readingTypeId: 'RT-MISS',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings
        }
      ]
    });

    const { mapped } = endToEndXml(xml);
    // 2 invalid-value rows and 1 missing-start row must be discarded, NEVER turned into 0 kWh or 1970-01-01
    assert.strictEqual(mapped.data.length, HOURS_PER_YEAR - 2);
    assert.strictEqual(mapped.data.filter((d) => d.value === 0).length, 0);
    assert.strictEqual(mapped.coverageStart.toISOString(), new Date(start2024 * 1000).toISOString());
  });

  it('Scenario 9: falls back safely on simple legacy XML without Atom links', () => {
    const readings = makeSeries(start2024, HOURS_PER_YEAR, 3600, (i) => (i === 5 ? 4_800 : 1_200));
    const xml = buildGreenButtonXml({
      includeLinks: false,
      streams: [
        {
          meterReadingId: 'MR-SIMPLE',
          readingTypeId: 'RT-SIMPLE',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings
        }
      ]
    });
    const { mapped } = endToEndXml(xml);
    assert.strictEqual(mapped.data.length, HOURS_PER_YEAR);
    assert.ok(Math.abs(mapped.maxAmps - 20) < 1e-6);
  });

  it('Scenario 11 & Invariant 2/3: Atom entry reordering and adding irrelevant streams do not alter output', () => {
    const forward = makeSeries(start2024, HOURS_PER_YEAR, 3600, (i) => (i === 77 ? 7_200_000 : 1_000_000));
    const baseStream: SyntheticStreamSpec = {
      meterReadingId: 'MR-CORE',
      readingTypeId: 'RT-CORE',
      flowDirection: 1,
      accumulationBehaviour: 4,
      intervalLength: 3600,
      powerOfTenMultiplier: -3,
      readings: forward,
      splitBlocks: 6
    };

    const xmlForward = buildGreenButtonXml({ streams: [baseStream] });
    const xmlReversed = buildGreenButtonXml({ reverseEntryOrder: true, streams: [baseStream] });
    const xmlWithNoise = buildGreenButtonXml({
      reverseEntryOrder: true,
      streams: [
        baseStream,
        {
          meterReadingId: 'MR-NOISE-EXP',
          readingTypeId: 'RT-NOISE-EXP',
          flowDirection: 19,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: makeSeries(start2024, HOURS_PER_YEAR, 3600, () => 99_999)
        },
        {
          meterReadingId: 'MR-NOISE-CUM',
          readingTypeId: 'RT-NOISE-CUM',
          flowDirection: 1,
          accumulationBehaviour: 1,
          intervalLength: 86400,
          powerOfTenMultiplier: 0,
          readings: makeSeries(start2024, 365, 86400, () => 99_999_999)
        }
      ]
    });

    const p1 = parseGreenButtonXml(xmlForward);
    const p2 = parseGreenButtonXml(xmlReversed);
    const p3 = parseGreenButtonXml(xmlWithNoise);
    assert.deepStrictEqual(p2.rows, p1.rows);
    assert.deepStrictEqual(p3.rows, p1.rows);
  });

  it('Scenario 12: rejects datasets covering less than one year', () => {
    const halfYear = makeSeries(start2024, Math.floor(HOURS_PER_YEAR / 2), 3600, () => 1_000);
    const xml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-SHORT',
          readingTypeId: 'RT-SHORT',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: halfYear
        }
      ]
    });
    assert.throws(() => parseGreenButtonXml(xml), /At least one year of data is required/);
  });

  it('Scenario 13 & Invariant 4/5: handles DST transitions, Newfoundland half-hour offset, and equivalent timezone timestamps', () => {
    // Newfoundland Standard Time (UTC-3:30 = -12600s); local hour boundaries occur at :30 UTC
    const nlStart = Date.UTC(2024, 0, 1, 3, 30, 0) / 1000;
    const readings = makeSeries(nlStart, HOURS_PER_YEAR, 3600, (i) => (i === 1600 ? 9_600 : 1_200));
    const xml = buildGreenButtonXml({
      tzOffset: -12600,
      streams: [
        {
          meterReadingId: 'MR-NL',
          readingTypeId: 'RT-NL',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings
        }
      ]
    });
    const { mapped } = endToEndXml(xml);
    assert.strictEqual(mapped.data.length, HOURS_PER_YEAR);
    assert.strictEqual(mapped.coverageStart.toISOString(), '2024-01-01T03:30:00.000Z');
    assert.ok(Math.abs(mapped.maxAmps - 40) < 1e-6);

    // Equivalent timestamp representations (Z vs +00:00 vs -05:00 vs -03:30) refer to identical UTC instants
    const variants = [
      '2024-03-10T07:00:00.000Z',
      '2024-03-10T07:00:00+00:00',
      '2024-03-10T02:00:00-05:00',
      '2024-03-10T03:30:00-03:30'
    ];
    const epochs = variants.map((v) => new Date(v).getTime());
    assert.ok(epochs.every((e) => e === epochs[0]));
  });

  it('Scenario 14 & 15: rejects malformed XML and DOCTYPE/ENTITY expansion payloads safely', () => {
    assert.throws(() => parseXml('<feed><entry></feed>'), /invalid XML/i);
    assert.throws(() => parseXml('not xml at all'), /invalid XML/i);

    const xxePayload = `<?xml version="1.0"?>
<!DOCTYPE feed [
  <!ENTITY lol "lol">
  <!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">
]>
<feed xmlns="http://www.w3.org/2005/Atom"><title>&lol2;</title></feed>`;
    assert.throws(() => parseXml(xxePayload), /DOCTYPE or entity declarations/);
    assert.throws(() => parseGreenButtonXml(xxePayload), /DOCTYPE or entity declarations/);
  });

  it('Scenario 16: handles large (>70,000 rows) multi-year 15-min datasets without stack overflow in Math.max', () => {
    // 2 years of 15-min rows (70,080 readings) — exceeds Safari ~65k spread argument limit
    const rows = Array.from({ length: 70_080 }, (_, i) => ({
      timestamp: new Date(Date.UTC(2023, 0, 1, 0, i * 15)).toISOString(),
      kwh: i === 60_000 ? '3.0' : '0.5'
    }));

    const mapped = mapRecords(
      { columns: ['timestamp', 'kwh'], rows },
      { timeColumn: 'timestamp', valueColumn: 'kwh', unit: 'kWh', voltage: 240 }
    );
    const stats = computeDemandStats(mapped.data);
    assert.ok(stats);
    assert.strictEqual(mapped.cadenceMinutes, 15);
    // 3.0 kWh / 0.25 h * 1000 / 240 = 50 A
    assert.ok(Math.abs(mapped.maxAmps - 50) < 1e-6);
    assert.ok(Math.abs(stats!.maxAmps - 50) < 1e-6);
  });

  it('Scenario 17 (Issue #46): rejects natural gas and water feeds by commodity and UsagePoint/ServiceCategory', () => {
    const gasReadings = makeSeries(start2024, HOURS_PER_YEAR, 3600, () => 50);

    // Natural gas via commodity=7 and uom=169 (therms)
    const gasXml = buildGreenButtonXml({
      streams: [
        {
          usagePointId: 'UP-GAS',
          serviceKind: 1,
          meterReadingId: 'MR-GAS',
          readingTypeId: 'RT-GAS',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          commodity: 7,
          uom: 169,
          readings: gasReadings
        }
      ]
    });
    assert.throws(() => parseGreenButtonXml(gasXml), /does not contain electricity data/);

    // Water via commodity=9 and uom=42 (m^3)
    const waterXml = buildGreenButtonXml({
      streams: [
        {
          usagePointId: 'UP-WATER',
          serviceKind: 2,
          meterReadingId: 'MR-WATER',
          readingTypeId: 'RT-WATER',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          commodity: 9,
          uom: 42,
          readings: gasReadings
        }
      ]
    });
    assert.throws(() => parseGreenButtonXml(waterXml), /does not contain electricity data/);

    // Non-electric UsagePoint ServiceCategory/kind=1 even when commodity is omitted
    const serviceCatGasXml = buildGreenButtonXml({
      streams: [
        {
          usagePointId: 'UP-GAS-ONLY',
          serviceKind: 1,
          meterReadingId: 'MR-GAS-ONLY',
          readingTypeId: 'RT-GAS-ONLY',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          commodity: null,
          uom: 72,
          readings: gasReadings
        }
      ]
    });
    assert.throws(() => parseGreenButtonXml(serviceCatGasXml), /does not contain electricity data/);

    // Unlinked legacy gas XML is also rejected
    const unlinkedGasXml = buildGreenButtonXml({
      includeLinks: false,
      streams: [
        {
          serviceKind: 1,
          meterReadingId: 'MR-LEG-GAS',
          readingTypeId: 'RT-LEG-GAS',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          commodity: 7,
          uom: 169,
          readings: gasReadings
        }
      ]
    });
    assert.throws(() => parseGreenButtonXml(unlinkedGasXml), /does not contain electricity data/);
  });

  it('Scenario 18 (Issue #46): selects only the electricity Wh stream in multi-commodity (gas + electric) feeds', () => {
    // 15-min natural gas stream (finer cadence, huge raw values) + 60-min electric Wh stream (peak 7.2 kWh -> 30.0 A)
    const gas15 = makeSeries(start2024, QUARTERS_PER_YEAR, 900, () => 50_000);
    const elec60 = makeSeries(start2024, HOURS_PER_YEAR, 3600, (i) => (i === 250 ? 7_200 : 1_200));

    const xml = buildGreenButtonXml({
      streams: [
        {
          usagePointId: 'UP-GAS',
          serviceKind: 1,
          meterReadingId: 'MR-GAS',
          readingTypeId: 'RT-GAS',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 900,
          powerOfTenMultiplier: 0,
          commodity: 7,
          uom: 169,
          readings: gas15
        },
        {
          usagePointId: 'UP-ELEC',
          serviceKind: 0,
          meterReadingId: 'MR-ELEC',
          readingTypeId: 'RT-ELEC',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          commodity: 1,
          uom: 72,
          kind: 12,
          readings: elec60
        }
      ]
    });

    const { mapped } = endToEndXml(xml);
    assert.strictEqual(mapped.cadenceMinutes, 60);
    assert.strictEqual(mapped.data.length, HOURS_PER_YEAR);
    assert.ok(Math.abs(mapped.maxAmps - 30) < 1e-6);
  });

  it('Scenario 19 (Issue #46): ignores finer-interval VArh/VAh/W streams in favour of 60-min Wh and rejects non-Wh feeds', () => {
    // 15-min VArh (uom=73) and 15-min VAh (uom=71) must NOT beat 60-min Wh (uom=72, peak 4.8 kWh -> 20.0 A)
    const varh15 = makeSeries(start2024, QUARTERS_PER_YEAR, 900, () => 9_000);
    const vah15 = makeSeries(start2024, QUARTERS_PER_YEAR, 900, () => 9_500);
    const wh60 = makeSeries(start2024, HOURS_PER_YEAR, 3600, (i) => (i === 42 ? 4_800 : 1_200));

    const mixedUnitsXml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-VARH',
          readingTypeId: 'RT-VARH',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 900,
          powerOfTenMultiplier: 0,
          commodity: 1,
          uom: 73,
          kind: 12,
          readings: varh15
        },
        {
          meterReadingId: 'MR-VAH',
          readingTypeId: 'RT-VAH',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 900,
          powerOfTenMultiplier: 0,
          commodity: 1,
          uom: 71,
          kind: 12,
          readings: vah15
        },
        {
          meterReadingId: 'MR-WH',
          readingTypeId: 'RT-WH',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          commodity: 1,
          uom: 72,
          kind: 12,
          readings: wh60
        }
      ]
    });
    const { mapped } = endToEndXml(mixedUnitsXml);
    assert.strictEqual(mapped.cadenceMinutes, 60);
    assert.ok(Math.abs(mapped.maxAmps - 20) < 1e-6);

    // Watts-only (uom=38), demand-only (kind=8), unknown uom=999, and forward Watts + reverse Wh export are rejected
    for (const bad of [
      { id: 'W', uom: 38, kind: 37 },
      { id: 'DEMAND', uom: 72, kind: 8 },
      { id: 'UNKNOWN', uom: 999, kind: 12 }
    ]) {
      const badXml = buildGreenButtonXml({
        streams: [
          {
            meterReadingId: `MR-${bad.id}`,
            readingTypeId: `RT-${bad.id}`,
            flowDirection: 1,
            accumulationBehaviour: 4,
            intervalLength: 900,
            powerOfTenMultiplier: 0,
            commodity: 1,
            uom: bad.uom,
            kind: bad.kind,
            readings: varh15
          }
        ]
      });
      assert.throws(() => parseGreenButtonXml(badXml), /Watt-hours \(Wh\)/, `Expected rejection for ${bad.id}`);
    }

    // Forward Watts (uom=38) alongside reverse solar Wh export (flowDirection=19, uom=72) must be rejected, not merged
    const forwardWattsReverseWh = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-FWD-W',
          readingTypeId: 'RT-FWD-W',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 900,
          powerOfTenMultiplier: 0,
          commodity: 1,
          uom: 38,
          kind: 37,
          readings: varh15
        },
        {
          meterReadingId: 'MR-REV-WH',
          readingTypeId: 'RT-REV-WH',
          flowDirection: 19,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          commodity: 1,
          uom: 72,
          kind: 12,
          readings: wh60
        }
      ]
    });
    assert.throws(() => parseGreenButtonXml(forwardWattsReverseWh), /Watt-hours \(Wh\)/);
  });

  it('Scenario 20 (Issue #47): rejects export-only, net-only, cumulative-only, and mixed non-delivered streams instead of merging allReadings', () => {
    const hourly = makeSeries(start2024, HOURS_PER_YEAR, 3600, () => 2_400_000);
    const cumulative = makeSeries(start2024, HOURS_PER_YEAR, 3600, (i) => 50_000_000 + i * 1_000);

    // Export-only (flowDirection=19)
    const exportOnlyXml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-EXP',
          readingTypeId: 'RT-EXP',
          flowDirection: 19,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: -3,
          readings: hourly
        }
      ]
    });
    assert.throws(() => parseGreenButtonXml(exportOnlyXml), /does not contain a delivered interval electricity consumption stream/);

    // Net-only (flowDirection=4)
    const netOnlyXml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-NET',
          readingTypeId: 'RT-NET',
          flowDirection: 4,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: -3,
          readings: hourly
        }
      ]
    });
    assert.throws(() => parseGreenButtonXml(netOnlyXml), /does not contain a delivered interval electricity consumption stream/);

    // Cumulative register only (accumulationBehaviour = 1, 2, 3)
    for (const accum of [1, 2, 3]) {
      const cumOnlyXml = buildGreenButtonXml({
        streams: [
          {
            meterReadingId: `MR-CUM-${accum}`,
            readingTypeId: `RT-CUM-${accum}`,
            flowDirection: 1,
            accumulationBehaviour: accum,
            intervalLength: 3600,
            powerOfTenMultiplier: 0,
            readings: cumulative
          }
        ]
      });
      assert.throws(
        () => parseGreenButtonXml(cumOnlyXml),
        /only contains cumulative register readings/,
        `Expected cumulative rejection for accumulationBehaviour=${accum}`
      );
    }

    // Mixed export + cumulative + net with conflicting multipliers and NO delivered deltaData stream
    const mixedNoDeliveredXml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-EXP',
          readingTypeId: 'RT-EXP',
          flowDirection: 19,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: -3,
          readings: hourly
        },
        {
          meterReadingId: 'MR-CUM',
          readingTypeId: 'RT-CUM',
          flowDirection: 1,
          accumulationBehaviour: 1,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: cumulative
        },
        {
          meterReadingId: 'MR-NET',
          readingTypeId: 'RT-NET',
          flowDirection: 4,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: -3,
          readings: hourly
        }
      ]
    });
    assert.throws(
      () => parseGreenButtonXml(mixedNoDeliveredXml),
      /does not contain a delivered interval electricity consumption stream/
    );
  });

  it('Scenario 21 (Issue #47): rejects ambiguous or invalid unlinked XML while preserving bare legacy XML compatibility', () => {
    const hourly = makeSeries(start2024, HOURS_PER_YEAR, 3600, (i) => (i === 10 ? 4_800 : 1_200));

    // Unlinked XML with 2 conflicting powerOfTenMultiplier / ReadingType declarations
    const conflictingMultipliersXml = buildGreenButtonXml({
      includeLinks: false,
      streams: [
        {
          meterReadingId: 'MR-A',
          readingTypeId: 'RT-A',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: hourly
        },
        {
          meterReadingId: 'MR-B',
          readingTypeId: 'RT-B',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: -3,
          readings: hourly
        }
      ]
    });
    assert.throws(
      () => parseGreenButtonXml(conflictingMultipliersXml),
      /multiple or conflicting ReadingType definitions/
    );

    // Unlinked single-ReadingType cumulative register is rejected
    const unlinkedCumulativeXml = buildGreenButtonXml({
      includeLinks: false,
      streams: [
        {
          meterReadingId: 'MR-UC',
          readingTypeId: 'RT-UC',
          flowDirection: 1,
          accumulationBehaviour: 1,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: hourly
        }
      ]
    });
    assert.throws(() => parseGreenButtonXml(unlinkedCumulativeXml), /only contains cumulative register readings/);

    // Unlinked single-ReadingType reverse export is rejected
    const unlinkedExportXml = buildGreenButtonXml({
      includeLinks: false,
      streams: [
        {
          meterReadingId: 'MR-UE',
          readingTypeId: 'RT-UE',
          flowDirection: 19,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: hourly
        }
      ]
    });
    assert.throws(
      () => parseGreenButtonXml(unlinkedExportXml),
      /does not contain a delivered interval electricity consumption stream/
    );

    // Bare legacy XML with NO ReadingType entries (only IntervalBlock/IntervalReading) still works
    const irXml = hourly
      .map(
        (r) =>
          `<espi:IntervalReading><espi:timePeriod><espi:duration>3600</espi:duration><espi:start>${r.start}</espi:start></espi:timePeriod><espi:value>${r.value}</espi:value></espi:IntervalReading>`
      )
      .join('');
    const bareLegacyXml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:espi="http://naesb.org/espi">
  <entry><content><espi:LocalTimeParameters><espi:tzOffset>-18000</espi:tzOffset></espi:LocalTimeParameters></content></entry>
  <entry><content><espi:IntervalBlock>${irXml}</espi:IntervalBlock></content></entry>
</feed>`;
    const { mapped } = endToEndXml(bareLegacyXml);
    assert.strictEqual(mapped.data.length, HOURS_PER_YEAR);
    assert.ok(Math.abs(mapped.maxAmps - 20) < 1e-6);
  });

  it('Scenario 22 (Issue #48): scales standards-compliant micro-Wh (mult=-6) accurately while supporting micro-kWh utility quirk with warning', () => {
    // 1. Standards-compliant hourly micro-Wh (mult=-6): 4,800,000,000 * 10^-6 Wh = 4,800 Wh = 4.8 kWh -> 20.0 A @ 240 V
    const compliantHourly = makeSeries(start2024, HOURS_PER_YEAR, 3600, (i) =>
      i === 100 ? 4_800_000_000 : 1_200_000_000
    );
    const compliantHourlyXml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-MICRO-WH',
          readingTypeId: 'RT-MICRO-WH',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: -6,
          readings: compliantHourly
        }
      ]
    });
    const compliantHourlyRes = endToEndXml(compliantHourlyXml);
    assert.strictEqual(compliantHourlyRes.preview.warning, undefined);
    assert.ok(Math.abs(compliantHourlyRes.mapped.maxAmps - 20) < 1e-6);

    // 2. Standards-compliant 15-min micro-Wh (mult=-6): 1,200,000,000 * 10^-9 kWh = 1.2 kWh / 0.25h = 4.8 kW -> 20.0 A
    const compliant15Min = makeSeries(start2024, QUARTERS_PER_YEAR, 900, (i) =>
      i === 400 ? 1_200_000_000 : 300_000_000
    );
    const compliant15MinXml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-MICRO-WH-15',
          readingTypeId: 'RT-MICRO-WH-15',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 900,
          powerOfTenMultiplier: -6,
          readings: compliant15Min
        }
      ]
    });
    const compliant15Res = endToEndXml(compliant15MinXml);
    assert.strictEqual(compliant15Res.preview.warning, undefined);
    assert.ok(Math.abs(compliant15Res.mapped.maxAmps - 20) < 1e-6);

    // 3. Non-standard Ontario utility micro-kWh quirk (Toronto Hydro pattern: mult=-6, 1.25-yr hourly values 170,000..5,470,000)
    const quirkReadings = makeSeries(start2024, Math.round(HOURS_PER_YEAR * 1.25), 3600, (i) =>
      i === 4000 ? 5_470_000 : 950_000
    );
    const quirkXml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-TH-QUIRK',
          readingTypeId: 'RT-TH-QUIRK',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: -6,
          readings: quirkReadings
        }
      ]
    });
    const quirkRes = endToEndXml(quirkXml);
    assert.strictEqual(quirkRes.preview.warning, ESPI_MICRO_KWH_WARNING);
    // 5,470,000 * 10^-6 = 5.47 kWh/h -> 5470 W / 240 V = 22.79166... A
    assert.ok(Math.abs(quirkRes.mapped.maxAmps - 5470 / 240) < 1e-4);

    // 4. All-zero mult=-6 dataset uses strict ESPI with no spurious warning
    const allZeroSamples = Array.from({ length: HOURS_PER_YEAR }, (_, i) => ({
      startSeconds: start2024 + i * 3600,
      rawValue: 0
    }));
    const zeroResolution = resolveWhToKwhScaleFactor(-6, allZeroSamples, 3600);
    assert.strictEqual(zeroResolution.compatibilityAdjusted, false);
    assert.strictEqual(zeroResolution.scaleFactor, 1e-9);
    assert.strictEqual(zeroResolution.warning, undefined);

    // 5. All other multipliers (-3, 0, 3) ALWAYS apply strict ESPI (10 ** multiplier) / 1000 even for small values
    const tinySamples = Array.from({ length: HOURS_PER_YEAR }, (_, i) => ({
      startSeconds: start2024 + i * 3600,
      rawValue: 1
    }));
    for (const mult of [-3, 0, 3]) {
      const res = resolveWhToKwhScaleFactor(mult, tinySamples, 3600);
      assert.strictEqual(res.compatibilityAdjusted, false, `mult=${mult}`);
      assert.strictEqual(res.scaleFactor, 10 ** (mult - 3), `mult=${mult}`);
      assert.strictEqual(res.warning, undefined, `mult=${mult}`);
    }
  });

  it('Scenario 23 (Issue #49): infers cadence robustly despite leading missing intervals', () => {
    // Drop sample index 1 (creating a 2-hour gap between sample 0 and sample 1 in hourly data)
    const hourlyWithLeadingGap = makeSeries(start2024, HOURS_PER_YEAR + 1, 3600, (i) => (i === 50 ? 4_800 : 1_200))
      .filter((_, idx) => idx !== 1);
    const hourlyXml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-GAP60',
          readingTypeId: 'RT-GAP60',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: hourlyWithLeadingGap
        }
      ]
    });
    const hourlyRes = endToEndXml(hourlyXml);
    assert.strictEqual(hourlyRes.mapped.cadenceMinutes, 60);
    assert.ok(Math.abs(hourlyRes.mapped.maxAmps - 20) < 1e-6);

    // Drop sample index 1 in 15-min data (30-min leading gap must NOT halve preview amps or infer 30-min cadence)
    const quarterWithLeadingGap = makeSeries(start2024, QUARTERS_PER_YEAR + 1, 900, (i) => (i === 100 ? 1_200 : 300))
      .filter((_, idx) => idx !== 1);
    const quarterXml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-GAP15',
          readingTypeId: 'RT-GAP15',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 900,
          powerOfTenMultiplier: 0,
          readings: quarterWithLeadingGap
        }
      ]
    });
    const quarterRes = endToEndXml(quarterXml);
    assert.strictEqual(quarterRes.mapped.cadenceMinutes, 15);
    assert.ok(Math.abs(quarterRes.mapped.maxAmps - 20) < 1e-6);
  });

  it('Scenario 24 (Issue #49): ranks full-year eligible streams ahead of short fine-cadence streams and warns on multi-meter ties', () => {
    // 30-day 15-min stream + 365-day 60-min stream -> must pick eligible 365-day 60-min stream (peak 25 A)
    const short15 = makeSeries(start2024, 30 * 96, 900, () => 2_000);
    const full60 = makeSeries(start2024, HOURS_PER_YEAR, 3600, (i) => (i === 10 ? 6_000 : 1_000));
    const xml = buildGreenButtonXml({
      streams: [
        {
          usagePointId: 'UP-SHORT',
          meterReadingId: 'MR-15',
          readingTypeId: 'RT-15',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 900,
          powerOfTenMultiplier: 0,
          readings: short15
        },
        {
          usagePointId: 'UP-FULL',
          meterReadingId: 'MR-60',
          readingTypeId: 'RT-60',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: full60
        }
      ]
    });
    const { preview, mapped } = endToEndXml(xml);
    assert.strictEqual(mapped.cadenceMinutes, 60);
    assert.ok(Math.abs(mapped.maxAmps - 25) < 1e-6);
    assert.strictEqual(preview.warnings, undefined);

    // Two eligible full-year 60-min meters (different completeness): picks more complete meter deterministically + warns
    const full60Sparse = full60.filter((_, idx) => idx === 0 || idx === full60.length - 1 || idx % 10 !== 5);
    const multiMeterForward = buildGreenButtonXml({
      streams: [
        {
          usagePointId: 'UP-SPARSE',
          meterReadingId: 'MR-A',
          readingTypeId: 'RT-60',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: full60Sparse
        },
        {
          usagePointId: 'UP-COMPLETE',
          meterReadingId: 'MR-B',
          readingTypeId: 'RT-60',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: full60
        }
      ]
    });
    const multiMeterReversed = buildGreenButtonXml({
      reverseEntryOrder: true,
      streams: [
        {
          usagePointId: 'UP-SPARSE',
          meterReadingId: 'MR-A',
          readingTypeId: 'RT-60',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: full60Sparse
        },
        {
          usagePointId: 'UP-COMPLETE',
          meterReadingId: 'MR-B',
          readingTypeId: 'RT-60',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: full60
        }
      ]
    });
    const m1 = endToEndXml(multiMeterForward);
    const m2 = endToEndXml(multiMeterReversed);
    assert.strictEqual(m1.mapped.data.length, HOURS_PER_YEAR);
    assert.deepStrictEqual(m2.preview.rows, m1.preview.rows);
    assert.ok(m1.preview.warnings?.some((w) => w.includes('Multiple eligible electricity streams (2)')));
  });

  it('Scenario 25 (Issue #49): does not silently empty hourly streams starting at :30 without LocalTimeParameters', () => {
    const startAt30 = Date.UTC(2024, 0, 1, 0, 30, 0) / 1000;
    const readings = makeSeries(startAt30, HOURS_PER_YEAR, 3600, (i) => (i === 5 ? 4_800 : 1_200));

    // Linked hourly deltaData stream with tzOffset=0 (omitted LocalTimeParameters)
    const irXml = readings
      .map(
        (r) =>
          `<espi:IntervalReading><espi:timePeriod><espi:duration>3600</espi:duration><espi:start>${r.start}</espi:start></espi:timePeriod><espi:value>${r.value}</espi:value></espi:IntervalReading>`
      )
      .join('');
    const linkedNoLtpXml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:espi="http://naesb.org/espi">
  <entry>
    <link rel="self" href="ReadingType/1"/>
    <content><espi:ReadingType><espi:accumulationBehaviour>4</espi:accumulationBehaviour><espi:commodity>1</espi:commodity><espi:flowDirection>1</espi:flowDirection><espi:intervalLength>3600</espi:intervalLength><espi:kind>12</espi:kind><espi:powerOfTenMultiplier>0</espi:powerOfTenMultiplier><espi:uom>72</espi:uom></espi:ReadingType></content>
  </entry>
  <entry>
    <link rel="self" href="MeterReading/1"/>
    <link rel="related" href="ReadingType/1"/>
    <content><espi:MeterReading/></content>
  </entry>
  <entry>
    <link rel="related" type="espi-entry/MeterReading" href="MeterReading/1"/>
    <content><espi:IntervalBlock>${irXml}</espi:IntervalBlock></content>
  </entry>
</feed>`;
    const linkedRes = endToEndXml(linkedNoLtpXml);
    assert.strictEqual(linkedRes.mapped.data.length, HOURS_PER_YEAR);
    assert.ok(Math.abs(linkedRes.mapped.maxAmps - 20) < 1e-6);

    // Unlinked bare legacy XML starting at :30 with no LocalTimeParameters also keeps all rows (>50% guard)
    const bareNoLtpXml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:espi="http://naesb.org/espi">
  <entry><content><espi:IntervalBlock>${irXml}</espi:IntervalBlock></content></entry>
</feed>`;
    const bareRes = endToEndXml(bareNoLtpXml);
    assert.strictEqual(bareRes.mapped.data.length, HOURS_PER_YEAR);
    assert.ok(Math.abs(bareRes.mapped.maxAmps - 20) < 1e-6);
  });

  it('Scenario 26 (Issue #49): prevents ReadingType ID collisions across subscriptions/UsagePoints via full-path matching', () => {
    const subAReadings = makeSeries(start2024, HOURS_PER_YEAR, 3600, (i) => (i === 10 ? 7_200_000 : 1_000_000)); // mult -3 -> 30 A
    const subBReadings = makeSeries(start2024, 30 * 24, 3600, () => 999); // mult 0, short
    const mkBlocks = (arr: SyntheticReading[]) =>
      arr
        .map(
          (r) =>
            `<espi:IntervalReading><espi:timePeriod><espi:duration>3600</espi:duration><espi:start>${r.start}</espi:start></espi:timePeriod><espi:value>${r.value}</espi:value></espi:IntervalReading>`
        )
        .join('');

    // Both subscriptions reuse ReadingType/1 with DIFFERENT multipliers (-3 vs 0)
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:espi="http://naesb.org/espi">
  <entry>
    <link rel="self" href="https://u.test/Subscription/A/ReadingType/1"/>
    <content><espi:ReadingType><espi:accumulationBehaviour>4</espi:accumulationBehaviour><espi:commodity>1</espi:commodity><espi:flowDirection>1</espi:flowDirection><espi:intervalLength>3600</espi:intervalLength><espi:kind>12</espi:kind><espi:powerOfTenMultiplier>-3</espi:powerOfTenMultiplier><espi:uom>72</espi:uom></espi:ReadingType></content>
  </entry>
  <entry>
    <link rel="self" href="https://u.test/Subscription/B/ReadingType/1"/>
    <content><espi:ReadingType><espi:accumulationBehaviour>4</espi:accumulationBehaviour><espi:commodity>1</espi:commodity><espi:flowDirection>1</espi:flowDirection><espi:intervalLength>3600</espi:intervalLength><espi:kind>12</espi:kind><espi:powerOfTenMultiplier>0</espi:powerOfTenMultiplier><espi:uom>72</espi:uom></espi:ReadingType></content>
  </entry>
  <entry>
    <link rel="self" href="https://u.test/Subscription/A/UsagePoint/1/MeterReading/1"/>
    <link rel="related" href="https://u.test/Subscription/A/ReadingType/1"/>
    <content><espi:MeterReading/></content>
  </entry>
  <entry>
    <link rel="self" href="https://u.test/Subscription/B/UsagePoint/1/MeterReading/1"/>
    <link rel="related" href="https://u.test/Subscription/B/ReadingType/1"/>
    <content><espi:MeterReading/></content>
  </entry>
  <entry>
    <link rel="up" href="https://u.test/Subscription/A/UsagePoint/1/MeterReading/1/IntervalBlock"/>
    <content><espi:IntervalBlock>${mkBlocks(subAReadings)}</espi:IntervalBlock></content>
  </entry>
  <entry>
    <link rel="up" href="https://u.test/Subscription/B/UsagePoint/1/MeterReading/1/IntervalBlock"/>
    <content><espi:IntervalBlock>${mkBlocks(subBReadings)}</espi:IntervalBlock></content>
  </entry>
</feed>`;
    const { mapped } = endToEndXml(xml);
    // Must resolve Subscription A's own ReadingType (-3 -> 30 A), NOT Subscription B's ReadingType/1 (mult 0 -> 30,000 A)
    assert.ok(Math.abs(mapped.maxAmps - 30) < 1e-6);
  });

  it('Scenario 27 (Issue #49): merges conflicting duplicate timestamps deterministically via Math.max and flags mixed durations', () => {
    const base = makeSeries(start2024, HOURS_PER_YEAR, 3600, () => 1_200);
    // Inject conflicting duplicate at index 200: 2,400 Wh vs 9,600 Wh (40 A peak)
    const highFirst = [
      ...base.slice(0, 200),
      { start: start2024 + 200 * 3600, duration: 3600, value: 9_600 },
      { start: start2024 + 200 * 3600, duration: 3600, value: 2_400 },
      ...base.slice(201)
    ];
    const lowFirst = [
      ...base.slice(0, 200),
      { start: start2024 + 200 * 3600, duration: 3600, value: 2_400 },
      { start: start2024 + 200 * 3600, duration: 3600, value: 9_600 },
      ...base.slice(201)
    ];
    const mk = (readings: SyntheticReading[]) =>
      buildGreenButtonXml({
        streams: [
          {
            meterReadingId: 'MR-DUP',
            readingTypeId: 'RT-DUP',
            flowDirection: 1,
            accumulationBehaviour: 4,
            intervalLength: 3600,
            powerOfTenMultiplier: 0,
            readings
          }
        ]
      });

    const r1 = endToEndXml(mk(highFirst));
    const r2 = endToEndXml(mk(lowFirst));
    assert.deepStrictEqual(r2.preview.rows, r1.preview.rows);
    assert.ok(Math.abs(r1.mapped.maxAmps - 40) < 1e-6);
    assert.ok(r1.preview.warnings?.some((w) => w.includes('Resolved 1 duplicate timestamp with conflicting values')));

    // Mixed non-zero durations within the selected stream trigger a warning
    const mixedDur = makeSeries(start2024, HOURS_PER_YEAR, 3600, () => 1_200);
    mixedDur[10] = { ...mixedDur[10], duration: 1800 };
    const rMixed = endToEndXml(mk(mixedDur));
    assert.ok(rMixed.preview.warnings?.some((w) => w.includes('Mixed interval durations')));
  });

  it('Scenario 28: reports missing days when coverage < 1 year and warns (non-blocking) when data is older than 1 year', () => {
    // 300-day XML -> rejects with missing days (~65 days missing; 300 days provided)
    const days300 = makeSeries(start2024, 300 * 24, 3600, () => 1_200);
    const shortXml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-300D',
          readingTypeId: 'RT-300D',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: days300
        }
      ]
    });
    assert.throws(
      () => parseGreenButtonXml(shortXml),
      /At least one year of data is required \(about 65 days missing; 300 days provided\)/
    );

    // 364-day CSV -> rejects via enforceYearWindow with singular "about 1 day missing; 364 days provided"
    const csvRows364 = Array.from({ length: 364 * 24 }, (_, i) => ({
      timestamp: new Date(Date.UTC(2025, 0, 1, i)).toISOString(),
      kwh: '1.5'
    }));
    assert.throws(
      () =>
        mapRecords(
          { columns: ['timestamp', 'kwh'], rows: csvRows364 },
          { timeColumn: 'timestamp', valueColumn: 'kwh', unit: 'kWh', voltage: 240 }
        ),
      /At least one year of data is required \(about 1 day missing; 364 days provided\)/
    );

    // Stale data (> 12 months old): succeeds and emits stale-data warning with last reading date
    const oldEnd = new Date('2024-06-15T12:00:00.000Z');
    const nowRef = new Date('2026-12-24T12:00:00.000Z');
    const staleMsg = buildStaleDataWarning(oldEnd, nowRef);
    assert.ok(staleMsg && staleMsg.includes('2024-06-15') && staleMsg.includes('more than 12 months ago'));

    // Recent data (within last 12 months): no stale warning
    const recentEnd = new Date('2026-06-15T12:00:00.000Z');
    assert.strictEqual(buildStaleDataWarning(recentEnd, nowRef), undefined);

    // Full end-to-end XML from 2021 still completes mapping (non-blocking) and surfaces stale warning in MappingResult.warnings
    const start2021 = Date.UTC(2021, 0, 1, 5, 0, 0) / 1000;
    const oldXml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-OLD',
          readingTypeId: 'RT-OLD',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: makeSeries(start2021, HOURS_PER_YEAR, 3600, (i) => (i === 50 ? 4_800 : 1_200))
        }
      ]
    });
    const oldRes = endToEndXml(oldXml);
    assert.strictEqual(oldRes.mapped.data.length, HOURS_PER_YEAR);
    assert.ok(Math.abs(oldRes.mapped.maxAmps - 20) < 1e-6);
    assert.ok(oldRes.mapped.warnings?.some((w) => w.includes('Historical data may be outdated: the latest reading is from 2022-01-01')));
  });

  it('Scenario 29 (Issue #51): rejects sparse, >14-day gapped, and mixed-cadence XMLs while ranking complete streams ahead of sparse ones', () => {
    // 1. Sparse 51-row XML spanning 365 days (0.58% complete) -> rejected immediately
    const sparse51 = makeSeries(start2024, 50, 3600, () => 1_200);
    sparse51.push({ start: start2024 + 365 * 24 * 3600, duration: 3600, value: 1_500 });
    const sparseXml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-SPARSE',
          readingTypeId: 'RT-SPARSE',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: sparse51
        }
      ]
    });
    assert.throws(() => parseGreenButtonXml(sparseXml), /Interval data is too incomplete for analysis/);

    // 2. 30-day contiguous winter outage XML -> rejected immediately
    const gapped30d = makeSeries(start2024, HOURS_PER_YEAR + 1, 3600, () => 1_200).filter(
      (_, idx) => idx < 240 || idx >= 960
    );
    const gappedXml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-GAP30',
          readingTypeId: 'RT-GAP30',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: gapped30d
        }
      ]
    });
    assert.throws(() => parseGreenButtonXml(gappedXml), /contiguous missing gap of 30\.0 days/);

    // 3. Mixed cadence XML (50 hourly rows + 35,000 15-min rows) -> rejected immediately
    const mixedReadings = [
      ...makeSeries(start2024, 50, 3600, () => 2_400),
      ...makeSeries(start2024 + 50 * 3600, 35_000, 900, () => 600)
    ];
    const mixedXml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-MIXED',
          readingTypeId: 'RT-MIXED',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 900,
          powerOfTenMultiplier: 0,
          readings: mixedReadings
        }
      ]
    });
    assert.throws(() => parseGreenButtonXml(mixedXml), /Mixed interval cadences detected across the series/);

    // 4. Multi-stream XML with sparse 15-min stream alongside complete 60-min stream -> picks complete 60-min stream
    const sparse15 = makeSeries(start2024, 50, 900, () => 300);
    sparse15.push({ start: start2024 + 365 * 24 * 3600, duration: 900, value: 400 });
    const complete60 = makeSeries(start2024, HOURS_PER_YEAR, 3600, (i) => (i === 50 ? 4_800 : 1_200));
    const multiStreamXml = buildGreenButtonXml({
      streams: [
        {
          usagePointId: 'UP-BROKEN',
          meterReadingId: 'MR-15-SPARSE',
          readingTypeId: 'RT-15-SPARSE',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 900,
          powerOfTenMultiplier: 0,
          readings: sparse15
        },
        {
          usagePointId: 'UP-GOOD',
          meterReadingId: 'MR-60-GOOD',
          readingTypeId: 'RT-60-GOOD',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: complete60
        }
      ]
    });
    const chosen = endToEndXml(multiStreamXml);
    assert.strictEqual(chosen.mapped.cadenceMinutes, 60);
    assert.ok(Math.abs(chosen.mapped.maxAmps - 20) < 1e-6);

    // 5. 95% complete XML passes with exactly ONE deduplicated completeness warning in MappingResult.warnings
    const rows95 = makeSeries(start2024, HOURS_PER_YEAR + 1, 3600, (i) => (i === 50 ? 4_800 : 1_200)).filter(
      (_, i) => i === 0 || i === HOURS_PER_YEAR || i % 20 !== 10
    );
    const xml95 = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-95',
          readingTypeId: 'RT-95',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          readings: rows95
        }
      ]
    });
    const res95 = endToEndXml(xml95);
    const completenessWarnings = (res95.mapped.warnings ?? []).filter((w) =>
      w.includes('Interval data completeness is')
    );
    assert.strictEqual(completenessWarnings.length, 1);
  });

  it('Scenario 30 (Issue #52): detects solar PV reverse exports, negative net flows, and high zero-import ratio without false positives or altering peak Amps', () => {
    // 1. Standard consumption-only XML (+ positive-only flow=4 + zero-only flow=19) -> all bidirectionalFlags false
    const cleanFwd = makeSeries(start2024, HOURS_PER_YEAR, 3600, (i) => (i === 100 ? 4_800_000 : 1_200_000));
    const cleanNet = makeSeries(start2024, HOURS_PER_YEAR, 3600, (i) => (i === 100 ? 4_800_000 : 1_200_000));
    const zeroExp = makeSeries(start2024, HOURS_PER_YEAR, 3600, () => 0);
    const cleanXml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-FWD',
          readingTypeId: 'RT-FWD',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: -3,
          readings: cleanFwd
        },
        {
          meterReadingId: 'MR-NET-POS',
          readingTypeId: 'RT-NET-POS',
          flowDirection: 4,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: -3,
          readings: cleanNet
        },
        {
          meterReadingId: 'MR-EXP-ZERO',
          readingTypeId: 'RT-EXP-ZERO',
          flowDirection: 19,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: -3,
          readings: zeroExp
        }
      ]
    });
    const cleanRes = endToEndXml(cleanXml);
    assert.ok(Math.abs(cleanRes.mapped.maxAmps - 20) < 1e-6);
    assert.deepStrictEqual(cleanRes.mapped.bidirectionalFlags, {
      hasReverseExportStream: false,
      hasNegativeNetValues: false,
      isNetLabelledColumn: false,
      highZeroImportRatio: false
    });

    // 2. Solar PV XML: flow=1 (peak 35.75 A, 20% zero-import hours) + flow=19 (peak 5.12 kW / 21.33 A) + negative flow=4
    const solarFwd = makeSeries(start2024, QUARTERS_PER_YEAR, 900, (i) =>
      i === 500 ? 2_145_000 : i % 5 === 0 ? 0 : 300_000
    );
    const solarExp = makeSeries(start2024, QUARTERS_PER_YEAR, 900, (i) =>
      i === 600 ? 1_280_000 : i % 5 === 0 ? 400_000 : 0
    );
    const solarNet = makeSeries(start2024, QUARTERS_PER_YEAR, 900, (i) =>
      i === 500 ? 2_145_000 : i === 600 ? -1_280_000 : i % 5 === 0 ? -400_000 : 300_000
    );
    const solarXml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-SOLAR-FWD',
          readingTypeId: 'RT-SOLAR-FWD',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 900,
          powerOfTenMultiplier: -3,
          readings: solarFwd
        },
        {
          meterReadingId: 'MR-SOLAR-EXP',
          readingTypeId: 'RT-SOLAR-EXP',
          flowDirection: 19,
          accumulationBehaviour: 4,
          intervalLength: 900,
          powerOfTenMultiplier: -3,
          readings: solarExp
        },
        {
          meterReadingId: 'MR-SOLAR-NET',
          readingTypeId: 'RT-SOLAR-NET',
          flowDirection: 4,
          accumulationBehaviour: 4,
          intervalLength: 900,
          powerOfTenMultiplier: -3,
          readings: solarNet
        }
      ]
    });
    const solarRes = endToEndXml(solarXml);
    // Import peak Amps MUST remain strictly unchanged (2.145 kWh / 0.25 h = 8.58 kW -> 35.75 A)
    assert.ok(Math.abs(solarRes.mapped.maxAmps - 35.75) < 1e-6);
    assert.strictEqual(solarRes.mapped.bidirectionalFlags?.hasReverseExportStream, true);
    assert.strictEqual(solarRes.mapped.bidirectionalFlags?.hasNegativeNetValues, true);
    assert.strictEqual(solarRes.mapped.bidirectionalFlags?.isNetLabelledColumn, false);
    assert.strictEqual(solarRes.mapped.bidirectionalFlags?.highZeroImportRatio, true);
    assert.strictEqual(solarRes.mapped.bidirectionalFlags?.peakReverseExportKw, 5.12);
    assert.strictEqual(solarRes.mapped.bidirectionalFlags?.peakReverseExportAmps, 21.33);
    assert.ok((solarRes.mapped.bidirectionalFlags?.reverseExportIntervalCount ?? 0) > 1000);
    assert.ok((solarRes.mapped.bidirectionalFlags?.negativeIntervalCount ?? 0) > 1000);

    // 3. Negative non-Wh reactive stream (uom=73 VArh) alongside clean Wh stream must NOT trigger DER false positive
    const negVarh = makeSeries(start2024, HOURS_PER_YEAR, 3600, () => -500);
    const varhXml = buildGreenButtonXml({
      streams: [
        {
          meterReadingId: 'MR-WH',
          readingTypeId: 'RT-WH',
          flowDirection: 1,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: -3,
          uom: 72,
          readings: cleanFwd
        },
        {
          meterReadingId: 'MR-VARH',
          readingTypeId: 'RT-VARH',
          flowDirection: 4,
          accumulationBehaviour: 4,
          intervalLength: 3600,
          powerOfTenMultiplier: 0,
          uom: 73,
          readings: negVarh
        }
      ]
    });
    const varhRes = endToEndXml(varhXml);
    assert.deepStrictEqual(varhRes.mapped.bidirectionalFlags, {
      hasReverseExportStream: false,
      hasNegativeNetValues: false,
      isNetLabelledColumn: false,
      highZeroImportRatio: false
    });
  });
});
