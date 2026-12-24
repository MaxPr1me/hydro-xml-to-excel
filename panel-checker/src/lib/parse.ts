import { z } from 'zod';
import Papa from 'papaparse';
import { ColumnMapping, CsvPreview, IntervalDatum, IntervalUnit } from '../types';
import { toIntervalDatum } from './units';
import { loadXlsx, type ExcelDate, type SheetDataModule } from './xlsxLoader';

const ACCEPTED_CADENCE = [15, 30, 60];
const MAX_CADENCE_SAMPLE = 50;
const MAX_GREEN_BUTTON_DELTA_SAMPLE = 500;
const CADENCE_TOLERANCE_MINUTES = 1;
const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 24 * 60 * MS_PER_MINUTE;
const MS_PER_YEAR = 365 * MS_PER_DAY;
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

type SlashDateOrder = 'MDY' | 'DMY';

const EXCEL_SERIAL_MIN = 25_569; // 1970-01-01
const EXCEL_SERIAL_MAX = 73_050; // 2099-12-31

function findCsvHeaderStartOffset(text: string): number {
  const lines = text.split(/\r?\n/);
  const maxProbe = Math.min(lines.length, 25);
  const nonEmpty: Array<{ index: number; offset: number; line: string }> = [];
  let offset = 0;
  for (let i = 0; i < maxProbe; i += 1) {
    const line = lines[i];
    if (line.trim().length > 0) {
      nonEmpty.push({ index: i, offset, line });
    }
    offset += line.length + (text[offset + line.length] === '\r' ? 2 : 1);
  }
  if (nonEmpty.length < 2) {
    return 0;
  }

  const splitRow = (line: string): string[] => {
    const res = Papa.parse<string[]>(line, { header: false, skipEmptyLines: false });
    return Array.isArray(res.data[0]) ? res.data[0].map((cell) => (cell ?? '').toString().trim()) : [];
  };

  const looksLikeHeaderRow = (cells: string[], nextCells: string[]): boolean => {
    if (cells.length < 2) return false;
    const hasKnownHeader =
      cells.some((c) => looksLikeTimestampHeader(c)) ||
      cells.some((c) => VALUE_HEADER_PATTERNS.some((p) => p.test(c)));
    if (hasKnownHeader) {
      // Ensure the row itself isn't already a key/value metadata line like "Account Number,12345".
      const secondCellIsTimestamp = nextCells.some((c) => parseTimestampString(c) !== null);
      const secondCellIsNumeric = nextCells.some((c) => parseNumericValue(c) !== null);
      if (secondCellIsTimestamp || secondCellIsNumeric || cells.every((c) => parseNumericValue(c) === null)) {
        return true;
      }
    }
    // Fallback for generic headers like "colA,colB" where the next line clearly has a timestamp + number.
    const allTextHeaders = cells.every((c) => c.length > 0 && parseNumericValue(c) === null && parseTimestampString(c) === null);
    const nextHasTs = nextCells.some((c) => parseTimestampString(c) !== null);
    const nextHasNum = nextCells.some((c) => parseNumericValue(c) !== null);
    return allTextHeaders && nextHasTs && nextHasNum;
  };

  // Keep line 0 untouched whenever it already looks like a header (normal CSVs).
  const firstCells = splitRow(nonEmpty[0].line);
  const secondCells = splitRow(nonEmpty[1].line);
  if (looksLikeHeaderRow(firstCells, secondCells)) {
    return 0;
  }

  for (let i = 1; i < nonEmpty.length - 1; i += 1) {
    const cells = splitRow(nonEmpty[i].line);
    const nextCells = splitRow(nonEmpty[i + 1].line);
    if (looksLikeHeaderRow(cells, nextCells)) {
      return nonEmpty[i].offset;
    }
  }
  return 0;
}

