import { z } from 'zod';
import Papa from 'papaparse';
import { ColumnMapping, CsvPreview, IntervalDatum, IntervalUnit } from '../types';
import { toIntervalDatum } from './units';
import { loadXlsx, type ExcelDate, type SheetDataModule } from './xlsxLoader';

const ACCEPTED_CADENCE = [15, 30, 60];
const MAX_CADENCE_SAMPLE = 50;
const CADENCE_TOLERANCE_MINUTES = 1;
const MS_PER_MINUTE = 60_000;
const MS_PER_YEAR = 365 * 24 * 60 * MS_PER_MINUTE;
const ESPI_NS = 'http://naesb.org/espi';
const ATOM_NS = 'http://www.w3.org/2005/Atom';
const ESPI_FLOW_FORWARD = 1;
const ESPI_ACCUMULATION_DELTA_DATA = 4;
// NAESB ESPI AccumulationKind: 1 = bulkQuantity, 2 = continuousCumulative, 3 = cumulative.
const ESPI_ACCUMULATION_CUMULATIVE = new Set([1, 2, 3]);
const ESPI_SERVICE_ELECTRICITY = 0;
// NAESB ESPI CommodityKind: 0 = none/unspecified, 1 = electricitySecondaryMetered,
// 2 = electricityPrimaryMetered, 26 = electricityTransmissionMetered.
const ESPI_COMMODITY_ELECTRICITY = new Set([0, 1, 2, 26]);
// NAESB ESPI UnitSymbolKind: 72 = Watt-hours (Wh) real electrical energy.
const ESPI_UOM_WH = 72;
// NAESB ESPI MeasurementKind: 0 = none/unspecified, 12 = energy.
const ESPI_KIND_ENERGY = new Set([0, 12]);
const MAX_EXCEL_ROWS = 100_000;

const VALUE_HEADER_PATTERNS = [
  /kwh/i,
  /\bkw\b/i,
  /\bwh\b/i,
  /kilowatt/i,
  /[ée]nergi/i,
  /usage/i,
  /consumption/i,
  /consommation/i,
  /demand/i,
  /puissance/i,
  /\bamp/i,
  /\bload\b/i
];

const ID_HEADER_PATTERNS = [
  /account/i,
  /compte/i,
  /\bmeter\b/i,
  /compteur/i,
  /number/i,
  /num[ée]ro/i,
  /\bid\b/i,
  /\bno\b/i,
  /rank/i,
  /\brang\b/i,
  /serial/i,
  /premise/i,
  /customer/i,
  /client/i
];

const TIMESTAMP_HEADER_PATTERNS = [
  /timestamp/i,
  /^time$/i,
  /^date$/i,
  /\btime\b/i,
  /date\s*time/i,
  /interval.*(start|end)/i,
  /(period|interval).*end/i,
  /datetime/i
];

const rowSchema = z.record(z.string(), z.string().optional());

export type FileFormat = 'csv' | 'excel' | 'xml';

export interface ExcelParseResult {
  preview: CsvPreview;
  warning?: string;
}

export function detectFileFormat(name: string, mime: string): FileFormat | null {
  const loweredName = name.toLowerCase();
  const loweredType = mime.toLowerCase();
  if (loweredName.endsWith('.csv') || loweredType.includes('csv')) {
    return 'csv';
  }
  if (
    loweredName.endsWith('.xlsx') ||
    loweredName.endsWith('.xls') ||
    loweredType.includes('spreadsheetml') ||
    loweredType.includes('excel')
  ) {
    return 'excel';
  }
  if (loweredName.endsWith('.xml') || loweredType.includes('xml')) {
    return 'xml';
  }
  return null;
}

export function parseCsv(text: string): CsvPreview {
  const parsed = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: true
  });

  const rows: Record<string, string | undefined>[] = [];
  parsed.data.forEach((row) => {
    // Papa collects values beyond the header row (e.g. trailing commas) under __parsed_extra; they have no column to map to.
    const fields: Record<string, unknown> = { ...row };
    delete fields.__parsed_extra;
    const safeRow = rowSchema.parse(fields);
    rows.push(safeRow);
  });

  const columns = parsed.meta.fields ?? [];
  if (!columns.length) {
    throw new Error('No headers detected. Add column names to the first row.');
  }
  return { columns, rows };
}

export async function parseExcel(buffer: ArrayBuffer): Promise<ExcelParseResult> {
  const xlsx = await loadXlsx();
  const workbook = xlsx.read(buffer, { type: 'array', cellDates: true });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('Workbook did not contain any worksheets.');
  }
  const sheet = workbook.Sheets[firstSheetName];
  if (!sheet) {
    throw new Error('Worksheet data could not be read.');
  }

  const rows = xlsx.utils.sheet_to_json<(string | number | Date | null | undefined)[]>(sheet, {
    header: 1,
    raw: true,
    defval: null,
    blankrows: false
  });

  if (!rows.length) {
    throw new Error('Worksheet is empty.');
  }

  const headerRow: Array<string | number | Date | null | undefined> = Array.isArray(rows[0]) ? rows[0] : [];
  const columns = ensureUniqueHeaders(
    headerRow.map((cell: string | number | Date | null | undefined, index: number) => {
      if (cell === null || cell === undefined) {
        return `Column ${index + 1}`;
      }
      if (cell instanceof Date) {
        return cell.toISOString();
      }
      const normalized = cell.toString().trim();
      return normalized || `Column ${index + 1}`;
    })
  );
  if (!columns.length) {
    throw new Error('The first row must include headers.');
  }

  const dataRows = rows.slice(1);
  const limitedRows = dataRows.slice(0, MAX_EXCEL_ROWS);
  const warning =
    dataRows.length > MAX_EXCEL_ROWS
      ? `Only the first ${MAX_EXCEL_ROWS.toLocaleString()} rows were processed to keep the browser responsive on GitHub Pages.`
      : undefined;

  const timestampColumn = findTimestampColumnIndex(columns, limitedRows, xlsx);
  if (timestampColumn === null) {
    throw new Error(
      'Could not find a timestamp column. Label the time field clearly (e.g., "Timestamp"), or ensure one column contains parseable dates.'
    );
  }

  const parsedRows: Record<string, string | undefined>[] = [];
  limitedRows.forEach((row: Array<string | number | Date | null | undefined>) => {
    if (!Array.isArray(row) || !row.length) {
      return;
    }
    const parsedTimestamp = parseTimestampValue(row[timestampColumn], xlsx);
    if (!parsedTimestamp) {
      return;
    }
    const hasNumericValue = columns.some((_, index) => index !== timestampColumn && isNumericLike(row[index]));
    if (!hasNumericValue) {
      return;
    }

    const record: Record<string, string | undefined> = {};
    columns.forEach((column, index) => {
      if (index === timestampColumn) {
        record[column] = formatDateToIso(parsedTimestamp);
        return;
      }
      const normalized = normalizeValueCell(row[index]);
      if (normalized !== undefined) {
        record[column] = normalized;
      }
    });
    parsedRows.push(record);
  });

  if (!parsedRows.length) {
    throw new Error('No usable rows were found in the first worksheet.');
  }

  return { preview: { columns, rows: parsedRows }, warning };
}