export function parseCsv(text: string): CsvPreview {
  const cleaned = text.replace(/^\uFEFF/, '');
  const headerOffset = findCsvHeaderStartOffset(cleaned);
  const csvBody = headerOffset > 0 ? cleaned.slice(headerOffset) : cleaned;

  const parsed = Papa.parse<Record<string, string>>(csvBody, {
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

  const columns = (parsed.meta.fields ?? []).map((col) => col.replace(/^\uFEFF/, ''));
  if (!columns.length) {
    throw new Error('No headers detected. Add column names to the first row.');
  }
  return { columns, rows };
}

function limitExcelRows(
  dataRows: Array<(string | number | Date | null | undefined)[]>,
  timestampColumn: number,
  xlsx: SheetDataModule,
  dateOrder: SlashDateOrder
): { limitedRows: Array<(string | number | Date | null | undefined)[]>; warning?: string } {
  if (dataRows.length <= MAX_EXCEL_ROWS) {
    return { limitedRows: dataRows };
  }

  let firstTs: Date | null = null;
  for (let i = 0; i < dataRows.length; i += 1) {
    const row = dataRows[i];
    if (Array.isArray(row)) {
      const ts = parseTimestampValue(row[timestampColumn], xlsx, dateOrder);
      if (ts) {
        firstTs = ts;
        break;
      }
    }
  }

  let lastTs: Date | null = null;
  for (let i = dataRows.length - 1; i >= 0; i -= 1) {
    const row = dataRows[i];
    if (Array.isArray(row)) {
      const ts = parseTimestampValue(row[timestampColumn], xlsx, dateOrder);
      if (ts) {
        lastTs = ts;
        break;
      }
    }
  }

  // Ascending (oldest-first) workbooks keep the trailing MAX_EXCEL_ROWS so the most recent 12 months are never lost.
  if (firstTs && lastTs && firstTs.getTime() < lastTs.getTime()) {
    return {
      limitedRows: dataRows.slice(-MAX_EXCEL_ROWS),
      warning: `Only the most recent ${MAX_EXCEL_ROWS.toLocaleString()} rows were processed to keep the browser responsive on GitHub Pages.`
    };
  }

  return {
    limitedRows: dataRows.slice(0, MAX_EXCEL_ROWS),
    warning: `Only the first ${MAX_EXCEL_ROWS.toLocaleString()} rows were processed to keep the browser responsive on GitHub Pages.`
  };
}

export async function parseExcel(buffer: ArrayBuffer): Promise<ExcelParseResult> {
  const xlsx = await loadXlsx();
  // Keep cellDates: false so Excel serial numbers are decoded explicitly via Date.UTC without browser-timezone drift.
  const workbook = xlsx.read(buffer, { type: 'array', cellDates: false });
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
  const timestampColumn = findTimestampColumnIndex(columns, dataRows, xlsx);
  if (timestampColumn === null) {
    throw new Error(
      'Could not find a timestamp column. Label the time field clearly (e.g., "Timestamp"), or ensure one column contains parseable dates.'
    );
  }

  const dateOrder = detectSlashDateOrder(
    dataRows.slice(0, 500).map((row) => (Array.isArray(row) ? row[timestampColumn] : undefined))
  );
  const { limitedRows, warning } = limitExcelRows(dataRows, timestampColumn, xlsx, dateOrder);

  const parsedRows: Record<string, string | undefined>[] = [];
  let discardedRowCount = 0;
  limitedRows.forEach((row: Array<string | number | Date | null | undefined>) => {
    if (!Array.isArray(row) || !row.length || row.every((cell) => cell === null || cell === undefined || cell === '')) {
      return;
    }
    const parsedTimestamp = parseTimestampValue(row[timestampColumn], xlsx, dateOrder);
    if (!parsedTimestamp) {
      discardedRowCount += 1;
      return;
    }
    const hasNumericValue = columns.some((_, index) => index !== timestampColumn && isNumericLike(row[index]));
    if (!hasNumericValue) {
      discardedRowCount += 1;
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

  const preview: CsvPreview = {
    columns,
    rows: parsedRows,
    ...(discardedRowCount > 0 ? { discardedRowCount } : {}),
    ...(warning ? { warning, warnings: [warning] } : {})
  };
  return { preview, warning };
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

function detectSlashDateOrder(values: unknown[]): SlashDateOrder {
  const limit = Math.min(values.length, 500);
  for (let i = 0; i < limit; i += 1) {
    const val = values[i];
    if (typeof val !== 'string') continue;
    const match = val.trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
    if (!match) continue;
    const first = Number(match[1]);
    const second = Number(match[2]);
    if (first > 12 && second >= 1 && second <= 12) {
      return 'DMY';
    }
    if (second > 12 && first >= 1 && first <= 12) {
      return 'MDY';
    }
  }
  return 'MDY';
}

function parseTimestampValue(
  value: unknown,
  xlsx?: SheetDataModule,
  dateOrder: SlashDateOrder = 'MDY'
): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value) && xlsx) {
    return excelSerialDateToDate(value, xlsx.SSF.parse_date_code);
  }
  if (typeof value === 'string') {
    return parseTimestampString(value, dateOrder);
  }
  return null;
}

// Excel serial numbers represent timezone-naive wall-clock dates; decode into Date.UTC
// and snap fractional seconds within 10 ms of a whole second to eliminate float drift across timezones.
export function excelSerialDateToDate(value: number, parseDate: (num: number) => ExcelDate | null): Date | null {
  if (!Number.isFinite(value) || value < EXCEL_SERIAL_MIN || value > EXCEL_SERIAL_MAX) {
    return null;
  }
  const parsed = parseDate(value);
  if (!parsed || parsed.y === undefined || parsed.y < 1970 || parsed.y > 2100) {
    return null;
  }
  const rawSeconds = parsed.S ?? 0;
  const nearestSec = Math.round(rawSeconds);
  const wholeSeconds = Math.abs(rawSeconds - nearestSec) < 0.01 ? nearestSec : Math.floor(rawSeconds);
  const milliseconds =
    Math.abs(rawSeconds - nearestSec) < 0.01 ? 0 : Math.round((rawSeconds - Math.floor(rawSeconds)) * 1000);

  const date = new Date(
    Date.UTC(
      parsed.y,
      Math.max(0, (parsed.m ?? 1) - 1),
      parsed.d ?? 1,
      parsed.H ?? 0,
      parsed.M ?? 0,
      wholeSeconds,
      milliseconds
    )
  );
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date;
}

function buildValidatedUtcDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  ms = 0,
  meridiem?: string
): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || minute < 0 || minute > 59 || second < 0 || second > 59) {
    return null;
  }
  let hour24 = hour;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    const upper = meridiem.toUpperCase();
    if (upper === 'AM') {
      hour24 = hour === 12 ? 0 : hour;
    } else {
      hour24 = hour === 12 ? 12 : hour + 12;
    }
  } else if (hour < 0 || hour > 23) {
    return null;
  }
  const date = new Date(Date.UTC(year, month - 1, day, hour24, minute, second, ms));
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

export function parseTimestampString(raw: string, dateOrder: SlashDateOrder = 'MDY'): Date | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  // 1. Preserve explicit ISO 8601 UTC / offset instants (e.g. "...Z", "...-05:00", "...+0000").
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const amPmNormalized = trimmed.replace(/\b(a\.m\.?|p\.m\.?|am|pm)\b/gi, (match) =>
    match.toLowerCase().startsWith('a') ? 'AM' : 'PM'
  );
  const collapsed = amPmNormalized.replace(/\s+/g, ' ');

  // 2. Timezone-naive ISO-like wall-clock strings: YYYY-MM-DD[T ,]HH:mm[:ss[.sss]][ AM|PM] or YYYY-MM-DD
  const isoNaive = collapsed.match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T, ]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(?:\s*(AM|PM))?)?$/i
  );
  if (isoNaive) {
    const year = Number(isoNaive[1]);
    const month = Number(isoNaive[2]);
    const day = Number(isoNaive[3]);
    const hour = isoNaive[4] ? Number(isoNaive[4]) : 0;
    const minute = isoNaive[5] ? Number(isoNaive[5]) : 0;
    const second = isoNaive[6] ? Number(isoNaive[6]) : 0;
    const ms = isoNaive[7] ? Number(isoNaive[7].padEnd(3, '0')) : 0;
    return buildValidatedUtcDate(year, month, day, hour, minute, second, ms, isoNaive[8]);
  }

  // 3. Slash or dash numeric dates: M/D/YYYY or DD/MM/YYYY with optional time & AM/PM (browser-TZ independent)
  const slashMatch = collapsed.match(
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[, ]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?)?$/i
  );
  if (slashMatch) {
    const first = Number(slashMatch[1]);
    const second = Number(slashMatch[2]);
    const year = Number(slashMatch[3]);
    const hour = slashMatch[4] ? Number(slashMatch[4]) : 0;
    const minute = slashMatch[5] ? Number(slashMatch[5]) : 0;
    const secondVal = slashMatch[6] ? Number(slashMatch[6]) : 0;
    const month = dateOrder === 'DMY' ? second : first;
    const day = dateOrder === 'DMY' ? first : second;
    return buildValidatedUtcDate(year, month, day, hour, minute, secondVal, 0, slashMatch[7]);
  }

  // 4. Fallback for named-month strings (e.g. "Jan 1, 2024 00:00").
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

export function parseNumericValue(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    const direct = Number(trimmed);
    if (Number.isFinite(direct)) {
      return direct;
    }
    // Support French-Canadian decimal-comma numbers (e.g. "0,45" or "12,75" in semicolon-delimited CSVs).
    if (/^[+-]?\d+,\d+$/.test(trimmed)) {
      const normalized = Number(trimmed.replace(',', '.'));
      if (Number.isFinite(normalized)) {
        return normalized;
      }
    }
  }
  return null;
}

function isNumericLike(value: unknown): boolean {
  return parseNumericValue(value) !== null;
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
  /** Optional interval duration in seconds from <timePeriod><duration>. */
  duration?: number | null;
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
  /** Bound LocalTimeParameters tzOffset in seconds for the parent UsagePoint when present. */
  tzOffsetSeconds?: number | null;
  /** Scoped meter key used for deterministic tie-breaking across multiple meters. */
  meterKey?: string;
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
    const durationText = node.getElementsByTagNameNS(ESPI_NS, 'duration')[0]?.textContent?.trim();
    const duration = durationText ? Number(durationText) : null;
    return {
      start: startText ? Number(startText) : Number.NaN,
      value: valueText ? Number(valueText) : Number.NaN,
      duration: duration !== null && Number.isFinite(duration) ? duration : null
    };
  });
}