function findTimestampColumnIndex(
  columns: string[],
  rows: Array<(string | number | Date | null | undefined)[]>,
  xlsx?: SheetDataModule
): number | null {
  const headerMatch = columns.findIndex((column) => looksLikeTimestampHeader(column));
  if (headerMatch >= 0) {
    return headerMatch;
  }

  const sample = rows.slice(0, MAX_CADENCE_SAMPLE);
  const parseCounts = columns.map(() => 0);
  sample.forEach((row) => {
    if (!Array.isArray(row)) {
      return;
    }
    columns.forEach((_, index) => {
      const parsed = parseTimestampValue(row[index], xlsx);
      if (parsed) {
        parseCounts[index] += 1;
      }
    });
  });

  const maxCount = Math.max(...parseCounts);
  if (maxCount === 0) {
    return null;
  }

  const threshold = Math.max(3, Math.ceil(sample.length * 0.5));
  const strongCandidate = parseCounts.findIndex((count) => count >= threshold);
  if (strongCandidate >= 0) {
    return strongCandidate;
  }

  const fallbackIndex = parseCounts.findIndex((count) => count === maxCount);
  return fallbackIndex >= 0 ? fallbackIndex : null;
}

function looksLikeTimestampHeader(header: string): boolean {
  const normalized = header?.trim();
  if (!normalized) {
    return false;
  }
  return TIMESTAMP_HEADER_PATTERNS.some((pattern) => pattern.test(normalized));
}

function parseTimestampValue(value: unknown, xlsx?: SheetDataModule): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value) && xlsx) {
    return excelSerialDateToDate(value, xlsx.SSF.parse_date_code);
  }
  if (typeof value === 'string') {
    return parseTimestampString(value);
  }
  return null;
}

function excelSerialDateToDate(value: number, parseDate: (num: number) => ExcelDate | null): Date | null {
  const parsed = parseDate(value);
  if (!parsed) {
    return null;
  }
  const milliseconds = Math.round(((parsed.S ?? 0) % 1) * 1000);
  const date = new Date(
    Date.UTC(
      parsed.y ?? 0,
      Math.max(0, (parsed.m ?? 1) - 1),
      parsed.d ?? 1,
      parsed.H ?? 0,
      parsed.M ?? 0,
      Math.floor(parsed.S ?? 0),
      milliseconds
    )
  );
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date;
}

function parseTimestampString(raw: string): Date | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const amPmNormalized = trimmed.replace(/\b(a\.m\.?|p\.m\.?|am|pm)\b/gi, (match) =>
    match.toLowerCase().startsWith('a') ? 'AM' : 'PM'
  );
  const collapsed = amPmNormalized.replace(/\s+/g, ' ');
  const parsed = new Date(collapsed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed;
  }
  return null;
}

function formatDateToIso(date: Date): string | undefined {
  if (!date || Number.isNaN(date.getTime())) {
    return undefined;
  }
  return date.toISOString();
}

function isNumericLike(value: unknown): boolean {
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return false;
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed);
  }
  return false;
}

function normalizeValueCell(value: unknown): string | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value.toString() : undefined;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length ? trimmed : undefined;
  }
  return undefined;
}

export function ensureUniqueHeaders(raw: string[]): string[] {
  const counts = new Map<string, number>();
  return raw.map((value, index) => {
    const base = value?.trim() || `Column ${index + 1}`;
    const count = counts.get(base) ?? 0;
    counts.set(base, count + 1);
    return count === 0 ? base : `${base} (${count + 1})`;
  });
}

export function guessTimestampColumn(preview: CsvPreview): string | null {
  const headerMatch = preview.columns.find((column) => looksLikeTimestampHeader(column));
  if (headerMatch) {
    return headerMatch;
  }

  const sample = preview.rows.slice(0, MAX_CADENCE_SAMPLE);
  const counts: number[] = preview.columns.map(() => 0);
  sample.forEach((row: Record<string, string | undefined>) => {
    preview.columns.forEach((column: string, index: number) => {
      const value = row[column];
      if (value && parseTimestampString(value)) {
        counts[index] += 1;
      }
    });
  });

  const maxCount = Math.max(...counts);
  if (maxCount === 0) {
    return null;
  }
  const threshold = Math.max(3, Math.ceil(sample.length * 0.5));
  const strongIndex = counts.findIndex((count) => count >= threshold);
  const index = strongIndex >= 0 ? strongIndex : counts.findIndex((count) => count === maxCount);
  return index >= 0 ? preview.columns[index] : null;
}

export function guessValueColumn(preview: CsvPreview, timestampColumn?: string): string | null {
  const sample = preview.rows.slice(0, MAX_CADENCE_SAMPLE);
  const counts: number[] = preview.columns.map((column: string) => {
    if (column === timestampColumn) {
      return 0;
    }
    let numericCount = 0;
    sample.forEach((row: Record<string, string | undefined>) => {
      if (isNumericLike(row[column])) {
        numericCount += 1;
      }
    });
    return numericCount;
  });

  // Prefer energy/demand headers, then skip identifier columns (account or meter numbers are numeric too).
  const pickBest = (eligible: (column: string) => boolean): string | null => {
    let bestIndex = -1;
    preview.columns.forEach((column, index) => {
      if (counts[index] > 0 && eligible(column) && (bestIndex < 0 || counts[index] > counts[bestIndex])) {
        bestIndex = index;
      }
    });
    return bestIndex >= 0 ? preview.columns[bestIndex] : null;
  };
  const preferred =
    pickBest((column) => VALUE_HEADER_PATTERNS.some((pattern) => pattern.test(column))) ??
    pickBest((column) => !ID_HEADER_PATTERNS.some((pattern) => pattern.test(column)));
  if (preferred) {
    return preferred;
  }

  const maxCount = Math.max(...counts);
  if (maxCount === 0) {
    const fallback = preview.columns.find((column) => column !== timestampColumn);
    return fallback ?? null;
  }
  const index = counts.findIndex((count: number) => count === maxCount);
  return index >= 0 ? preview.columns[index] : null;
}