function normalizeHrefPath(href: string): string {
  const trimmed = href.trim();
  if (!trimmed) {
    return '';
  }
  const withoutOrigin = trimmed.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/?#]*/, '');
  const withoutQuery = withoutOrigin.split(/[?#]/)[0].replace(/\/+$/, '');
  if (!withoutQuery) {
    return '';
  }
  return withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
}

function usagePointKey(href: string): string | null {
  const path = normalizeHrefPath(href);
  return path.match(/(?:\/Subscription\/[^/]+)?\/UsagePoint\/[^/]+/)?.[0] ?? null;
}

function readingTypeKey(href: string): string | null {
  const path = normalizeHrefPath(href);
  return path.match(/\/ReadingType\/[^/]+/)?.[0] ?? null;
}

function localTimeParametersKey(href: string): string | null {
  const path = normalizeHrefPath(href);
  return path.match(/\/LocalTimeParameters\/[^/]+/)?.[0] ?? null;
}

// IntervalBlock hrefs (".../MeterReading/{id}/IntervalBlock[/{id}]") and relative links
// ("MeterReading/{id}/IntervalBlock") reduce to the same scoped key as their MeterReading.
function meterReadingKey(href: string): string | null {
  const path = normalizeHrefPath(href);
  return path.match(/(?:\/Subscription\/[^/]+)?(?:\/UsagePoint\/[^/]+)?\/MeterReading\/[^/]+/)?.[0] ?? null;
}

function meterReadingSuffixKey(href: string): string | null {
  const path = normalizeHrefPath(href);
  return path.match(/\/MeterReading\/[^/]+/)?.[0] ?? null;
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
  const usagePointServiceKindsBySuffix = new Map<string, number>();
  const usagePointLtpHrefs = new Map<string, string>();
  const ltpByPath = new Map<string, number>();
  const ltpBySuffix = new Map<string, number>();
  const serviceKinds: number[] = [];
  const allReadingTypes: GreenButtonReadingType[] = [];
  const readingTypesByPath = new Map<string, GreenButtonReadingType>();
  const readingTypesBySuffix = new Map<string, GreenButtonReadingType>();
  const meterReadingTypeHrefs = new Map<string, string>();
  const meterUsagePointHrefs = new Map<string, string>();
  const meterKeyBySuffix = new Map<string, string[]>();
  const rawIntervalBlocks: Array<{
    links: Array<{ rel: string; href: string; type: string }>;
    readings: GreenButtonReading[];
  }> = [];

  Array.from(doc.getElementsByTagNameNS(ATOM_NS, 'entry')).forEach((entry) => {
    const links = Array.from(entry.getElementsByTagNameNS(ATOM_NS, 'link')).map((link) => ({
      rel: link.getAttribute('rel') ?? '',
      href: link.getAttribute('href') ?? '',
      type: link.getAttribute('type') ?? ''
    }));
    const selfHref = links.find((link) => link.rel === 'self')?.href ?? '';
    const selfPath = normalizeHrefPath(selfHref);

    const localTimeParams = entry.getElementsByTagNameNS(ESPI_NS, 'LocalTimeParameters')[0];
    if (localTimeParams) {
      const tz = espiNumber(localTimeParams, 'tzOffset');
      if (tz !== null) {
        if (selfPath) {
          ltpByPath.set(selfPath, tz);
        }
        const suffix = localTimeParametersKey(selfHref);
        if (suffix) {
          ltpBySuffix.set(suffix, tz);
        }
      }
      return;
    }

    const usagePoint = entry.getElementsByTagNameNS(ESPI_NS, 'UsagePoint')[0];
    if (usagePoint) {
      const serviceCategory = usagePoint.getElementsByTagNameNS(ESPI_NS, 'ServiceCategory')[0];
      const serviceKind = serviceCategory ? espiNumber(serviceCategory, 'kind') : null;
      const upKey = usagePointKey(selfHref);
      const ltpHref = links
        .filter((link) => link.rel === 'related')
        .map((link) => link.href)
        .find((href) => Boolean(localTimeParametersKey(href)));
      if (ltpHref) {
        if (selfPath) usagePointLtpHrefs.set(selfPath, ltpHref);
        if (upKey) usagePointLtpHrefs.set(upKey, ltpHref);
      }
      if (serviceKind !== null) {
        serviceKinds.push(serviceKind);
        if (selfPath) usagePointServiceKinds.set(selfPath, serviceKind);
        if (upKey) {
          usagePointServiceKinds.set(upKey, serviceKind);
          const bareUp = upKey.match(/\/UsagePoint\/[^/]+/)?.[0];
          if (bareUp) usagePointServiceKindsBySuffix.set(bareUp, serviceKind);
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
      if (selfPath) {
        readingTypesByPath.set(selfPath, descriptor);
      }
      const suffix = readingTypeKey(selfHref);
      if (suffix) {
        readingTypesBySuffix.set(suffix, descriptor);
      }
      return;
    }

    if (entry.getElementsByTagNameNS(ESPI_NS, 'MeterReading')[0]) {
      const meterKey = meterReadingKey(selfHref);
      const upHref = links.find((link) => link.rel === 'up')?.href ?? '';
      const upLinkHref =
        (usagePointKey(selfHref) ? selfHref : null) ??
        (usagePointKey(upHref) ? upHref : null) ??
        links
          .filter((link) => link.rel === 'related')
          .map((link) => link.href)
          .find((href) => Boolean(usagePointKey(href))) ??
        null;
      const typeHref = links
        .filter((link) => link.rel === 'related')
        .map((link) => link.href)
        .find((href) => Boolean(readingTypeKey(href)));
      if (meterKey) {
        const suffix = meterReadingSuffixKey(selfHref);
        if (suffix) {
          const list = meterKeyBySuffix.get(suffix) ?? [];
          if (!list.includes(meterKey)) list.push(meterKey);
          meterKeyBySuffix.set(suffix, list);
        }
        if (upLinkHref) {
          meterUsagePointHrefs.set(meterKey, upLinkHref);
        }
        if (typeHref) {
          meterReadingTypeHrefs.set(meterKey, typeHref);
        }
      }
      return;
    }

    if (entry.getElementsByTagNameNS(ESPI_NS, 'IntervalBlock')[0]) {
      rawIntervalBlocks.push({ links, readings: readIntervalReadings(entry) });
    }
  });

  // Resolve each IntervalBlock to its parent MeterReading across rel="up", rel="self", and rel="related".
  const meterReadings = new Map<string, GreenButtonReading[]>();
  const resolveMeterKeyFromLinks = (
    links: Array<{ rel: string; href: string; type: string }>
  ): string | null => {
    const orderedHrefs: string[] = [];
    const upHref = links.find((link) => link.rel === 'up')?.href;
    const selfHref = links.find((link) => link.rel === 'self')?.href;
    if (upHref) orderedHrefs.push(upHref);
    if (selfHref) orderedHrefs.push(selfHref);
    links
      .filter((link) => link.rel === 'related' && link.type.toLowerCase().includes('meterreading'))
      .forEach((link) => orderedHrefs.push(link.href));
    links
      .filter((link) => link.rel === 'related' && !link.type.toLowerCase().includes('meterreading'))
      .forEach((link) => orderedHrefs.push(link.href));

    for (const href of orderedHrefs) {
      const candidate = meterReadingKey(href);
      if (candidate && meterReadingTypeHrefs.has(candidate)) {
        return candidate;
      }
      const suffix = meterReadingSuffixKey(href);
      if (suffix) {
        const matches = meterKeyBySuffix.get(suffix);
        if (matches && matches.length === 1) {
          return matches[0];
        }
      }
      if (candidate) {
        return candidate;
      }
    }
    return null;
  };

  rawIntervalBlocks.forEach(({ links, readings }) => {
    const meterKey = resolveMeterKeyFromLinks(links);
    if (!meterKey) {
      return;
    }
    const list = meterReadings.get(meterKey) ?? [];
    readings.forEach((reading) => list.push(reading));
    meterReadings.set(meterKey, list);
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

  const uniqueServiceKinds = Array.from(new Set(serviceKinds));
  const singleUsagePointKind = uniqueServiceKinds.length === 1 ? uniqueServiceKinds[0] : null;
  const docTzOffsetSeconds = espiNumber(doc, 'tzOffset') ?? 0;

  const resolveReadingType = (href: string): GreenButtonReadingType | undefined => {
    const exactPath = normalizeHrefPath(href);
    if (exactPath && readingTypesByPath.has(exactPath)) {
      return readingTypesByPath.get(exactPath);
    }
    const suffix = readingTypeKey(href);
    return suffix ? readingTypesBySuffix.get(suffix) : undefined;
  };

  const resolveLtpOffset = (href: string): number | null => {
    const exactPath = normalizeHrefPath(href);
    if (exactPath && ltpByPath.has(exactPath)) {
      return ltpByPath.get(exactPath) ?? null;
    }
    const suffix = localTimeParametersKey(href);
    return suffix ? (ltpBySuffix.get(suffix) ?? null) : null;
  };

  const streams: GreenButtonStream[] = [];
  meterReadingTypeHrefs.forEach((typeHref, meterKey) => {
    const readingType = resolveReadingType(typeHref);
    const readings = meterReadings.get(meterKey);
    if (readingType && readings?.length) {
      const upHref = meterUsagePointHrefs.get(meterKey);
      const upPath = upHref ? normalizeHrefPath(upHref) : '';
      const upKey = upHref ? usagePointKey(upHref) : null;
      const bareUp = upKey?.match(/\/UsagePoint\/[^/]+/)?.[0] ?? null;

      const serviceKind =
        (upPath ? usagePointServiceKinds.get(upPath) : undefined) ??
        (upKey ? usagePointServiceKinds.get(upKey) : undefined) ??
        (bareUp ? usagePointServiceKindsBySuffix.get(bareUp) : undefined) ??
        singleUsagePointKind;

      const boundLtpHref =
        (upPath ? usagePointLtpHrefs.get(upPath) : undefined) ??
        (upKey ? usagePointLtpHrefs.get(upKey) : undefined);
      const tzOffsetSeconds = boundLtpHref ? resolveLtpOffset(boundLtpHref) : null;

      streams.push({ readingType, readings, serviceKind, tzOffsetSeconds, meterKey });
    }
  });

  return {
    tzOffsetSeconds: docTzOffsetSeconds,
    streams,
    allReadings: readIntervalReadings(doc),
    firstMultiplier: espiNumber(doc, 'powerOfTenMultiplier') ?? 0,
    serviceKinds,
    readingTypes: allReadingTypes,
    readingTypeCount: allReadingTypes.length,
    distinctMultipliers
  };
}

interface NormalizedGreenButtonSeries {
  samples: Array<{ startSeconds: number; rawValue: number; duration: number | null }>;
  conflictingDuplicateCount: number;
  hasMixedDurations: boolean;
  deltaSeconds: number;
  spanMs: number;
  maxRaw: number;
}

/**
 * Deduplicates readings deterministically (keeping Math.max on duplicate timestamps so Atom entry
 * ordering never alters peak values), infers cadence via modal consecutive difference (never just
 * the first two points), and audits per-reading duration consistency.
 */
function normalizeGreenButtonReadings(
  readings: GreenButtonReading[],
  declaredIntervalLength?: number | null
): NormalizedGreenButtonSeries {
  const byStart = new Map<number, { rawValue: number; duration: number | null; conflicted: boolean }>();
  const positiveDurations = new Set<number>();

  readings.forEach(({ start, value, duration }) => {
    if (!Number.isFinite(start) || !Number.isFinite(value)) {
      return;
    }
    const validDuration = duration != null && Number.isFinite(duration) && duration > 0 ? Math.round(duration) : null;
    if (validDuration !== null) {
      positiveDurations.add(validDuration);
    }
    const existing = byStart.get(start);
    if (!existing) {
      byStart.set(start, { rawValue: value, duration: validDuration, conflicted: false });
      return;
    }
    if (existing.rawValue !== value) {
      existing.conflicted = true;
    }
    if (value > existing.rawValue) {
      existing.rawValue = value;
      if (validDuration !== null) {
        existing.duration = validDuration;
      }
    }
  });

  let conflictingDuplicateCount = 0;
  let maxRaw = Number.NEGATIVE_INFINITY;
  const samples: Array<{ startSeconds: number; rawValue: number; duration: number | null }> = [];
  byStart.forEach((entry, startSeconds) => {
    if (entry.conflicted) {
      conflictingDuplicateCount += 1;
    }
    if (entry.rawValue > maxRaw) {
      maxRaw = entry.rawValue;
    }
    samples.push({ startSeconds, rawValue: entry.rawValue, duration: entry.duration });
  });

  samples.sort((a, b) => a.startSeconds - b.startSeconds);

  const deltaSeconds = inferGreenButtonDeltaSeconds(samples, declaredIntervalLength);
  const spanMs =
    samples.length > 1 ? (samples[samples.length - 1].startSeconds - samples[0].startSeconds) * 1000 : 0;

  return {
    samples,
    conflictingDuplicateCount,
    hasMixedDurations: positiveDurations.size > 1,
    deltaSeconds,
    spanMs,
    maxRaw: Number.isFinite(maxRaw) ? maxRaw : 0
  };
}

function inferGreenButtonDeltaSeconds(
  sortedSamples: Array<{ startSeconds: number; duration: number | null }>,
  declaredIntervalLength?: number | null
): number {
  const positiveDiffs: number[] = [];
  const limit = Math.min(sortedSamples.length, MAX_GREEN_BUTTON_DELTA_SAMPLE + 1);
  for (let i = 1; i < limit; i += 1) {
    const diff = Math.round(sortedSamples[i].startSeconds - sortedSamples[i - 1].startSeconds);
    if (diff > 0) {
      positiveDiffs.push(diff);
    }
  }

  const modalDelta = positiveDiffs.length ? mode(positiveDiffs) : null;
  const declared =
    declaredIntervalLength != null && Number.isFinite(declaredIntervalLength) && declaredIntervalLength > 0
      ? Math.round(declaredIntervalLength)
      : null;

  if (declared !== null) {
    if (modalDelta === null) {
      return declared;
    }
    const matchesModal = Math.abs(modalDelta - declared) <= 60;
    const dividesModal = modalDelta > declared && modalDelta % declared === 0;
    if (matchesModal || dividesModal) {
      return declared;
    }
    return modalDelta;
  }

  if (modalDelta !== null) {
    return modalDelta;
  }

  const durations = sortedSamples
    .map((s) => s.duration)
    .filter((d): d is number => d !== null && d > 0);
  if (durations.length) {
    return mode(durations);
  }

  return 60 * 60;
}

interface SelectedGreenButtonStream {
  series: NormalizedGreenButtonSeries;
  multiplier: number;
  tzOffsetSeconds: number;
  selectedFromLinkedStream: boolean;
  warnings: string[];
}

// Feeds can mix commodities (electricity, gas, water), units (Wh, W, VArh, VAh, therms), and flow directions
// (delivered, net, solar export, cumulative registers). Only delivered real electrical energy in Watt-hours
// (ServiceCategory/kind 0, electric commodity, uom 72, kind 12, flowDirection 1, accumulationBehaviour 4)
// is eligible for Wh -> kWh -> Amps conversion. Eligible full-year streams are ranked first, then finest cadence,
// then completeness. Fallback to allReadings is restricted strictly to unlinked single-stream legacy exports.
function selectGreenButtonReadings(feed: GreenButtonFeed): SelectedGreenButtonStream {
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

    const deliveredStreams = whElectricStreams.filter(
      (stream) =>
        stream.readingType.flowDirection === ESPI_FLOW_FORWARD &&
        stream.readingType.accumulationBehaviour === ESPI_ACCUMULATION_DELTA_DATA
    );

    if (deliveredStreams.length > 0) {
      const evaluated = deliveredStreams.map((stream) => {
        const series = normalizeGreenButtonReadings(stream.readings, stream.readingType.intervalLength);
        const isSupportedCadence = series.deltaSeconds > 0 && series.deltaSeconds <= 60 * 60;
        const isFullYear =
          series.samples.length > 1 && series.spanMs >= MS_PER_YEAR - series.deltaSeconds * 1000;
        return {
          stream,
          series,
          isSupportedCadence,
          isEligible: isSupportedCadence && isFullYear
        };
      });

      evaluated.sort((a, b) => {
        if (a.isEligible !== b.isEligible) return a.isEligible ? -1 : 1;
        if (a.isSupportedCadence !== b.isSupportedCadence) return a.isSupportedCadence ? -1 : 1;
        if (a.series.deltaSeconds !== b.series.deltaSeconds) return a.series.deltaSeconds - b.series.deltaSeconds;
        if (a.series.samples.length !== b.series.samples.length) {
          return b.series.samples.length - a.series.samples.length;
        }
        if (a.series.maxRaw !== b.series.maxRaw) return b.series.maxRaw - a.series.maxRaw;
        return (a.stream.meterKey ?? '').localeCompare(b.stream.meterKey ?? '');
      });

      const winner = evaluated[0];
      const warnings: string[] = [];
      const sameTierEligible = evaluated.filter(
        (candidate) => candidate.isEligible && candidate.series.deltaSeconds === winner.series.deltaSeconds
      );
      if (sameTierEligible.length > 1) {
        warnings.push(
          `Multiple eligible electricity streams (${sameTierEligible.length}) were found in this Green Button XML; the most complete stream was selected automatically.`
        );
      }

      return {
        series: winner.series,
        multiplier: winner.stream.readingType.powerOfTenMultiplier ?? 0,
        tzOffsetSeconds: winner.stream.tzOffsetSeconds ?? feed.tzOffsetSeconds,
        selectedFromLinkedStream: true,
        warnings
      };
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

  let legacyIntervalLength: number | null = null;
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
    legacyIntervalLength = single.intervalLength;
  } else if (readingTypeCount > 1 || distinctMultipliers.length > 1) {
    throw new Error(
      'Uploaded Green Button XML contains multiple or conflicting ReadingType definitions without valid stream links and cannot be safely combined.'
    );
  }

  return {
    series: normalizeGreenButtonReadings(feed.allReadings, legacyIntervalLength),
    multiplier: feed.firstMultiplier,
    tzOffsetSeconds: feed.tzOffsetSeconds,
    selectedFromLinkedStream: false,
    warnings: []
  };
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

function formatUtcIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildInsufficientCoverageError(spanMs: number, intervalMs: number): Error {
  const coveredMs = Math.max(0, spanMs + intervalMs);
  const missingMs = Math.max(1, MS_PER_YEAR - coveredMs);
  const coveredDays = Math.max(0, Math.floor(coveredMs / MS_PER_DAY));
  const missingDays = Math.max(1, Math.ceil(missingMs / MS_PER_DAY));
  const missingUnit = missingDays === 1 ? 'day' : 'days';
  const coveredUnit = coveredDays === 1 ? 'day' : 'days';
  return new Error(
    `Not enough data for analysis. At least one year of data is required (about ${missingDays} ${missingUnit} missing; ${coveredDays} ${coveredUnit} provided).`
  );
}

/**
 * Warns when the final reading in a dataset is older than 12 months (365 days) relative to `now`.
 * Does NOT block analysis or navigation to Results so historical/case-study files remain usable.
 */
export function buildStaleDataWarning(coverageEnd: Date, now: Date = new Date()): string | undefined {
  if (now.getTime() - coverageEnd.getTime() > MS_PER_YEAR) {
    const lastDate = formatUtcIsoDate(coverageEnd);
    return `Historical data may be outdated: the latest reading is from ${lastDate} (more than 12 months ago). Calculations are supposed to use the latest year of utility data; confirm acceptance with the AHJ.`;
  }
  return undefined;
}

export function parseGreenButtonXml(text: string): CsvPreview {
  return buildGreenButtonPreview(readGreenButtonFeed(parseXml(text)));
}

export function buildGreenButtonPreview(feed: GreenButtonFeed): CsvPreview {
  if (!feed.allReadings.length) {
    throw new Error('No valid data found in the XML file.');
  }

  const selected = selectGreenButtonReadings(feed);
  const { series, multiplier, tzOffsetSeconds, selectedFromLinkedStream } = selected;
  const { samples, deltaSeconds, spanMs, conflictingDuplicateCount, hasMixedDurations } = series;

  if (!samples.length) {
    throw new Error('No valid data found in the XML file.');
  }

  if (deltaSeconds > 60 * 60) {
    throw new Error(`Data timestep is larger than 1 hour: ${Math.round(deltaSeconds / 60)} minutes.`);
  }

  // Same tolerance as enforceYearWindow: a full year of intervals spans one interval less than 365 days.
  if (spanMs < MS_PER_YEAR - deltaSeconds * 1000) {
    throw buildInsufficientCoverageError(spanMs, deltaSeconds * 1000);
  }

  // Properly selected linked deltaData streams never drop rows via isLocalHourStart.
  // Only legacy unlinked allReadings fallbacks apply local-hour filtering (guarded against emptying >50% of rows).
  let filteredSamples = samples;
  if (!selectedFromLinkedStream && deltaSeconds === 60 * 60) {
    const isLocalHourStart = (startSeconds: number) =>
      (((startSeconds + tzOffsetSeconds) % 3600) + 3600) % 3600 === 0;
    const aligned = samples.filter((sample) => isLocalHourStart(sample.startSeconds));
    if (aligned.length >= samples.length * 0.5) {
      filteredSamples = aligned;
    }
  }

  const warnings: string[] = [...selected.warnings];
  if (conflictingDuplicateCount > 0) {
    const label = conflictingDuplicateCount === 1 ? 'duplicate timestamp' : 'duplicate timestamps';
    warnings.push(
      `Resolved ${conflictingDuplicateCount} ${label} with conflicting values by keeping the highest reading.`
    );
  }
  if (hasMixedDurations) {
    warnings.push(
      'Mixed interval durations were detected within the selected Green Button stream; verify cadence and readings carefully.'
    );
  }

  const { scaleFactor, warning: microKwhWarning } = resolveWhToKwhScaleFactor(
    multiplier,
    filteredSamples.length ? filteredSamples : samples,
    deltaSeconds
  );
  if (microKwhWarning) {
    warnings.push(microKwhWarning);
  }

  const rows = filteredSamples.map((entry) => {
    const kwh = entry.rawValue * scaleFactor;
    const amps = (kwh / (deltaSeconds / 3600) * 1000) / 240;
    return {
      timestamp: new Date(entry.startSeconds * 1000).toISOString(),
      energy_kwh: kwh.toFixed(4),
      amps: amps.toFixed(2)
    };
  });

  if (warnings.length) {
    return { columns: ['timestamp', 'energy_kwh', 'amps'], rows, warning: warnings[0], warnings };
  }
  return { columns: ['timestamp', 'energy_kwh', 'amps'], rows };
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
  warnings?: string[];
  discardedRowCount?: number;
}

export function mapRecords(preview: CsvPreview, mapping: ColumnMapping): MappingResult {
  const dateOrder = detectSlashDateOrder(preview.rows.map((row) => row[mapping.timeColumn]));
  const raw: Array<{ timestamp: Date; value: number }> = [];
  let discardedRowCount = preview.discardedRowCount ?? 0;

  preview.rows.forEach((row: Record<string, string | undefined>) => {
    const timestampRaw = row[mapping.timeColumn];
    const valueRaw = row[mapping.valueColumn];

    if (!timestampRaw || !valueRaw) {
      discardedRowCount += 1;
      return;
    }

    const timestamp = parseTimestampString(timestampRaw, dateOrder);
    const value = parseNumericValue(valueRaw);
    if (!timestamp || value === null) {
      discardedRowCount += 1;
      return;
    }

    raw.push({ timestamp, value });
  });

  raw.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

  // Merge duplicate timestamps deterministically via Math.max (consistent with Green Button XML and NS Power SMOC).
  const deduped: Array<{ timestamp: Date; value: number }> = [];
  let conflictingDuplicateCount = 0;
  let lastConflicted = false;
  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i];
    const last = deduped[deduped.length - 1];
    if (last && last.timestamp.getTime() === entry.timestamp.getTime()) {
      if (last.value !== entry.value && !lastConflicted) {
        conflictingDuplicateCount += 1;
        lastConflicted = true;
      }
      if (entry.value > last.value) {
        last.value = entry.value;
      }
    } else {
      deduped.push({ timestamp: entry.timestamp, value: entry.value });
      lastConflicted = false;
    }
  }

  const cadenceMinutes = inferCadenceMinutes(deduped.map((row) => row.timestamp));

  const records = deduped.map((row) =>
    toIntervalDatum(row.timestamp, row.value, mapping.unit, mapping.voltage, cadenceMinutes)
  );

  const trimmed = enforceYearWindow(records);
  const maxAmps = maxDatumAmps(trimmed);
  const coverageStart = trimmed[0].timestamp;
  const coverageEnd = trimmed[trimmed.length - 1].timestamp;

  const extraWarnings: Array<string | undefined> = [buildStaleDataWarning(coverageEnd)];
  if (conflictingDuplicateCount > 0) {
    const label = conflictingDuplicateCount === 1 ? 'duplicate timestamp' : 'duplicate timestamps';
    extraWarnings.push(
      `Resolved ${conflictingDuplicateCount} ${label} with conflicting values by keeping the highest reading.`
    );
  }
  const totalInputRows = preview.rows.length + (preview.discardedRowCount ?? 0);
  if (discardedRowCount > 0 && totalInputRows > 0 && discardedRowCount / totalInputRows >= 0.01) {
    extraWarnings.push(
      `Skipped ${discardedRowCount.toLocaleString()} rows with invalid timestamps or non-numeric readings during import.`
    );
  }

  const warnings = collectUniqueWarnings(preview.warnings ?? (preview.warning ? [preview.warning] : []), extraWarnings);

  return {
    data: trimmed,
    cadenceMinutes,
    unit: mapping.unit,
    coverageStart,
    coverageEnd,
    maxAmps,
    ...(discardedRowCount > 0 ? { discardedRowCount } : {}),
    ...(warnings.length ? { warnings } : {})
  };
}

function collectUniqueWarnings(...lists: Array<Array<string | undefined> | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  lists.forEach((list) => {
    list?.forEach((item) => {
      if (item && !seen.has(item)) {
        seen.add(item);
        out.push(item);
      }
    });
  });
  return out;
}

export async function parseNsPowerSmocExcel(buffer: ArrayBuffer): Promise<MappingResult> {
  const xlsx = await loadXlsx();
  // Keep cellDates: false so Excel serial numbers are decoded explicitly via Date.UTC without browser-timezone drift.
  const workbook = xlsx.read(buffer, { type: 'array', cellDates: false });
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
  const columnIndexes = resolveNsPowerColumns(columns, dataRows, xlsx);
  const dateOrder = detectSlashDateOrder(
    dataRows.slice(0, 500).map((row) => (Array.isArray(row) ? row[columnIndexes.timestamp] : undefined))
  );
  const { limitedRows, warning } = limitExcelRows(dataRows, columnIndexes.timestamp, xlsx, dateOrder);

  const series = mapNsPowerRows(columns, limitedRows, xlsx, dateOrder);
  return finalizeNsPowerSeries(series.records, series.cadenceMinutes, warning ? [warning] : undefined);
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
  xlsx: SheetDataModule | undefined,
  dateOrderOverride?: SlashDateOrder
): { records: IntervalDatum[]; cadenceMinutes: number } {
  const columnIndexes = resolveNsPowerColumns(columns, rows, xlsx);
  const dateOrder =
    dateOrderOverride ??
    detectSlashDateOrder(
      rows.slice(0, 500).map((row) => (Array.isArray(row) ? row[columnIndexes.timestamp] : undefined))
    );
  const series: Array<{ timestamp: Date; amps: number }> = [];

  rows.forEach((row) => {
    if (!Array.isArray(row) || !row.length) {
      return;
    }
    const timestamp = parseTimestampValue(row[columnIndexes.timestamp], xlsx, dateOrder);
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

function finalizeNsPowerSeries(
  records: IntervalDatum[],
  cadenceMinutes: number,
  extraWarnings?: string[]
): MappingResult {
  const trimmed = enforceYearWindow(records);
  const maxAmps = maxDatumAmps(trimmed);
  const coverageStart = trimmed[0].timestamp;
  const coverageEnd = trimmed[trimmed.length - 1].timestamp;
  const warnings = collectUniqueWarnings(extraWarnings, [buildStaleDataWarning(coverageEnd)]);

  return {
    data: trimmed,
    cadenceMinutes,
    unit: 'Amps',
    coverageStart,
    coverageEnd,
    maxAmps,
    ...(warnings.length ? { warnings } : {})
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
    throw buildInsufficientCoverageError(endMs - startMs, intervalMs);
  }
  const cutoff = endMs - MS_PER_YEAR;
  const trimmed = records.filter((record) => record.timestamp.getTime() >= cutoff);
  if (!trimmed.length) {
    throw new Error('No recent data points were found in the last year.');
  }
  const trimmedSpan = trimmed[trimmed.length - 1].timestamp.getTime() - trimmed[0].timestamp.getTime();
  if (trimmedSpan < MS_PER_YEAR - intervalMs) {
    throw buildInsufficientCoverageError(trimmedSpan, intervalMs);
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