export interface GreenButtonReading {
  /** Interval start in epoch seconds (UTC), as stored in the file. */
  start: number;
  value: number;
}

export interface GreenButtonReadingType {
  flowDirection: number | null;
  accumulationBehaviour: number | null;
  intervalLength: number | null;
  powerOfTenMultiplier: number | null;
  uom?: number | null;
  commodity?: number | null;
  kind?: number | null;
}

export interface GreenButtonStream {
  readingType: GreenButtonReadingType;
  readings: GreenButtonReading[];
  /** Parent UsagePoint ServiceCategory/kind when present (0 = electricity). */
  serviceKind?: number | null;
}

export interface GreenButtonFeed {
  tzOffsetSeconds: number;
  /** MeterReading streams resolved through their Atom links to a ReadingType. */
  streams: GreenButtonStream[];
  /** Every IntervalReading in document order; used only for legacy unlinked single-stream exports. */
  allReadings: GreenButtonReading[];
  /** First powerOfTenMultiplier in the document; paired with allReadings. */
  firstMultiplier: number;
  /** Document-level UsagePoint ServiceCategory/kind values (guards legacy unlinked XMLs). */
  serviceKinds?: number[];
  /** Document-level ReadingType descriptors (guards legacy unlinked XMLs). */
  readingTypes?: GreenButtonReadingType[];
  /** Total <ReadingType> definitions present in the document. */
  readingTypeCount?: number;
  /** Distinct powerOfTenMultiplier values present across the document. */
  distinctMultipliers?: number[];
}

function espiNumber(parent: Element | Document, tag: string): number | null {
  const text = parent.getElementsByTagNameNS(ESPI_NS, tag)[0]?.textContent?.trim();
  if (!text) {
    return null;
  }
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

function readIntervalReadings(parent: Element | Document): GreenButtonReading[] {
  return Array.from(parent.getElementsByTagNameNS(ESPI_NS, 'IntervalReading')).map((node) => {
    const startText = node.getElementsByTagNameNS(ESPI_NS, 'start')[0]?.textContent?.trim();
    const valueText = node.getElementsByTagNameNS(ESPI_NS, 'value')[0]?.textContent?.trim();
    return {
      start: startText ? Number(startText) : Number.NaN,
      value: valueText ? Number(valueText) : Number.NaN
    };
  });
}

function usagePointKey(href: string): string | null {
  return href.match(/\/UsagePoint\/[^/?#]+/)?.[0] ?? null;
}

function readingTypeKey(href: string): string | null {
  return href.match(/\/ReadingType\/[^/?#]+/)?.[0] ?? null;
}

// IntervalBlock hrefs (".../MeterReading/{id}/IntervalBlock[/{id}]") reduce to the same key as their MeterReading.
function meterReadingKey(href: string): string | null {
  return href.match(/(?:\/UsagePoint\/[^/?#]+)?\/MeterReading\/[^/?#]+/)?.[0] ?? null;
}

function isElectricCommodity(commodity: number | null | undefined): boolean {
  return commodity == null || ESPI_COMMODITY_ELECTRICITY.has(commodity);
}

function isElectricStream(stream: GreenButtonStream): boolean {
  if (stream.serviceKind != null && stream.serviceKind !== ESPI_SERVICE_ELECTRICITY) {
    return false;
  }
  return isElectricCommodity(stream.readingType.commodity);
}

function isWattHourEnergyReadingType(readingType: GreenButtonReadingType): boolean {
  if (readingType.kind != null && !ESPI_KIND_ENERGY.has(readingType.kind)) {
    return false;
  }
  if (readingType.uom != null) {
    return readingType.uom === ESPI_UOM_WH;
  }
  // Legacy or simplified feeds without <uom> are permitted only when <kind> is absent, unspecified (0), or energy (12).
  return true;
}

function isCumulativeAccumulation(accumulationBehaviour: number | null | undefined): boolean {
  return accumulationBehaviour != null && ESPI_ACCUMULATION_CUMULATIVE.has(accumulationBehaviour);
}

function readGreenButtonFeed(doc: Document): GreenButtonFeed {
  const usagePointServiceKinds = new Map<string, number>();
  const serviceKinds: number[] = [];
  const allReadingTypes: GreenButtonReadingType[] = [];
  const readingTypes = new Map<string, GreenButtonReadingType>();
  const meterReadingTypes = new Map<string, string>();
  const meterUsagePoints = new Map<string, string>();
  const meterReadings = new Map<string, GreenButtonReading[]>();

  Array.from(doc.getElementsByTagNameNS(ATOM_NS, 'entry')).forEach((entry) => {
    const links = Array.from(entry.getElementsByTagNameNS(ATOM_NS, 'link')).map((link) => ({
      rel: link.getAttribute('rel') ?? '',
      href: link.getAttribute('href') ?? ''
    }));
    const selfHref = links.find((link) => link.rel === 'self')?.href ?? '';

    const usagePoint = entry.getElementsByTagNameNS(ESPI_NS, 'UsagePoint')[0];
    if (usagePoint) {
      const serviceCategory = usagePoint.getElementsByTagNameNS(ESPI_NS, 'ServiceCategory')[0];
      const serviceKind = serviceCategory ? espiNumber(serviceCategory, 'kind') : null;
      if (serviceKind !== null) {
        serviceKinds.push(serviceKind);
        const upKey = usagePointKey(selfHref);
        if (upKey) {
          usagePointServiceKinds.set(upKey, serviceKind);
        }
      }
      return;
    }

    const readingType = entry.getElementsByTagNameNS(ESPI_NS, 'ReadingType')[0];
    if (readingType) {
      const descriptor: GreenButtonReadingType = {
        flowDirection: espiNumber(readingType, 'flowDirection'),
        accumulationBehaviour: espiNumber(readingType, 'accumulationBehaviour'),
        intervalLength: espiNumber(readingType, 'intervalLength'),
        powerOfTenMultiplier: espiNumber(readingType, 'powerOfTenMultiplier'),
        uom: espiNumber(readingType, 'uom'),
        commodity: espiNumber(readingType, 'commodity'),
        kind: espiNumber(readingType, 'kind')
      };
      allReadingTypes.push(descriptor);
      const key = readingTypeKey(selfHref);
      if (key) {
        readingTypes.set(key, descriptor);
      }
      return;
    }

    if (entry.getElementsByTagNameNS(ESPI_NS, 'MeterReading')[0]) {
      const meterKey = meterReadingKey(selfHref);
      const upHref = links.find((link) => link.rel === 'up')?.href ?? '';
      const upKey =
        usagePointKey(selfHref) ??
        usagePointKey(upHref) ??
        links
          .filter((link) => link.rel === 'related')
          .map((link) => usagePointKey(link.href))
          .find((key): key is string => Boolean(key)) ??
        null;
      const typeKey = links
        .filter((link) => link.rel === 'related')
        .map((link) => readingTypeKey(link.href))
        .find((key): key is string => Boolean(key));
      if (meterKey && upKey) {
        meterUsagePoints.set(meterKey, upKey);
      }
      if (meterKey && typeKey) {
        meterReadingTypes.set(meterKey, typeKey);
      }
      return;
    }

    if (entry.getElementsByTagNameNS(ESPI_NS, 'IntervalBlock')[0]) {
      const upHref = links.find((link) => link.rel === 'up')?.href ?? '';
      const meterKey = meterReadingKey(upHref) ?? meterReadingKey(selfHref);
      if (!meterKey) {
        return;
      }
      const list = meterReadings.get(meterKey) ?? [];
      readIntervalReadings(entry).forEach((reading) => list.push(reading));
      meterReadings.set(meterKey, list);
    }
  });

  // Also inspect document-level UsagePoint / ReadingType elements for legacy XMLs without Atom <entry> wrappers.
  if (!serviceKinds.length) {
    Array.from(doc.getElementsByTagNameNS(ESPI_NS, 'UsagePoint')).forEach((usagePoint) => {
      const serviceCategory = usagePoint.getElementsByTagNameNS(ESPI_NS, 'ServiceCategory')[0];
      const serviceKind = serviceCategory ? espiNumber(serviceCategory, 'kind') : null;
      if (serviceKind !== null) {
        serviceKinds.push(serviceKind);
      }
    });
  }
  if (!allReadingTypes.length) {
    Array.from(doc.getElementsByTagNameNS(ESPI_NS, 'ReadingType')).forEach((readingType) => {
      allReadingTypes.push({
        flowDirection: espiNumber(readingType, 'flowDirection'),
        accumulationBehaviour: espiNumber(readingType, 'accumulationBehaviour'),
        intervalLength: espiNumber(readingType, 'intervalLength'),
        powerOfTenMultiplier: espiNumber(readingType, 'powerOfTenMultiplier'),
        uom: espiNumber(readingType, 'uom'),
        commodity: espiNumber(readingType, 'commodity'),
        kind: espiNumber(readingType, 'kind')
      });
    });
  }

  const distinctMultipliers = Array.from(
    new Set(
      Array.from(doc.getElementsByTagNameNS(ESPI_NS, 'powerOfTenMultiplier'))
        .map((node) => {
          const text = node.textContent?.trim();
          if (!text) return null;
          const value = Number(text);
          return Number.isFinite(value) ? value : null;
        })
        .filter((value): value is number => value !== null)
    )
  );

  const singleUsagePointKind =
    usagePointServiceKinds.size === 1 ? Array.from(usagePointServiceKinds.values())[0] : null;

  const streams: GreenButtonStream[] = [];
  meterReadingTypes.forEach((typeKey, meterKey) => {
    const readingType = readingTypes.get(typeKey);
    const readings = meterReadings.get(meterKey);
    if (readingType && readings?.length) {
      const upKey = meterUsagePoints.get(meterKey);
      const serviceKind = upKey ? (usagePointServiceKinds.get(upKey) ?? null) : singleUsagePointKind;
      streams.push({ readingType, readings, serviceKind });
    }
  });

  const tzOffsetSeconds = espiNumber(doc, 'tzOffset') ?? 0;
  return {
    tzOffsetSeconds,
    streams,
    allReadings: readIntervalReadings(doc),
    firstMultiplier: espiNumber(doc, 'powerOfTenMultiplier') ?? 0,
    serviceKinds,
    readingTypes: allReadingTypes,
    readingTypeCount: allReadingTypes.length,
    distinctMultipliers
  };
}

// Feeds can mix commodities (electricity, gas, water), units (Wh, W, VArh, VAh, therms), and flow directions
// (delivered, net, solar export, cumulative registers). Only delivered real electrical energy in Watt-hours
// (ServiceCategory/kind 0, electric commodity, uom 72, kind 12, flowDirection 1, accumulationBehaviour 4)
// is eligible for Wh -> kWh -> Amps conversion. The finest interval wins, then the stream with the most readings.
// Compatibility fallback to allReadings is restricted strictly to unlinked single-stream legacy exports.
function selectGreenButtonReadings(feed: GreenButtonFeed): { readings: GreenButtonReading[]; multiplier: number } {
  if (feed.streams.length > 0) {
    const electricStreams = feed.streams.filter(isElectricStream);
    if (!electricStreams.length) {
      throw new Error(
        'Uploaded Green Button XML does not contain electricity data. Only electrical consumption feeds are supported.'
      );
    }

    const whElectricStreams = electricStreams.filter((stream) => isWattHourEnergyReadingType(stream.readingType));
    if (!whElectricStreams.length) {
      throw new Error(
        'Uploaded Green Button XML does not contain electrical energy readings in Watt-hours (Wh). Unsupported units (such as W, VArh, or VAh) cannot be imported automatically.'
      );
    }

    const candidates = whElectricStreams
      .filter(
        (stream) =>
          stream.readingType.flowDirection === ESPI_FLOW_FORWARD &&
          stream.readingType.accumulationBehaviour === ESPI_ACCUMULATION_DELTA_DATA
      )
      .sort(
        (a, b) =>
          (a.readingType.intervalLength ?? Number.POSITIVE_INFINITY) -
            (b.readingType.intervalLength ?? Number.POSITIVE_INFINITY) || b.readings.length - a.readings.length
      );
    const chosen = candidates[0];
    if (chosen) {
      return { readings: chosen.readings, multiplier: chosen.readingType.powerOfTenMultiplier ?? 0 };
    }

    // Typed/linked streams exist without an eligible delivered Wh deltaData stream — never fall back to allReadings.
    const hasNonWhForwardElectric = electricStreams.some(
      (stream) =>
        stream.readingType.flowDirection === ESPI_FLOW_FORWARD &&
        stream.readingType.accumulationBehaviour === ESPI_ACCUMULATION_DELTA_DATA
    );
    if (hasNonWhForwardElectric) {
      throw new Error(
        'Uploaded Green Button XML does not contain electrical energy readings in Watt-hours (Wh). Unsupported units (such as W, VArh, or VAh) cannot be imported automatically.'
      );
    }

    if (whElectricStreams.every((stream) => isCumulativeAccumulation(stream.readingType.accumulationBehaviour))) {
      throw new Error(
        'Uploaded Green Button XML only contains cumulative register readings, which cannot be used as interval energy consumption.'
      );
    }

    throw new Error(
      'Uploaded Green Button XML does not contain a delivered interval electricity consumption stream (only export, net, or cumulative register streams were found).'
    );
  }

  // Legacy/unlinked XML without Atom links: guard against non-electric, non-Wh, ambiguous, cumulative, or export/net feeds.
  if (feed.serviceKinds?.length && !feed.serviceKinds.includes(ESPI_SERVICE_ELECTRICITY)) {
    throw new Error(
      'Uploaded Green Button XML does not contain electricity data. Only electrical consumption feeds are supported.'
    );
  }

  const readingTypes = feed.readingTypes ?? [];
  const readingTypeCount = feed.readingTypeCount ?? readingTypes.length;
  const distinctMultipliers =
    feed.distinctMultipliers ??
    Array.from(
      new Set(
        readingTypes
          .map((rt) => rt.powerOfTenMultiplier)
          .filter((multiplier): multiplier is number => multiplier !== null && multiplier !== undefined)
      )
    );

  if (readingTypes.length) {
    const electricTypes = readingTypes.filter((rt) => isElectricCommodity(rt.commodity));
    if (!electricTypes.length) {
      throw new Error(
        'Uploaded Green Button XML does not contain electricity data. Only electrical consumption feeds are supported.'
      );
    }
    if (readingTypeCount > 1 || distinctMultipliers.length > 1) {
      throw new Error(
        'Uploaded Green Button XML contains multiple or conflicting ReadingType definitions without valid stream links and cannot be safely combined.'
      );
    }
    const single = electricTypes[0];
    if (!isWattHourEnergyReadingType(single)) {
      throw new Error(
        'Uploaded Green Button XML does not contain electrical energy readings in Watt-hours (Wh). Unsupported units (such as W, VArh, or VAh) cannot be imported automatically.'
      );
    }
    if (isCumulativeAccumulation(single.accumulationBehaviour)) {
      throw new Error(
        'Uploaded Green Button XML only contains cumulative register readings, which cannot be used as interval energy consumption.'
      );
    }
    if (
      single.flowDirection != null &&
      single.flowDirection !== 0 &&
      single.flowDirection !== ESPI_FLOW_FORWARD
    ) {
      throw new Error(
        'Uploaded Green Button XML does not contain a delivered interval electricity consumption stream (only export, net, or cumulative register streams were found).'
      );
    }
  } else if (readingTypeCount > 1 || distinctMultipliers.length > 1) {
    throw new Error(
      'Uploaded Green Button XML contains multiple or conflicting ReadingType definitions without valid stream links and cannot be safely combined.'
    );
  }

  return { readings: feed.allReadings, multiplier: feed.firstMultiplier };
}

export interface WhScaleResolution {
  scaleFactor: number;
  compatibilityAdjusted: boolean;
  warning?: string;
}

export const ESPI_MICRO_KWH_WARNING =
  'Utility compatibility adjustment applied: this Green Button XML declared powerOfTenMultiplier=-6 (micro-Wh), ' +
  'but its values were encoded in micro-kWh (1,000x larger). Verify the calculated peak against your utility bill.';

const SECONDS_PER_YEAR = 365 * 24 * 3600;
// Under strict ESPI (10^-9 kWh/unit), a real residential home's entire annual consumption would not be
// < 100 kWh/yr AND peak < 0.1 kW (< 100 W). Conversely, applying 10^-6 must remain within residential bounds.
const MICRO_KWH_STRICT_MAX_ANNUAL_KWH = 100;
const MICRO_KWH_STRICT_MAX_PEAK_KW = 0.1;
const MICRO_KWH_ADJUSTED_MAX_ANNUAL_KWH = 250_000;
const MICRO_KWH_ADJUSTED_MAX_PEAK_KW = 250;

/**
 * Resolves the Watt-hour to kilowatt-hour scale factor for Green Button ESPI feeds.
 *
 * Per NAESB REQ.21 ESPI / Green Button Alliance specification, uom=72 is always Watt-hours (Wh),
 * so standard conversion to kWh is `(10 ** multiplier) / 1000`.
 *
 * Compatibility adapter: At least one Ontario utility (e.g., Toronto Hydro / SavageData exports)
 * emits uom=72 with powerOfTenMultiplier=-6 while encoding values in micro-kWh (10^-6 kWh) rather
 * than micro-Wh (10^-6 Wh = 10^-9 kWh). Only when multiplier === -6 AND strict ESPI math produces
 * physically implausible residential consumption (< 100 kWh/yr annualized AND < 0.1 kW peak while
 * positive readings exist) AND micro-kWh scaling produces realistic values (<= 250 kW peak and
 * <= 250,000 kWh/yr annualized), the compatibility factor `10 ** -6` is applied with an explicit
 * user-facing warning. Standards-compliant micro-Wh feeds use strict ESPI `(10 ** -6) / 1000`.
 */
export function resolveWhToKwhScaleFactor(
  multiplier: number,
  samples: Array<{ startSeconds: number; rawValue: number }>,
  deltaSeconds: number
): WhScaleResolution {
  // Using 10 ** (multiplier - 3) avoids IEEE-754 rounding noise from dividing 10 ** -6 by 1000.
  const standardScale = 10 ** (multiplier - 3);
  if (multiplier !== -6 || !samples.length || deltaSeconds <= 0) {
    return { scaleFactor: standardScale, compatibilityAdjusted: false };
  }

  let maxRaw = 0;
  let totalRaw = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const val = samples[i].rawValue;
    if (val > maxRaw) {
      maxRaw = val;
    }
    if (val > 0) {
      totalRaw += val;
    }
  }

  if (maxRaw <= 0 || totalRaw <= 0) {
    return { scaleFactor: standardScale, compatibilityAdjusted: false };
  }

  const intervalHours = deltaSeconds / 3600;
  const spanSeconds = Math.max(
    deltaSeconds,
    samples[samples.length - 1].startSeconds - samples[0].startSeconds + deltaSeconds
  );
  const coverageYears = Math.max(1, spanSeconds / SECONDS_PER_YEAR);

  const standardPeakKw = (maxRaw * standardScale) / intervalHours;
  const standardAnnualKwh = (totalRaw * standardScale) / coverageYears;

  const microKwhScale = 10 ** -6;
  const microKwhPeakKw = (maxRaw * microKwhScale) / intervalHours;
  const microKwhAnnualKwh = (totalRaw * microKwhScale) / coverageYears;

  if (
    standardAnnualKwh < MICRO_KWH_STRICT_MAX_ANNUAL_KWH &&
    standardPeakKw < MICRO_KWH_STRICT_MAX_PEAK_KW &&
    microKwhPeakKw <= MICRO_KWH_ADJUSTED_MAX_PEAK_KW &&
    microKwhAnnualKwh <= MICRO_KWH_ADJUSTED_MAX_ANNUAL_KWH
  ) {
    return {
      scaleFactor: microKwhScale,
      compatibilityAdjusted: true,
      warning: ESPI_MICRO_KWH_WARNING
    };
  }

  return { scaleFactor: standardScale, compatibilityAdjusted: false };
}

export function parseGreenButtonXml(text: string): CsvPreview {
  return buildGreenButtonPreview(readGreenButtonFeed(parseXml(text)));
}

export function buildGreenButtonPreview(feed: GreenButtonFeed): CsvPreview {
  if (!feed.allReadings.length) {
    throw new Error('No valid data found in the XML file.');
  }

  const { readings, multiplier } = selectGreenButtonReadings(feed);

  const seenStarts = new Set<number>();
  const samples: Array<{ startSeconds: number; rawValue: number }> = [];

  readings.forEach(({ start, value }) => {
    if (!Number.isFinite(start) || !Number.isFinite(value) || seenStarts.has(start)) {
      return;
    }
    seenStarts.add(start);
    samples.push({ startSeconds: start, rawValue: value });
  });

  if (!samples.length) {
    throw new Error('No valid data found in the XML file.');
  }

  samples.sort((a, b) => a.startSeconds - b.startSeconds);

  const deltaSeconds = samples.length > 1 ? samples[1].startSeconds - samples[0].startSeconds : 60 * 60;

  // Same tolerance as enforceYearWindow: a full year of intervals spans one interval less than 365 days.
  const coverageMs = (samples[samples.length - 1].startSeconds - samples[0].startSeconds) * 1000;
  if (coverageMs < MS_PER_YEAR - deltaSeconds * 1000) {
    throw new Error('Not enough data for analysis. At least one year of data is required.');
  }

  if (deltaSeconds > 60 * 60) {
    throw new Error(`Data timestep is larger than 1 hour: ${Math.round(deltaSeconds / 60)} minutes.`);
  }

  // Timestamps stay true UTC instants; tzOffset is only used to keep hourly rows on local clock hours
  // (needed for half-hour zones such as Newfoundland).
  const isLocalHourStart = (startSeconds: number) =>
    (((startSeconds + feed.tzOffsetSeconds) % 3600) + 3600) % 3600 === 0;
  const filteredSamples =
    deltaSeconds === 60 * 60 ? samples.filter((sample) => isLocalHourStart(sample.startSeconds)) : samples;

  const { scaleFactor, warning } = resolveWhToKwhScaleFactor(
    multiplier,
    filteredSamples.length ? filteredSamples : samples,
    deltaSeconds
  );

  const rows = filteredSamples.map((entry) => {
    const kwh = entry.rawValue * scaleFactor;
    const amps = (kwh / (deltaSeconds / 3600) * 1000) / 240;
    return {
      timestamp: new Date(entry.startSeconds * 1000).toISOString(),
      energy_kwh: kwh.toFixed(4),
      amps: amps.toFixed(2)
    };
  });

  return warning
    ? { columns: ['timestamp', 'energy_kwh', 'amps'], rows, warning }
    : { columns: ['timestamp', 'energy_kwh', 'amps'], rows };
}

export function resolveKnownXmlMapping(preview: CsvPreview): ColumnMapping | null {
  const normalized = preview.columns.map((column) => column.trim().toLowerCase());
  const timestampIndex = normalized.findIndex((column) => column === 'timestamp' || column.includes('interval'));
  const energyIndex = normalized.findIndex((column) => column.includes('kwh') || column.includes('energy'));
  const ampsIndex = normalized.findIndex((column) => column.includes('amp'));

  const valueIndex = energyIndex >= 0 ? energyIndex : ampsIndex >= 0 ? ampsIndex : -1;

  if (timestampIndex < 0 || valueIndex < 0 || valueIndex === timestampIndex) {
    return null;
  }

  const unit: IntervalUnit = energyIndex >= 0 ? 'kWh' : 'Amps';

  return {
    timeColumn: preview.columns[timestampIndex],
    valueColumn: preview.columns[valueIndex],
    unit,
    voltage: 240
  };
}

export interface MappingResult {
  data: IntervalDatum[];
  cadenceMinutes: number;
  unit: IntervalUnit;
  coverageStart: Date;
  coverageEnd: Date;
  maxAmps: number;
}

export function mapRecords(preview: CsvPreview, mapping: ColumnMapping): MappingResult {
  const raw: Array<{ timestamp: Date; value: number }> = [];

  preview.rows.forEach((row: Record<string, string | undefined>) => {
    const timestampRaw = row[mapping.timeColumn];
    const valueRaw = row[mapping.valueColumn];

    if (!timestampRaw || !valueRaw) {
      return;
    }

    const timestamp = new Date(timestampRaw);
    const value = Number(valueRaw);
    if (Number.isNaN(timestamp.getTime()) || !Number.isFinite(value)) {
      return;
    }

    raw.push({ timestamp, value });
  });

  raw.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

  const cadenceMinutes = inferCadenceMinutes(raw.map((row) => row.timestamp));

  const records = raw.map((row) => toIntervalDatum(row.timestamp, row.value, mapping.unit, mapping.voltage, cadenceMinutes));

  const trimmed = enforceYearWindow(records);
  const maxAmps = maxDatumAmps(trimmed);

  return {
    data: trimmed,
    cadenceMinutes,
    unit: mapping.unit,
    coverageStart: trimmed[0].timestamp,
    coverageEnd: trimmed[trimmed.length - 1].timestamp,
    maxAmps
  };
}

export async function parseNsPowerSmocExcel(buffer: ArrayBuffer): Promise<MappingResult> {
  const xlsx = await loadXlsx();
  const workbook = xlsx.read(buffer, { type: 'array', cellDates: true });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('Workbook did not contain any worksheets.');
  }
  const sheet = workbook.Sheets[firstSheetName];
  if (!sheet) {
    throw new Error('Worksheet data could not be read.');
  }

  const rows = xlsx.utils.sheet_to_json<(string | number | Date | null | undefined)[]>(sheet, {
    header: 1,
    raw: true,
    defval: null,
    blankrows: false
  });

  if (!rows.length) {
    throw new Error('Worksheet is empty.');
  }

  const headerRow: Array<string | number | Date | null | undefined> = Array.isArray(rows[0]) ? rows[0] : [];
  const columns = ensureUniqueHeaders(
    headerRow.map((cell: string | number | Date | null | undefined, index: number) => {
      if (cell === null || cell === undefined) {
        return `Column ${index + 1}`;
      }
      if (cell instanceof Date) {
        return cell.toISOString();
      }
      const normalized = cell.toString().trim();
      return normalized || `Column ${index + 1}`;
    })
  );
  if (!columns.length) {
    throw new Error('The first row must include headers.');
  }

  const dataRows = rows.slice(1);
  const limitedRows = dataRows.slice(0, MAX_EXCEL_ROWS);

  const series = mapNsPowerRows(columns, limitedRows, xlsx);
  return finalizeNsPowerSeries(series.records, series.cadenceMinutes);
}

export function parseNsPowerSmocRows(
  columns: string[],
  rows: Array<Record<string, string | number | Date | null | undefined>>
): MappingResult {
  const orderedRows = rows.map((row) => columns.map((column) => row[column]));
  const series = mapNsPowerRows(columns, orderedRows, undefined);
  return finalizeNsPowerSeries(series.records, series.cadenceMinutes);
}

function mapNsPowerRows(
  columns: string[],
  rows: Array<(string | number | Date | null | undefined)[]>,
  xlsx: SheetDataModule | undefined
): { records: IntervalDatum[]; cadenceMinutes: number } {
  const columnIndexes = resolveNsPowerColumns(columns, rows, xlsx);
  const series: Array<{ timestamp: Date; amps: number }> = [];

  rows.forEach((row) => {
    if (!Array.isArray(row) || !row.length) {
      return;
    }
    const timestamp = parseTimestampValue(row[columnIndexes.timestamp], xlsx);
    if (!timestamp) {
      return;
    }
    const amps = deriveNsPowerAmps(row, columnIndexes);
    if (amps === null) {
      return;
    }
    series.push({ timestamp, amps });
  });

  if (series.length < 4) {
    throw new Error(
      'No usable NS Power SMOC rows were found. Confirm that timestamp and Max A columns contain valid data.'
    );
  }

  series.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  const mergedSeries = mergeDuplicateTimestamps(series);

  const cadenceMinutes = inferCadenceMinutes(mergedSeries.map((entry) => entry.timestamp));
  assertCadenceContinuity(mergedSeries, cadenceMinutes);

  const records = mergedSeries.map((entry) =>
    toIntervalDatum(entry.timestamp, entry.amps, 'Amps', 240, cadenceMinutes)
  );

  return { records, cadenceMinutes };
}

function mergeDuplicateTimestamps(series: Array<{ timestamp: Date; amps: number }>): Array<{ timestamp: Date; amps: number }> {
  const merged: Array<{ timestamp: Date; amps: number }> = [];
  series.forEach((entry) => {
    const last = merged[merged.length - 1];
    if (last && last.timestamp.getTime() === entry.timestamp.getTime()) {
      last.amps = Math.max(last.amps, entry.amps);
    } else {
      merged.push({ ...entry });
    }
  });
  return merged;
}

function finalizeNsPowerSeries(records: IntervalDatum[], cadenceMinutes: number): MappingResult {
  const trimmed = enforceYearWindow(records);
  const maxAmps = maxDatumAmps(trimmed);

  return {
    data: trimmed,
    cadenceMinutes,
    unit: 'Amps',
    coverageStart: trimmed[0].timestamp,
    coverageEnd: trimmed[trimmed.length - 1].timestamp,
    maxAmps
  };
}

function resolveNsPowerColumns(
  columns: string[],
  rows: Array<(string | number | Date | null | undefined)[]>,
  xlsx: SheetDataModule | undefined
): { timestamp: number; phaseA: number | null; phaseC: number | null } {
  const normalized = columns.map((column) => normalizeNsPowerHeader(column));
  const timestampHeaderMatch = normalized.findIndex((value) => value.includes('intervalperiodendtimestamp'));
  const timestampIndex =
    timestampHeaderMatch >= 0 ? timestampHeaderMatch : findTimestampColumnIndex(columns, rows, xlsx);
  if (timestampIndex === null) {
    throw new Error('Could not find an "Interval Period End Timestamp" column.');
  }

  const phaseA = normalized.findIndex((value) => value.includes('maxaa'));
  const phaseC = normalized.findIndex((value) => value.includes('maxac'));

  if (phaseA < 0 && phaseC < 0) {
    throw new Error('Expected Max A(a) or Max A(c) columns to derive amperage.');
  }

  return { timestamp: timestampIndex, phaseA: phaseA >= 0 ? phaseA : null, phaseC: phaseC >= 0 ? phaseC : null };
}

function normalizeNsPowerHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function deriveNsPowerAmps(
  row: Array<string | number | Date | null | undefined>,
  columns: { timestamp: number; phaseA: number | null; phaseC: number | null }
): number | null {
  const values: number[] = [];
  if (columns.phaseA !== null) {
    const parsed = Number(row[columns.phaseA]);
    if (Number.isFinite(parsed)) {
      values.push(parsed);
    }
  }
  if (columns.phaseC !== null) {
    const parsed = Number(row[columns.phaseC]);
    if (Number.isFinite(parsed)) {
      values.push(parsed);
    }
  }

  if (!values.length) {
    return null;
  }

  return Math.max(...values);
}

function assertCadenceContinuity(series: Array<{ timestamp: Date }>, cadenceMinutes: number) {
  const tolerance = Math.max(CADENCE_TOLERANCE_MINUTES, 1);
  for (let i = 1; i < series.length; i += 1) {
    const deltaMinutes = (series[i].timestamp.getTime() - series[i - 1].timestamp.getTime()) / MS_PER_MINUTE;
    const multiples = Math.max(1, Math.round(deltaMinutes / cadenceMinutes));
    const nearestExpected = multiples * cadenceMinutes;
    if (Math.abs(deltaMinutes - nearestExpected) > tolerance) {
      throw new Error(
        'Detected gaps larger than the expected cadence in the NS Power SMOC data. Fill or explain missing intervals before retrying.'
      );
    }
  }
}

export function validateCadence(records: IntervalDatum[]): { cadenceMinutes: number } {
  return { cadenceMinutes: inferCadenceMinutes(records.map((record) => record.timestamp)) };
}

export function inferCadenceMinutes(dates: Date[]): number {
  if (dates.length < 4) {
    throw new Error('Need at least a few rows with valid timestamps to understand the cadence.');
  }

  const sorted = [...dates].sort((a, b) => a.getTime() - b.getTime());
  const sample = sorted.slice(0, Math.min(sorted.length, MAX_CADENCE_SAMPLE));

  const deltas: number[] = [];
  for (let i = 1; i < sample.length; i += 1) {
    const delta = (sample[i].getTime() - sample[i - 1].getTime()) / MS_PER_MINUTE;
    if (delta > 0) {
      deltas.push(delta);
    }
  }

  if (!deltas.length) {
    throw new Error('Unable to compute cadence from the first rows. Check for duplicate or missing timestamps.');
  }

  const cadence = mode(deltas.map((delta) => Math.round(delta)));
  if (cadence > 60) {
    throw new Error(`Data timestep is larger than 60 minutes: ${cadence} minutes.`);
  }

  const inconsistent = deltas.some((delta) => {
    const rounded = Math.round(delta);
    const multiples = Math.max(1, Math.round(rounded / cadence));
    const nearestExpected = multiples * cadence;
    return Math.abs(rounded - nearestExpected) > CADENCE_TOLERANCE_MINUTES;
  });
  if (inconsistent) {
    throw new Error('Intervals appear irregular within the first few dozen rows. Check for missing readings or gaps.');
  }

  if (!ACCEPTED_CADENCE.includes(cadence)) {
    throw new Error(
      `We expected ${ACCEPTED_CADENCE.join(', ')}-minute data; detected ${cadence}-minute cadence.`
    );
  }

  return cadence;
}

function enforceYearWindow(records: IntervalDatum[]): IntervalDatum[] {
  if (!records.length) {
    throw new Error('No rows remained after parsing.');
  }
  const intervalMs = records[0].intervalMinutes * MS_PER_MINUTE;
  const startMs = records[0].timestamp.getTime();
  const endMs = records[records.length - 1].timestamp.getTime();
  if (endMs - startMs < MS_PER_YEAR - intervalMs) {
    throw new Error('Upload at least one continuous year of interval data.');
  }
  const cutoff = endMs - MS_PER_YEAR;
  const trimmed = records.filter((record) => record.timestamp.getTime() >= cutoff);
  if (!trimmed.length) {
    throw new Error('No recent data points were found in the last year.');
  }
  const trimmedSpan = trimmed[trimmed.length - 1].timestamp.getTime() - trimmed[0].timestamp.getTime();
  if (trimmedSpan < MS_PER_YEAR - intervalMs) {
    throw new Error('We need data covering the most recent 12 months to proceed.');
  }
  return trimmed;
}

function mode(values: number[]): number {
  const counts = new Map<number, number>();
  values.forEach((value) => counts.set(value, (counts.get(value) ?? 0) + 1));
  let winner = values[0];
  let max = 0;
  counts.forEach((count, value) => {
    if (count > max) {
      max = count;
      winner = value;
    }
  });
  return winner;
}

function maxDatumAmps(records: IntervalDatum[]): number {
  let max = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < records.length; i += 1) {
    if (records[i].amps > max) {
      max = records[i].amps;
    }
  }
  return max;
}

export function computeDemandStats(records: IntervalDatum[]) {
  if (!records.length) {
    return null;
  }
  const amps = records.map((item) => item.amps).sort((a, b) => a - b);
  const ninetyFifth = percentile(amps, 0.95);
  const max = amps[amps.length - 1];
  return {
    cadenceMinutes: validateCadence(records).cadenceMinutes,
    maxAmps: max,
    percentile95: ninetyFifth,
    start: records[0].timestamp,
    end: records[records.length - 1].timestamp
  };
}

/** Display-only variant: returns null instead of throwing when cadence validation fails. */
export function tryComputeDemandStats(records: IntervalDatum[]) {
  try {
    return computeDemandStats(records);
  } catch (error) {
    console.warn('Demand statistics unavailable', error);
    return null;
  }
}

function percentile(values: number[], pct: number) {
  if (!values.length) return 0;
  const idx = Math.min(values.length - 1, Math.floor(values.length * pct));
  return values[idx];
}

export function parseXml(text: string): Document {
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(text)) {
    throw new Error('Uploaded XML cannot contain DOCTYPE or entity declarations.');
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Uploaded file contains invalid XML.');
  }
  return doc;
}
