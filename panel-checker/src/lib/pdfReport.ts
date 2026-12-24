import {
  formatIsoDateUtc,
  type ChartPoint,
  type EngineeringReportModel,
  type LoadTableRow,
  type ReportLanguage
} from './reportModel';
import { hasBidirectionalIndicator } from './parse';
import { formatAmps } from './units';

const PAGE_WIDTH = 612; // US Letter 8.5 in @ 72 dpi
const PAGE_HEIGHT = 792; // US Letter 11 in @ 72 dpi
const MARGIN_X = 36;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2; // 540 pt
const FOOTER_TOP_Y = 758;
const MAX_BODY_Y = 746;

type FontKey = 'F1' | 'F2' | 'F3';
type Rgb = [number, number, number];

// Restrained LEEP SPARK brand palette (grayscale-safe high contrast).
const COLOR_NAVY: Rgb = [0.059, 0.161, 0.255]; // #0F2941
const COLOR_GOLD: Rgb = [1.0, 0.788, 0.2]; // #FFC933
const COLOR_BRAND_BLUE: Rgb = [0.122, 0.42, 0.769]; // #1f6bc4
const COLOR_TEXT: Rgb = [0.09, 0.13, 0.19]; // #172130
const COLOR_MUTED: Rgb = [0.35, 0.42, 0.5]; // #596B80
const COLOR_BORDER: Rgb = [0.76, 0.81, 0.86]; // #C2CFDB
const COLOR_RULE_LIGHT: Rgb = [0.87, 0.9, 0.93]; // #DEE6ED
const COLOR_FILL_SUBTLE: Rgb = [0.965, 0.975, 0.985]; // #F6F9FB
const COLOR_FILL_HEADER: Rgb = [0.93, 0.95, 0.97]; // #EDF2F7
const COLOR_FIELD_BG: Rgb = [0.98, 0.988, 0.996]; // #FAFDFE
const COLOR_FIELD_BORDER: Rgb = [0.64, 0.71, 0.79]; // #A3B5C9
const COLOR_ALERT: Rgb = [0.62, 0.13, 0.15]; // #9E2126 (prints dark in grayscale)
const COLOR_WHITE: Rgb = [1, 1, 1];

const encoder = new TextEncoder();

const winAnsiSpecials: Record<string, number> = {
  '€': 0x80,
  '‚': 0x82,
  '„': 0x84,
  '…': 0x85,
  'ˆ': 0x88,
  'Œ': 0x8c,
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  '•': 0x95,
  '–': 0x96,
  '—': 0x97,
  '˜': 0x98,
  '™': 0x99,
  'œ': 0x9c,
  'Ÿ': 0x9f
};

/** Encodes text as a WinAnsi PDF literal string body for standard Type 1 Helvetica fonts. */
export function escapePdfWinAnsi(text: string): string {
  let result = '';
  for (const char of text) {
    if (char === '\\' || char === '(' || char === ')') {
      result += `\\${char}`;
      continue;
    }
    const code = char.codePointAt(0) ?? 0x3f;
    if (code >= 0x20 && code < 0x7f) {
      result += char;
      continue;
    }
    const winAnsi = code >= 0xa0 && code <= 0xff ? code : winAnsiSpecials[char];
    result += winAnsi === undefined ? '?' : `\\${winAnsi.toString(8).padStart(3, '0')}`;
  }
  return result;
}

/**
 * Encodes an ISO 32000-1 PDF Text String for AcroForm /V, /DV, /TU, and /Opt entries.
 * Pure printable ASCII uses literal strings; any non-ASCII text uses unambiguous UTF-16BE with BOM (<FEFF...>).
 */
export function encodePdfTextString(text: string): string {
  let isPureAscii = true;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code > 0x7e) {
      isPureAscii = false;
      break;
    }
  }
  if (isPureAscii) {
    const escaped = text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    return `(${escaped})`;
  }
  let hex = 'FEFF';
  for (let i = 0; i < text.length; i += 1) {
    hex += text.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  }
  return `<${hex}>`;
}

// Helvetica AFM character width ratios (em units / 1000) for accurate text wrapping and alignment.
function charWidthRatio(ch: string): number {
  if (ch === ' ') return 0.278;
  if ('ilIjtfr.,;:!|\'`‘’'.includes(ch)) return 0.278;
  if ('()[]{}1-–'.includes(ch)) return 0.34;
  if ('sckvxyzaceonrughbdpq023456789éèêëàâçîïôùûü°±×'.includes(ch)) return 0.556;
  if ('mwMWŒœ%—'.includes(ch)) return 0.84;
  if (ch >= 'A' && ch <= 'Z') return 0.69;
  if ('ÉÈÊËÀÂÇÎÏÔÙÛÜ'.includes(ch)) return 0.69;
  return 0.56;
}

function measureText(text: string, size: number, font: FontKey = 'F1'): number {
  const boldFactor = font === 'F2' ? 1.055 : 1.0;
  let total = 0;
  for (const ch of text) {
    total += charWidthRatio(ch);
  }
  return total * size * boldFactor;
}

function truncateText(text: string, maxWidth: number, size: number, font: FontKey = 'F1'): string {
  if (measureText(text, size, font) <= maxWidth) return text;
  const ellipsis = '…';
  let result = text;
  while (result.length > 1 && measureText(`${result}${ellipsis}`, size, font) > maxWidth) {
    result = result.slice(0, -1);
  }
  return `${result.trimEnd()}${ellipsis}`;
}

function wrapText(text: string, maxWidth: number, size: number, font: FontKey = 'F1', maxLines?: number): string[] {
  const paragraphs = text.replace(/\r\n?/g, '\n').split('\n');
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (!words.length) {
      if (lines.length) lines.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureText(candidate, size, font) <= maxWidth) {
        current = candidate;
      } else {
        if (current) {
          lines.push(current);
          current = word;
        } else {
          lines.push(truncateText(word, maxWidth, size, font));
          current = '';
        }
      }
    }
    if (current) lines.push(current);
  }

  if (maxLines && lines.length > maxLines) {
    const clipped = lines.slice(0, maxLines);
    clipped[maxLines - 1] = truncateText(clipped[maxLines - 1], maxWidth, size, font);
    return clipped;
  }
  return lines;
}

function fmt(n: number): string {
  return Number.isInteger(n) ? n.toString() : n.toFixed(2).replace(/\.?0+$/, '');
}

function pdfY(topY: number): number {
  return PAGE_HEIGHT - topY;
}

function rgbFill(c: Rgb): string {
  return `${fmt(c[0])} ${fmt(c[1])} ${fmt(c[2])} rg`;
}

function rgbStroke(c: Rgb): string {
  return `${fmt(c[0])} ${fmt(c[1])} ${fmt(c[2])} RG`;
}

interface AcroFieldSpec {
  name: string;
  fieldType: 'Tx' | 'Ch';
  tooltip: string;
  value: string;
  defaultValue: string;
  x: number;
  topY: number;
  width: number;
  height: number;
  multiline?: boolean;
  fontSize?: number;
  options?: string[];
  pageIndex: number;
}

class PageCanvas {
  readonly commands: string[] = [];

  rect(
    x: number,
    topY: number,
    w: number,
    h: number,
    opts?: { fill?: Rgb; stroke?: Rgb; lineWidth?: number }
  ) {
    const y = pdfY(topY + h);
    this.commands.push('q');
    if (opts?.fill) this.commands.push(rgbFill(opts.fill));
    if (opts?.stroke) this.commands.push(rgbStroke(opts.stroke));
    if (opts?.lineWidth !== undefined) this.commands.push(`${fmt(opts.lineWidth)} w`);
    this.commands.push(`${fmt(x)} ${fmt(y)} ${fmt(w)} ${fmt(h)} re`);
    if (opts?.fill && opts?.stroke) this.commands.push('B');
    else if (opts?.fill) this.commands.push('f');
    else this.commands.push('S');
    this.commands.push('Q');
  }

  line(
    x1: number,
    topY1: number,
    x2: number,
    topY2: number,
    opts?: { stroke?: Rgb; lineWidth?: number; dash?: string }
  ) {
    this.commands.push('q');
    this.commands.push(rgbStroke(opts?.stroke ?? COLOR_BORDER));
    this.commands.push(`${fmt(opts?.lineWidth ?? 0.6)} w`);
    if (opts?.dash) this.commands.push(`[${opts.dash}] 0 d`);
    this.commands.push(`${fmt(x1)} ${fmt(pdfY(topY1))} m ${fmt(x2)} ${fmt(pdfY(topY2))} l S`);
    this.commands.push('Q');
  }

  polyline(
    points: Array<[number, number]>,
    opts?: { stroke?: Rgb; lineWidth?: number; lineJoin?: number; lineCap?: number }
  ) {
    if (points.length < 2) return;
    this.commands.push('q');
    this.commands.push(rgbStroke(opts?.stroke ?? COLOR_BRAND_BLUE));
    this.commands.push(`${fmt(opts?.lineWidth ?? 0.75)} w`);
    if (opts?.lineJoin !== undefined) this.commands.push(`${opts.lineJoin} j`);
    if (opts?.lineCap !== undefined) this.commands.push(`${opts.lineCap} J`);
    const [first, ...rest] = points;
    this.commands.push(`${fmt(first[0])} ${fmt(pdfY(first[1]))} m`);
    for (const [px, py] of rest) {
      this.commands.push(`${fmt(px)} ${fmt(pdfY(py))} l`);
    }
    this.commands.push('S');
    this.commands.push('Q');
  }

  polygon(points: Array<[number, number]>, fill: Rgb) {
    if (points.length < 3) return;
    this.commands.push('q');
    this.commands.push(rgbFill(fill));
    const [first, ...rest] = points;
    this.commands.push(`${fmt(first[0])} ${fmt(pdfY(first[1]))} m`);
    for (const [px, py] of rest) {
      this.commands.push(`${fmt(px)} ${fmt(pdfY(py))} l`);
    }
    this.commands.push('h f');
    this.commands.push('Q');
  }

  circle(cx: number, topCy: number, r: number, opts: { fill?: Rgb; stroke?: Rgb; lineWidth?: number }) {
    const cy = pdfY(topCy);
    const k = 0.5522847498 * r;
    this.commands.push('q');
    if (opts.fill) this.commands.push(rgbFill(opts.fill));
    if (opts.stroke) this.commands.push(rgbStroke(opts.stroke));
    if (opts.lineWidth !== undefined) this.commands.push(`${fmt(opts.lineWidth)} w`);
    this.commands.push(
      `${fmt(cx + r)} ${fmt(cy)} m`,
      `${fmt(cx + r)} ${fmt(cy + k)} ${fmt(cx + k)} ${fmt(cy + r)} ${fmt(cx)} ${fmt(cy + r)} c`,
      `${fmt(cx - k)} ${fmt(cy + r)} ${fmt(cx - r)} ${fmt(cy + k)} ${fmt(cx - r)} ${fmt(cy)} c`,
      `${fmt(cx - r)} ${fmt(cy - k)} ${fmt(cx - k)} ${fmt(cy - r)} ${fmt(cx)} ${fmt(cy - r)} c`,
      `${fmt(cx + k)} ${fmt(cy - r)} ${fmt(cx + r)} ${fmt(cy - k)} ${fmt(cx + r)} ${fmt(cy)} c`
    );
    if (opts.fill && opts.stroke) this.commands.push('B');
    else if (opts.fill) this.commands.push('f');
    else this.commands.push('S');
    this.commands.push('Q');
  }

  text(
    text: string,
    x: number,
    baselineTopY: number,
    opts?: {
      size?: number;
      font?: FontKey;
      color?: Rgb;
      align?: 'left' | 'right' | 'center';
      maxWidth?: number;
    }
  ) {
    const size = opts?.size ?? 8.5;
    const font = opts?.font ?? 'F1';
    const color = opts?.color ?? COLOR_TEXT;
    const rendered = opts?.maxWidth ? truncateText(text, opts.maxWidth, size, font) : text;
    let drawX = x;
    if (opts?.align === 'right') {
      drawX = x - measureText(rendered, size, font);
    } else if (opts?.align === 'center') {
      drawX = x - measureText(rendered, size, font) / 2;
    }
    this.commands.push(
      'q',
      rgbFill(color),
      'BT',
      `/${font} ${fmt(size)} Tf`,
      `${fmt(drawX)} ${fmt(pdfY(baselineTopY))} Td`,
      `(${escapePdfWinAnsi(rendered)}) Tj`,
      'ET',
      'Q'
    );
  }

  wrappedText(
    text: string,
    x: number,
    firstBaselineTopY: number,
    maxWidth: number,
    opts?: { size?: number; font?: FontKey; color?: Rgb; lineHeight?: number; maxLines?: number }
  ): number {
    const size = opts?.size ?? 8;
    const font = opts?.font ?? 'F1';
    const lineHeight = opts?.lineHeight ?? size * 1.32;
    const lines = wrapText(text, maxWidth, size, font, opts?.maxLines);
    lines.forEach((line, index) => {
      if (line) {
        this.text(line, x, firstBaselineTopY + index * lineHeight, {
          size,
          font,
          color: opts?.color ?? COLOR_TEXT
        });
      }
    });
    return firstBaselineTopY + Math.max(1, lines.length) * lineHeight;
  }

  sectionHeading(title: string, topY: number, rightTag?: string): number {
    this.line(MARGIN_X, topY, MARGIN_X + CONTENT_WIDTH, topY, { stroke: COLOR_NAVY, lineWidth: 1.0 });
    this.text(title.toUpperCase(), MARGIN_X, topY + 11, { size: 8.2, font: 'F2', color: COLOR_NAVY });
    if (rightTag) {
      this.text(rightTag, MARGIN_X + CONTENT_WIDTH, topY + 11, {
        size: 7.0,
        font: 'F3',
        color: COLOR_MUTED,
        align: 'right'
      });
    }
    return topY + 16;
  }

  /** Draws the crisp vector SPARK waveform and peak star mark from public/spark-logo.svg. */
  drawSparkMark(x: number, topY: number, w: number, h: number) {
    const sx = (vx: number) => x + ((vx - 40) / 550) * w;
    const sy = (vy: number) => topY + ((vy - 45) / 140) * h;
    const wave: Array<[number, number]> = [
      [50, 150],
      [150, 150],
      [190, 130],
      [230, 170],
      [280, 90],
      [340, 170],
      [410, 120],
      [480, 160],
      [580, 160]
    ].map(([px, py]) => [sx(px), sy(py)]);
    this.polyline(wave, { stroke: COLOR_NAVY, lineWidth: 1.4, lineCap: 1, lineJoin: 1 });

    const star: Array<[number, number]> = [
      [300, 56],
      [306, 75],
      [326, 75],
      [310, 87],
      [316, 106],
      [300, 95],
      [284, 106],
      [290, 87],
      [274, 75],
      [294, 75]
    ].map(([px, py]) => [sx(px), sy(py)]);
    this.polygon(star, COLOR_GOLD);
  }
}

interface PdfLabels {
  docTitle: string;
  docSubtitle: string;
  evidenceTitle: string;
  continuationTitle: string;
  reportDate: string;
  jurisdiction: string;
  authority: string;
  adoptedCode: string;
  statusVerified: string;
  statusFallback: string;
  sec1Title: string;
  sec1Tag: string;
  siteAddress: string;
  permitRef: string;
  siteContact: string;
  workDescription: string;
  utilityName: string;
  utilityOther: string;
  sec2Title: string;
  sec2Tag: string;
  regWordingLabel: string;
  lockNote: string;
  sec3Title: string;
  sec3Tag: string;
  colExistingService: string;
  colHistoricalDemand: string;
  colEvaluatedCapacity: string;
  serviceRating: string;
  mainBreaker: string;
  limitingRating: string;
  voltage: string;
  breakerLoading: string;
  dataMode: string;
  modeFile: string;
  modeSmoc: string;
  modeManual: string;
  observedPeak: string;
  adjustmentFactor: string;
  adjustedExisting: string;
  evaluatedCapacity: string;
  totalAugmented: string;
  availableMargin: string;
  utilization: string;
  customTag: string;
  defaultTag: string;
  sec4Title: string;
  sec4Tag: string;
  sec4ContTag: string;
  colContribution: string;
  colDemandFactor: string;
  colKw: string;
  colAmps: string;
  colNotes: string;
  noProposedLoads: string;
  totalRowLabel: string;
  continuedNotice: string;
  sec5Title: string;
  sec5Tag: string;
  verificationsHeading: string;
  sec6Title: string;
  sec6Tag: string;
  adminNotes: string;
  preparerName: string;
  preparerOrg: string;
  preparerRole: string;
  preparerRoleOther: string;
  preparerDate: string;
  preparerSignature: string;
  sec7Title: string;
  sec7Tag: string;
  dataSourceLabel: string;
  dateRange: string;
  coverage: string;
  cadence: string;
  originalUnits: string;
  maxObserved: string;
  peakEventTime: string;
  p95Demand: string;
  carriedToPage1: string;
  daysUnit: string;
  intervalsUnit: string;
  minuteUnit: string;
  sec8Title: string;
  sec8Tag: string;
  sec9Title: string;
  sec9Tag: string;
  legendObserved: string;
  legendPeak: string;
  legendAdjusted: string;
  legendCapacity: string;
  yAxisAmps: string;
  manualChartTitle: string;
  manualChartBody: string;
  sec10Title: string;
  sec10Body: string;
  footerLeft: string;
  footerCenter: string;
  pageOf: (p: number, n: number) => string;
  months: string[];
  notApplicable: string;
}

const PDF_LABELS: Record<ReportLanguage, PdfLabels> = {
  en: {
    docTitle: 'LEEP SPARK — Electrical Service Load Calculation',
    docSubtitle: 'Residential Existing Service Evaluation Using Historical Metered Demand',
    evidenceTitle: 'Historical Demand Evidence & Metering Summary',
    continuationTitle: 'Augmented Load Calculation — Continuation',
    reportDate: 'Report Date',
    jurisdiction: 'Jurisdiction',
    authority: 'Authority Having Jurisdiction (AHJ)',
    adoptedCode: 'Applicable Code / Status',
    statusVerified: 'Verified bulletin',
    statusFallback: 'General CEC fallback — verify with AHJ',
    sec1Title: '1. Project, Site & Permit Information',
    sec1Tag: 'Fillable administrative fields',
    siteAddress: 'Project / Site Address',
    permitRef: 'Permit Ref. (if applicable)',
    siteContact: 'Site Owner / Contact',
    workDescription: 'Description of Proposed Work',
    utilityName: 'Electrical Utility / LDC',
    utilityOther: 'If Other (specify)',
    sec2Title: '2. Jurisdiction, Methodology & Regulatory References',
    sec2Tag: 'Jurisdiction locked · Compatible wording selectable',
    regWordingLabel: 'Applicable Regulatory Reference / Wording (compatible with calculation performed):',
    lockNote:
      'Jurisdiction and calculation parameters are locked. To change jurisdiction or assumptions, recalculate and re-export in LEEP SPARK.',
    sec3Title: '3. Existing Electrical Service, Historical Demand & Evaluated Capacity',
    sec3Tag: 'Locked calculation summary',
    colExistingService: 'Existing Electrical Service',
    colHistoricalDemand: 'Historical Demand & Factors',
    colEvaluatedCapacity: 'Evaluated Capacity & Margin',
    serviceRating: 'Service Rating',
    mainBreaker: 'Main Breaker Rating',
    limitingRating: 'Limiting Service / Breaker',
    voltage: 'System Voltage',
    breakerLoading: 'Breaker Loading',
    dataMode: 'Data Mode',
    modeFile: '12-Mo Interval Data',
    modeSmoc: 'NS Power SMOC XLSX',
    modeManual: 'Manual Peak (Unverified)',
    observedPeak: 'Max Observed Demand',
    adjustmentFactor: 'Historical Adjustment',
    adjustedExisting: 'Adjusted Existing Demand',
    evaluatedCapacity: 'Evaluated Service Capacity',
    totalAugmented: 'Total Augmented Demand',
    availableMargin: 'Calculated Margin',
    utilization: 'Capacity Utilization',
    customTag: 'custom',
    defaultTag: 'default',
    sec4Title: '4. Augmented Load Calculation Schedule',
    sec4Tag: 'Locked calculation table',
    sec4ContTag: 'Continued from Page 1 (locked)',
    colContribution: 'Service Load Contribution',
    colDemandFactor: 'Demand Factor',
    colKw: 'Load (kW)',
    colAmps: 'Load (A)',
    colNotes: 'Basis / Code Notes',
    noProposedLoads: 'No proposed additional loads entered in this calculation.',
    totalRowLabel: 'Total Augmented Service Demand',
    continuedNotice: 'Load schedule continues on next page…',
    sec5Title: '5. Calculation Conclusion & Required Verifications',
    sec5Tag: 'Locked evaluation',
    verificationsHeading: 'Required Verifications Before Permit Approval / Installation:',
    sec6Title: '6. Administrative Notes & Preparer Sign-Off',
    sec6Tag: 'Fillable form fields',
    adminNotes: 'Administrative / Permit Notes',
    preparerName: 'Preparer Name',
    preparerOrg: 'Organization / Company',
    preparerRole: 'Role / Qualification',
    preparerRoleOther: 'If Other (specify)',
    preparerDate: 'Date',
    preparerSignature: 'Signature (type or sign after printing)',
    sec7Title: '7. Historical Metering Data Summary',
    sec7Tag: 'Source note editable · Evidence values locked',
    dataSourceLabel: 'Historical Data Source Description (administrative note):',
    dateRange: 'Actual Date Range',
    coverage: 'Data Coverage & Completeness',
    cadence: 'Recording Interval (Cadence)',
    originalUnits: 'Original Units & Nominal Voltage',
    maxObserved: 'Maximum Observed Demand',
    peakEventTime: 'Peak Event Date & Time',
    p95Demand: '95th Percentile Demand',
    carriedToPage1: 'Adjusted Demand Carried to Page 1',
    daysUnit: 'days',
    intervalsUnit: 'intervals',
    minuteUnit: 'min',
    sec8Title: '8. Data-Quality Limitations & Notices',
    sec8Tag: 'Locked automated audit',
    sec9Title: '9. Historical Demand Profile (Print-Optimized Vector Chart)',
    sec9Tag: 'Locked evidence graphic',
    legendObserved: 'Observed demand (A)',
    legendPeak: 'Peak event',
    legendAdjusted: 'Adjusted existing',
    legendCapacity: 'Evaluated capacity',
    yAxisAmps: 'Demand (A)',
    manualChartTitle: 'Historical Demand Profile Unavailable — Manual Peak Entry Mode',
    manualChartBody:
      'No 12-month interval data file was uploaded for this calculation. Attach the utility interval consumption report, bill history, or metering log documenting the entered peak value when submitting to the Authority Having Jurisdiction.',
    sec10Title: '10. Evidence Integrity & Calculation Lock Notice',
    sec10Body:
      'All numerical calculations, load schedules, historical metering statistics, and the demand profile chart in this report are locked outputs generated locally in the browser by CanmetENERGY-Ottawa’s LEEP SPARK Tool (no data is transmitted to external servers; no PDF scripts or XFA are used). Only administrative metadata, compatible regulatory wording, and preparer sign-off fields are editable.',
    footerLeft: 'LEEP SPARK Tool · CanmetENERGY-Ottawa (NRCan) · Local client-side calculation',
    footerCenter: 'Calculation worksheet — confirm with AHJ',
    pageOf: (p, n) => `Page ${p} of ${n}`,
    months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    notApplicable: 'n/a'
  },
  fr: {
    docTitle: 'LEEP SPARK — Calcul de charge du service électrique',
    docSubtitle: 'Évaluation d’un service résidentiel existant selon la demande historique mesurée',
    evidenceTitle: 'Preuves de demande historique et sommaire de mesurage',
    continuationTitle: 'Tableau de calcul de charge augmentée — Suite',
    reportDate: 'Date du rapport',
    jurisdiction: 'Compétence',
    authority: 'Autorité compétente (AC)',
    adoptedCode: 'Code applicable / Statut',
    statusVerified: 'Bulletin vérifié',
    statusFallback: 'Repli CCÉ général — confirmer auprès de l’AC',
    sec1Title: '1. Renseignements sur le projet, le site et le permis',
    sec1Tag: 'Champs administratifs remplissables',
    siteAddress: 'Adresse du projet / du site',
    permitRef: 'Réf. de permis (facultatif)',
    siteContact: 'Propriétaire / contact du site',
    workDescription: 'Description des travaux proposés',
    utilityName: 'Service public d’électricité / distributeur',
    utilityOther: 'Si autre (préciser)',
    sec2Title: '2. Compétence, méthodologie et références réglementaires',
    sec2Tag: 'Compétence verrouillée · Formulation compatible sélectionnable',
    regWordingLabel: 'Référence réglementaire / formulation applicable (compatible avec le calcul effectué) :',
    lockNote:
      'La compétence et les paramètres de calcul sont verrouillés. Pour modifier la compétence ou les hypothèses, recalculez dans LEEP SPARK.',
    sec3Title: '3. Service électrique existant, demande historique et capacité évaluée',
    sec3Tag: 'Sommaire de calcul verrouillé',
    colExistingService: 'Service électrique existant',
    colHistoricalDemand: 'Demande historique et facteurs',
    colEvaluatedCapacity: 'Capacité évaluée et marge',
    serviceRating: 'Calibre du service',
    mainBreaker: 'Disjoncteur principal',
    limitingRating: 'Limite service / disjoncteur',
    voltage: 'Tension du système',
    breakerLoading: 'Chargement disjoncteur',
    dataMode: 'Mode de données',
    modeFile: 'Données 12 mois',
    modeSmoc: 'XLSX SMOC de NS Power',
    modeManual: 'Pointe manuelle (non vérifiée)',
    observedPeak: 'Demande max. observée',
    adjustmentFactor: 'Facteur d’ajustement',
    adjustedExisting: 'Demande existante ajustée',
    evaluatedCapacity: 'Capacité de service évaluée',
    totalAugmented: 'Demande augmentée totale',
    availableMargin: 'Marge calculée',
    utilization: 'Taux d’utilisation',
    customTag: 'modifié',
    defaultTag: 'défaut',
    sec4Title: '4. Tableau de calcul de la charge augmentée',
    sec4Tag: 'Tableau de calcul verrouillé',
    sec4ContTag: 'Suite de la page 1 (verrouillé)',
    colContribution: 'Contribution de charge',
    colDemandFactor: 'Facteur dem.',
    colKw: 'Charge (kW)',
    colAmps: 'Charge (A)',
    colNotes: 'Base / notes du code',
    noProposedLoads: 'Aucune charge additionnelle proposée dans ce scénario.',
    totalRowLabel: 'Demande augmentée totale du service',
    continuedNotice: 'Le tableau de charges se poursuit à la page suivante…',
    sec5Title: '5. Conclusion du calcul et vérifications requises',
    sec5Tag: 'Évaluation verrouillée',
    verificationsHeading: 'Vérifications requises avant l’approbation du permis / l’installation :',
    sec6Title: '6. Notes administratives et signature du préparateur',
    sec6Tag: 'Champs de formulaire remplissables',
    adminNotes: 'Notes administratives / permis',
    preparerName: 'Nom du préparateur',
    preparerOrg: 'Organisation / entreprise',
    preparerRole: 'Rôle / qualification',
    preparerRoleOther: 'Si autre (préciser)',
    preparerDate: 'Date',
    preparerSignature: 'Signature (saisir ou signer après impression)',
    sec7Title: '7. Sommaire des données historiques de mesurage',
    sec7Tag: 'Source modifiable · Preuves verrouillées',
    dataSourceLabel: 'Description de la source des données historiques (note administrative) :',
    dateRange: 'Plage de dates réelle',
    coverage: 'Couverture et complétude',
    cadence: 'Intervalle d’enregistrement',
    originalUnits: 'Unités d’origine et tension',
    maxObserved: 'Demande maximale observée',
    peakEventTime: 'Date et heure de la pointe',
    p95Demand: 'Demande au 95e centile',
    carriedToPage1: 'Demande ajustée reportée (page 1)',
    daysUnit: 'jours',
    intervalsUnit: 'intervalles',
    minuteUnit: 'min',
    sec8Title: '8. Limites de qualité des données et avis',
    sec8Tag: 'Vérification automatisée verrouillée',
    sec9Title: '9. Profil de demande historique (graphique vectoriel pour impression)',
    sec9Tag: 'Graphique de preuve verrouillé',
    legendObserved: 'Demande observée (A)',
    legendPeak: 'Pointe maximale',
    legendAdjusted: 'Existant ajusté',
    legendCapacity: 'Capacité évaluée',
    yAxisAmps: 'Demande (A)',
    manualChartTitle: 'Profil de demande historique non disponible — Mode pointe manuelle',
    manualChartBody:
      'Aucun fichier de données intervalle sur 12 mois n’a été téléversé pour ce calcul. Joignez le relevé officiel du service public, l’historique de facturation ou le rapport d’enregistreur confirmant la valeur de pointe saisie.',
    sec10Title: '10. Intégrité des preuves et verrouillage du calcul',
    sec10Body:
      'Tous les calculs numériques, tableaux de charges, statistiques de mesurage et le graphique de profil de demande sont des sorties verrouillées générées localement dans le navigateur par l’outil LEEP SPARK de CanmetÉNERGIE-Ottawa (aucun transfert vers un serveur externe; aucun script PDF ni XFA). Seuls les champs administratifs, la formulation réglementaire compatible et la signature sont modifiables.',
    footerLeft: 'Outil LEEP SPARK · CanmetÉNERGIE-Ottawa (RNCan) · Calcul local côté client',
    footerCenter: 'Feuille de calcul — confirmer auprès de l’AC',
    pageOf: (p, n) => `Page ${p} sur ${n}`,
    months: ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'],
    notApplicable: 's.o.'
  }
};

function computeNiceYAxis(maxValue: number): { maxY: number; ticks: number[] } {
  const safeMax = Math.max(10, maxValue * 1.12);
  const rawStep = safeMax / 5;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  let niceNormalized = 1;
  if (normalized <= 1) niceNormalized = 1;
  else if (normalized <= 2) niceNormalized = 2;
  else if (normalized <= 2.5) niceNormalized = 2.5;
  else if (normalized <= 5) niceNormalized = 5;
  else niceNormalized = 10;
  const step = niceNormalized * magnitude;
  const maxY = Math.ceil(safeMax / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= maxY + 1e-6; v += step) {
    ticks.push(Math.round(v * 100) / 100);
  }
  return { maxY, ticks };
}

function drawRunningHeader(page: PageCanvas, model: EngineeringReportModel, labels: PdfLabels, subtitle: string) {
  page.rect(MARGIN_X, 24, CONTENT_WIDTH, 2.2, { fill: COLOR_GOLD });
  page.rect(MARGIN_X, 26.2, CONTENT_WIDTH, 1.2, { fill: COLOR_NAVY });
  page.drawSparkMark(MARGIN_X, 32, 34, 18);
  page.text(labels.docTitle, MARGIN_X + 40, 42, { size: 10.2, font: 'F2', color: COLOR_NAVY, maxWidth: 280 });
  page.text(subtitle, MARGIN_X + 40, 53, { size: 7.6, font: 'F1', color: COLOR_MUTED, maxWidth: 280 });

  page.text(
    `${labels.jurisdiction}: ${(model.jurisdiction.shortName ?? model.jurisdiction.name)[model.lang]}`,
    MARGIN_X + CONTENT_WIDTH,
    42,
    {
      size: 7.7,
      font: 'F2',
      color: COLOR_NAVY,
      align: 'right',
      maxWidth: 218
    }
  );
  page.text(`${labels.reportDate}: ${model.generatedDateIso}`, MARGIN_X + CONTENT_WIDTH, 53, {
    size: 7.5,
    font: 'F1',
    color: COLOR_MUTED,
    align: 'right'
  });
  page.line(MARGIN_X, 59, MARGIN_X + CONTENT_WIDTH, 59, { stroke: COLOR_BORDER, lineWidth: 0.6 });
}

function drawFooter(page: PageCanvas, labels: PdfLabels, pageNum: number, totalPages: number) {
  page.line(MARGIN_X, FOOTER_TOP_Y, MARGIN_X + CONTENT_WIDTH, FOOTER_TOP_Y, {
    stroke: COLOR_BORDER,
    lineWidth: 0.6
  });
  page.text(labels.footerLeft, MARGIN_X, FOOTER_TOP_Y + 11, { size: 6.8, font: 'F1', color: COLOR_MUTED });
  page.text(labels.footerCenter, MARGIN_X + CONTENT_WIDTH * 0.63, FOOTER_TOP_Y + 11, {
    size: 6.8,
    font: 'F3',
    color: COLOR_MUTED,
    align: 'center'
  });
  page.text(labels.pageOf(pageNum, totalPages), MARGIN_X + CONTENT_WIDTH, FOOTER_TOP_Y + 11, {
    size: 7.2,
    font: 'F2',
    color: COLOR_NAVY,
    align: 'right'
  });
}

function drawTableHeader(page: PageCanvas, topY: number, labels: PdfLabels): number {
  const rowH = 16;
  page.rect(MARGIN_X, topY, CONTENT_WIDTH, rowH, { fill: COLOR_NAVY });
  const baseline = topY + 11;
  page.text(labels.colContribution, MARGIN_X + 5, baseline, { size: 7.4, font: 'F2', color: COLOR_WHITE });
  page.text(labels.colDemandFactor, MARGIN_X + 258, baseline, {
    size: 7.4,
    font: 'F2',
    color: COLOR_WHITE,
    align: 'right'
  });
  page.text(labels.colKw, MARGIN_X + 314, baseline, {
    size: 7.4,
    font: 'F2',
    color: COLOR_WHITE,
    align: 'right'
  });
  page.text(labels.colAmps, MARGIN_X + 368, baseline, {
    size: 7.4,
    font: 'F2',
    color: COLOR_WHITE,
    align: 'right'
  });
  page.text(labels.colNotes, MARGIN_X + 376, baseline, { size: 7.4, font: 'F2', color: COLOR_WHITE });
  return topY + rowH;
}

function drawLoadRow(page: PageCanvas, row: LoadTableRow, topY: number, shaded: boolean): number {
  const rowH = 14.5;
  if (shaded) {
    page.rect(MARGIN_X, topY, CONTENT_WIDTH, rowH, { fill: COLOR_FILL_SUBTLE });
  }
  page.line(MARGIN_X, topY + rowH, MARGIN_X + CONTENT_WIDTH, topY + rowH, {
    stroke: COLOR_RULE_LIGHT,
    lineWidth: 0.45
  });
  const baseline = topY + 10.2;
  const font: FontKey = row.kind === 'historical' ? 'F2' : 'F1';
  page.text(row.name, MARGIN_X + 5, baseline, { size: 7.6, font, color: COLOR_TEXT, maxWidth: 196 });
  page.text(`${row.demandFactorPercent.toFixed(0)}%`, MARGIN_X + 258, baseline, {
    size: 7.6,
    font: 'F1',
    color: COLOR_TEXT,
    align: 'right'
  });
  page.text(row.effectiveKw.toFixed(2), MARGIN_X + 314, baseline, {
    size: 7.6,
    font,
    color: COLOR_TEXT,
    align: 'right'
  });
  page.text(formatAmps(row.effectiveAmps), MARGIN_X + 368, baseline, {
    size: 7.6,
    font,
    color: COLOR_TEXT,
    align: 'right'
  });
  page.text(row.notes, MARGIN_X + 376, baseline, { size: 7.1, font: 'F1', color: COLOR_MUTED, maxWidth: 160 });
  return topY + rowH;
}

function drawTotalRow(page: PageCanvas, model: EngineeringReportModel, labels: PdfLabels, topY: number): number {
  const rowH = 17;
  page.rect(MARGIN_X, topY, CONTENT_WIDTH, rowH, { fill: COLOR_FILL_HEADER });
  page.line(MARGIN_X, topY, MARGIN_X + CONTENT_WIDTH, topY, { stroke: COLOR_NAVY, lineWidth: 0.9 });
  page.line(MARGIN_X, topY + rowH, MARGIN_X + CONTENT_WIDTH, topY + rowH, { stroke: COLOR_NAVY, lineWidth: 0.9 });
  const baseline = topY + 11.6;
  page.text(labels.totalRowLabel, MARGIN_X + 5, baseline, { size: 7.9, font: 'F2', color: COLOR_NAVY, maxWidth: 196 });
  page.text('—', MARGIN_X + 258, baseline, { size: 7.9, font: 'F1', color: COLOR_MUTED, align: 'right' });
  page.text(model.summary.totalAugmentedKw.toFixed(2), MARGIN_X + 314, baseline, {
    size: 7.9,
    font: 'F2',
    color: COLOR_NAVY,
    align: 'right'
  });
  page.text(formatAmps(model.summary.totalAugmentedAmps), MARGIN_X + 368, baseline, {
    size: 7.9,
    font: 'F2',
    color: COLOR_NAVY,
    align: 'right'
  });
  const capNote =
    model.lang === 'fr'
      ? `c. ${formatAmps(model.summary.effectiveCapacityAmps)} A évalués`
      : `vs. ${formatAmps(model.summary.effectiveCapacityAmps)} A evaluated`;
  page.text(capNote, MARGIN_X + 376, baseline, { size: 7.2, font: 'F2', color: COLOR_NAVY, maxWidth: 160 });
  return topY + rowH;
}

function drawConclusionAndPreparer(
  page: PageCanvas,
  pageIndex: number,
  startTopY: number,
  model: EngineeringReportModel,
  labels: PdfLabels,
  fields: AcroFieldSpec[]
): void {
  let y = page.sectionHeading(labels.sec5Title, startTopY, labels.sec5Tag);

  const accentColor = model.conclusionRequiresAttention ? COLOR_ALERT : COLOR_NAVY;
  const detailLines = wrapText(model.conclusionDetail, CONTENT_WIDTH - 18, 7.3, 'F1', 3);
  const bannerH = 16 + detailLines.length * 9.5 + 4;
  page.rect(MARGIN_X, y, CONTENT_WIDTH, bannerH, { fill: COLOR_FILL_SUBTLE, stroke: COLOR_BORDER, lineWidth: 0.6 });
  page.rect(MARGIN_X, y, 3.5, bannerH, { fill: accentColor });
  page.text(model.conclusionHeadline, MARGIN_X + 10, y + 11.5, {
    size: 8.1,
    font: 'F2',
    color: accentColor,
    maxWidth: CONTENT_WIDTH - 16
  });
  detailLines.forEach((line, idx) => {
    page.text(line, MARGIN_X + 10, y + 22 + idx * 9.5, { size: 7.3, font: 'F1', color: COLOR_TEXT });
  });
  y += bannerH + 5;

  page.text(labels.verificationsHeading, MARGIN_X, y + 7, { size: 7.2, font: 'F2', color: COLOR_NAVY });
  y += 11;
  const maxChecklistItems = Math.min(3, model.verificationItems.length);
  for (let i = 0; i < maxChecklistItems; i += 1) {
    const bulletLines = wrapText(model.verificationItems[i], CONTENT_WIDTH - 12, 6.9, 'F1', 2);
    page.text('•', MARGIN_X + 2, y + 6.5, { size: 7.0, font: 'F2', color: COLOR_NAVY });
    bulletLines.forEach((line, idx) => {
      page.text(line, MARGIN_X + 10, y + 6.5 + idx * 8.6, { size: 6.9, font: 'F1', color: COLOR_TEXT });
    });
    y += bulletLines.length * 8.6 + 1.5;
  }

  y += 6;
  y = page.sectionHeading(labels.sec6Title, y, labels.sec6Tag);

  // Administrative notes (compact multiline fillable text field).
  page.text(labels.adminNotes, MARGIN_X, y + 7, { size: 7.0, font: 'F2', color: COLOR_MUTED });
  fields.push({
    name: 'admin_notes',
    fieldType: 'Tx',
    tooltip: labels.adminNotes,
    value: model.prefill.administrativeNotes,
    defaultValue: model.prefill.administrativeNotes,
    x: MARGIN_X,
    topY: y + 9.5,
    width: CONTENT_WIDTH,
    height: 22,
    multiline: true,
    fontSize: 8.0,
    pageIndex
  });
  y += 37;

  const prep = model.jurisdiction.preparer;
  const sealW = prep.includeSealBox ? 104 : 0;
  const prepAreaW = prep.includeSealBox ? CONTENT_WIDTH - sealW - 10 : CONTENT_WIDTH;
  const gap = 8;
  const halfW = (prepAreaW - gap) / 2;

  const prepTopY = y;

  // Row 1: Preparer Name | Organization
  page.text(labels.preparerName, MARGIN_X, y + 7, { size: 7.0, font: 'F2', color: COLOR_MUTED });
  page.text(labels.preparerOrg, MARGIN_X + halfW + gap, y + 7, { size: 7.0, font: 'F2', color: COLOR_MUTED });
  fields.push(
    {
      name: 'preparer_name',
      fieldType: 'Tx',
      tooltip: labels.preparerName,
      value: model.prefill.preparerName,
      defaultValue: model.prefill.preparerName,
      x: MARGIN_X,
      topY: y + 9.5,
      width: halfW,
      height: 16,
      fontSize: 8.2,
      pageIndex
    },
    {
      name: 'preparer_organization',
      fieldType: 'Tx',
      tooltip: labels.preparerOrg,
      value: model.prefill.preparerOrganization,
      defaultValue: model.prefill.preparerOrganization,
      x: MARGIN_X + halfW + gap,
      topY: y + 9.5,
      width: halfW,
      height: 16,
      fontSize: 8.2,
      pageIndex
    }
  );
  y += 30;

  // Row 2: Role dropdown | Other specify (and optional Licence field when configured by jurisdiction)
  const roleOptions = prep.roles.map((r) => r.label[model.lang]);
  const selectedRole = roleOptions.includes(model.prefill.preparerRole)
    ? model.prefill.preparerRole
    : roleOptions[0] ?? '';

  if (prep.includeLicenceField) {
    const col1W = Math.round(prepAreaW * 0.44);
    const col2W = Math.round(prepAreaW * 0.25);
    const col3W = prepAreaW - col1W - col2W - gap * 2;
    page.text(labels.preparerRole, MARGIN_X, y + 7, { size: 7.0, font: 'F2', color: COLOR_MUTED });
    page.text(labels.preparerRoleOther, MARGIN_X + col1W + gap, y + 7, { size: 7.0, font: 'F2', color: COLOR_MUTED });
    page.text(prep.licenceLabel[model.lang], MARGIN_X + col1W + col2W + gap * 2, y + 7, {
      size: 7.0,
      font: 'F2',
      color: COLOR_MUTED,
      maxWidth: col3W
    });
    fields.push(
      {
        name: 'preparer_role',
        fieldType: 'Ch',
        tooltip: labels.preparerRole,
        value: selectedRole,
        defaultValue: selectedRole,
        options: roleOptions,
        x: MARGIN_X,
        topY: y + 9.5,
        width: col1W,
        height: 16,
        fontSize: 7.8,
        pageIndex
      },
      {
        name: 'preparer_role_other',
        fieldType: 'Tx',
        tooltip: labels.preparerRoleOther,
        value: model.prefill.preparerRoleOther,
        defaultValue: model.prefill.preparerRoleOther,
        x: MARGIN_X + col1W + gap,
        topY: y + 9.5,
        width: col2W,
        height: 16,
        fontSize: 8.0,
        pageIndex
      },
      {
        name: 'preparer_licence',
        fieldType: 'Tx',
        tooltip: prep.licenceLabel[model.lang],
        value: model.prefill.preparerLicence,
        defaultValue: model.prefill.preparerLicence,
        x: MARGIN_X + col1W + col2W + gap * 2,
        topY: y + 9.5,
        width: col3W,
        height: 16,
        fontSize: 8.0,
        pageIndex
      }
    );
  } else {
    const col1W = Math.round(prepAreaW * 0.58);
    const col2W = prepAreaW - col1W - gap;
    page.text(labels.preparerRole, MARGIN_X, y + 7, { size: 7.0, font: 'F2', color: COLOR_MUTED });
    page.text(labels.preparerRoleOther, MARGIN_X + col1W + gap, y + 7, { size: 7.0, font: 'F2', color: COLOR_MUTED });
    fields.push(
      {
        name: 'preparer_role',
        fieldType: 'Ch',
        tooltip: labels.preparerRole,
        value: selectedRole,
        defaultValue: selectedRole,
        options: roleOptions,
        x: MARGIN_X,
        topY: y + 9.5,
        width: col1W,
        height: 16,
        fontSize: 8.0,
        pageIndex
      },
      {
        name: 'preparer_role_other',
        fieldType: 'Tx',
        tooltip: labels.preparerRoleOther,
        value: model.prefill.preparerRoleOther,
        defaultValue: model.prefill.preparerRoleOther,
        x: MARGIN_X + col1W + gap,
        topY: y + 9.5,
        width: col2W,
        height: 16,
        fontSize: 8.0,
        pageIndex
      }
    );
  }
  y += 30;

  // Row 3: Date | Signature
  const dateW = 104;
  const sigW = prepAreaW - dateW - gap;
  page.text(labels.preparerDate, MARGIN_X, y + 7, { size: 7.0, font: 'F2', color: COLOR_MUTED });
  page.text(labels.preparerSignature, MARGIN_X + dateW + gap, y + 7, { size: 7.0, font: 'F2', color: COLOR_MUTED });
  fields.push(
    {
      name: 'preparer_date',
      fieldType: 'Tx',
      tooltip: labels.preparerDate,
      value: model.generatedDateIso,
      defaultValue: model.generatedDateIso,
      x: MARGIN_X,
      topY: y + 9.5,
      width: dateW,
      height: 18,
      fontSize: 8.2,
      pageIndex
    },
    {
      name: 'preparer_signature',
      fieldType: 'Tx',
      tooltip: labels.preparerSignature,
      value: '',
      defaultValue: '',
      x: MARGIN_X + dateW + gap,
      topY: y + 9.5,
      width: sigW,
      height: 18,
      fontSize: 8.5,
      pageIndex
    }
  );

  // Optional seal box when jurisdiction configuration specifies one (e.g., BC optional AHJ seal).
  if (prep.includeSealBox && sealW > 0) {
    const sealX = MARGIN_X + prepAreaW + 10;
    const sealH = y + 27.5 - prepTopY;
    page.rect(sealX, prepTopY + 9, sealW, sealH - 9, {
      fill: COLOR_WHITE,
      stroke: COLOR_BORDER,
      lineWidth: 0.75
    });
    const sealLines = wrapText(
      prep.sealLabel?.[model.lang] ?? (model.lang === 'fr' ? 'Sceau (facultatif)' : 'Seal (optional)'),
      sealW - 10,
      6.6,
      'F3',
      3
    );
    const startSealTextY = prepTopY + 9 + (sealH - 9) / 2 - ((sealLines.length - 1) * 8) / 2 + 2;
    sealLines.forEach((line, idx) => {
      page.text(line, sealX + sealW / 2, startSealTextY + idx * 8.4, {
        size: 6.6,
        font: 'F3',
        color: COLOR_MUTED,
        align: 'center'
      });
    });
  }

  y += 33;
  page.wrappedText(prep.note[model.lang], MARGIN_X, y + 4, CONTENT_WIDTH, {
    size: 6.4,
    font: 'F3',
    color: COLOR_MUTED,
    lineHeight: 8.0,
    maxLines: 2
  });
}

function drawDemandVectorChart(
  page: PageCanvas,
  topY: number,
  height: number,
  model: EngineeringReportModel,
  labels: PdfLabels
) {
  const ev = model.evidence;
  const boxX = MARGIN_X;
  const boxW = CONTENT_WIDTH;

  page.rect(boxX, topY, boxW, height, { fill: COLOR_WHITE, stroke: COLOR_BORDER, lineWidth: 0.7 });

  if (!ev.hasIntervalData || !ev.chartSeries.length || !ev.startDate || !ev.endDate) {
    // Formal manual-peak unavailability notice (no fake chart).
    const centerX = boxX + boxW / 2;
    page.rect(boxX + 24, topY + 34, boxW - 48, height - 68, {
      fill: COLOR_FILL_SUBTLE,
      stroke: COLOR_BORDER,
      lineWidth: 0.75
    });
    page.text(labels.manualChartTitle, centerX, topY + height / 2 - 22, {
      size: 10.0,
      font: 'F2',
      color: COLOR_NAVY,
      align: 'center'
    });
    const bodyLines = wrapText(labels.manualChartBody, boxW - 96, 8.2, 'F1', 5);
    bodyLines.forEach((line, idx) => {
      page.text(line, centerX, topY + height / 2 - 4 + idx * 12, {
        size: 8.2,
        font: 'F1',
        color: COLOR_TEXT,
        align: 'center'
      });
    });
    if (ev.isManualUnverified && ev.maxIntervalKwh !== null && ev.cadenceMinutes !== null) {
      const detail =
        model.lang === 'fr'
          ? `Valeur saisie : ${ev.maxIntervalKwh.toFixed(2)} kWh / ${ev.cadenceMinutes} min à ${ev.nominalVoltage} V -> ${formatAmps(ev.maxAmps)} A (${ev.maxAverageKw.toFixed(2)} kW)`
          : `Entered value: ${ev.maxIntervalKwh.toFixed(2)} kWh / ${ev.cadenceMinutes} min @ ${ev.nominalVoltage} V -> ${formatAmps(ev.maxAmps)} A (${ev.maxAverageKw.toFixed(2)} kW)`;
      page.text(detail, centerX, topY + height / 2 + 54, {
        size: 8.2,
        font: 'F2',
        color: COLOR_ALERT,
        align: 'center'
      });
    }
    return;
  }

  // Legend row at top of chart box.
  const legendY = topY + 13;
  let lx = boxX + 12;
  page.line(lx, legendY - 2.5, lx + 14, legendY - 2.5, { stroke: COLOR_BRAND_BLUE, lineWidth: 1.4 });
  page.text(labels.legendObserved, lx + 18, legendY, { size: 7.2, font: 'F1', color: COLOR_TEXT });
  lx += 18 + measureText(labels.legendObserved, 7.2, 'F1') + 14;

  page.circle(lx + 4, legendY - 2.5, 3.2, { fill: COLOR_GOLD, stroke: COLOR_NAVY, lineWidth: 1.1 });
  page.text(labels.legendPeak, lx + 11, legendY, { size: 7.2, font: 'F2', color: COLOR_NAVY });
  lx += 11 + measureText(labels.legendPeak, 7.2, 'F2') + 14;

  page.line(lx, legendY - 2.5, lx + 14, legendY - 2.5, {
    stroke: COLOR_MUTED,
    lineWidth: 0.9,
    dash: '3 2'
  });
  const adjLabel = `${labels.legendAdjusted} (${formatAmps(model.summary.evaluatedExistingAmps)} A)`;
  page.text(adjLabel, lx + 18, legendY, { size: 7.2, font: 'F1', color: COLOR_MUTED });
  lx += 18 + measureText(adjLabel, 7.2, 'F1') + 14;

  const showCapacityLine =
    model.summary.effectiveCapacityAmps > 0 &&
    model.summary.effectiveCapacityAmps <= Math.max(ev.maxAmps, model.summary.evaluatedExistingAmps) * 1.45;
  if (showCapacityLine) {
    page.line(lx, legendY - 2.5, lx + 14, legendY - 2.5, {
      stroke: COLOR_NAVY,
      lineWidth: 1.0,
      dash: '5 2'
    });
    const capLabel = `${labels.legendCapacity} (${formatAmps(model.summary.effectiveCapacityAmps)} A)`;
    page.text(capLabel, lx + 18, legendY, { size: 7.2, font: 'F2', color: COLOR_NAVY });
  }

  // Plot frame geometry.
  const plotLeft = boxX + 44;
  const plotRight = boxX + boxW - 14;
  const plotTop = topY + 34;
  const plotBottom = topY + height - 28;
  const plotW = plotRight - plotLeft;
  const plotH = plotBottom - plotTop;

  const maxPlotted = Math.max(
    ev.maxAmps,
    model.summary.evaluatedExistingAmps,
    showCapacityLine ? model.summary.effectiveCapacityAmps : 0
  );
  const { maxY, ticks } = computeNiceYAxis(maxPlotted);

  const toX = (t: number) => plotLeft + Math.max(0, Math.min(1, t)) * plotW;
  const toY = (amps: number) => plotBottom - (Math.max(0, Math.min(maxY, amps)) / maxY) * plotH;

  // Horizontal gridlines and Y-axis ticks.
  for (const tick of ticks) {
    const ty = toY(tick);
    if (tick > 0) {
      page.line(plotLeft, ty, plotRight, ty, { stroke: COLOR_RULE_LIGHT, lineWidth: 0.45 });
    }
    page.text(tick.toFixed(0), plotLeft - 5, ty + 2.5, {
      size: 7.0,
      font: 'F1',
      color: COLOR_MUTED,
      align: 'right'
    });
  }

  // Y-axis title.
  page.text(labels.yAxisAmps, boxX + 8, plotTop - 8, { size: 7.0, font: 'F2', color: COLOR_NAVY });

  // X-axis ticks (6 evenly spaced date ticks across actual date range).
  const startMs = ev.startDate.getTime();
  const endMs = ev.endDate.getTime();
  const spanMs = Math.max(1, endMs - startMs);
  const xTickCount = 6;
  for (let i = 0; i <= xTickCount; i += 1) {
    const frac = i / xTickCount;
    const tx = plotLeft + frac * plotW;
    const d = new Date(startMs + frac * spanMs);
    const label = `${labels.months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
    page.line(tx, plotBottom, tx, plotBottom + 3.5, { stroke: COLOR_NAVY, lineWidth: 0.6 });
    page.text(label, tx, plotBottom + 13, {
      size: 6.9,
      font: 'F1',
      color: COLOR_MUTED,
      align: i === 0 ? 'left' : i === xTickCount ? 'right' : 'center'
    });
  }

  // Axes lines.
  page.line(plotLeft, plotTop, plotLeft, plotBottom, { stroke: COLOR_NAVY, lineWidth: 0.8 });
  page.line(plotLeft, plotBottom, plotRight, plotBottom, { stroke: COLOR_NAVY, lineWidth: 0.8 });

  // Reference horizontal dashed lines.
  if (model.summary.evaluatedExistingAmps > 0 && model.summary.evaluatedExistingAmps <= maxY) {
    const adjY = toY(model.summary.evaluatedExistingAmps);
    page.line(plotLeft, adjY, plotRight, adjY, { stroke: COLOR_MUTED, lineWidth: 0.75, dash: '3 2' });
  }
  if (showCapacityLine) {
    const capY = toY(model.summary.effectiveCapacityAmps);
    page.line(plotLeft, capY, plotRight, capY, { stroke: COLOR_NAVY, lineWidth: 0.9, dash: '5 2' });
  }

  // Demand profile vector polyline.
  const polyPoints: Array<[number, number]> = ev.chartSeries.map((pt: ChartPoint) => [toX(pt.t), toY(pt.amps)]);
  page.polyline(polyPoints, { stroke: COLOR_BRAND_BLUE, lineWidth: 0.65, lineJoin: 1 });

  // Peak event marker and smart non-clipping callout box.
  if (ev.peakPoint) {
    const px = toX(ev.peakPoint.t);
    const py = toY(ev.peakPoint.amps);
    page.circle(px, py, 3.6, { fill: COLOR_GOLD, stroke: COLOR_NAVY, lineWidth: 1.2 });

    const peakLine1 = `${labels.legendPeak}: ${formatAmps(ev.maxAmps, 2)} A (${ev.maxAverageKw.toFixed(2)} kW)`;
    const peakLine2 = ev.peakTimestampFormatted;
    const calloutW = Math.max(measureText(peakLine1, 7.2, 'F2'), measureText(peakLine2, 6.8, 'F1')) + 14;
    const calloutH = 24;
    const placeLeft = px + 10 + calloutW > plotRight - 4;
    const calloutX = placeLeft ? Math.max(plotLeft + 4, px - 10 - calloutW) : px + 10;
    const calloutY = Math.max(plotTop + 4, Math.min(plotBottom - calloutH - 4, py - calloutH / 2));

    page.line(px, py, placeLeft ? calloutX + calloutW : calloutX, calloutY + calloutH / 2, {
      stroke: COLOR_NAVY,
      lineWidth: 0.7
    });
    page.rect(calloutX, calloutY, calloutW, calloutH, {
      fill: COLOR_WHITE,
      stroke: COLOR_NAVY,
      lineWidth: 0.75
    });
    page.text(peakLine1, calloutX + 6, calloutY + 9.5, { size: 7.2, font: 'F2', color: COLOR_NAVY });
    page.text(peakLine2, calloutX + 6, calloutY + 19.2, { size: 6.8, font: 'F1', color: COLOR_MUTED });
  }
}

/** Builds a Form XObject normal appearance stream (/AP /N) for a fillable widget. */
function buildWidgetAppearanceStream(field: AcroFieldSpec): string {
  const w = field.width;
  const h = field.height;
  const size = field.fontSize ?? 8.2;
  const cmds: string[] = [];

  // Background fill and subtle thin border.
  cmds.push('q');
  cmds.push(rgbFill(COLOR_FIELD_BG));
  cmds.push(rgbStroke(COLOR_FIELD_BORDER));
  cmds.push('0.65 w');
  cmds.push(`0.32 0.32 ${fmt(w - 0.64)} ${fmt(h - 0.64)} re B`);
  cmds.push('Q');

  // Subtle dropdown chevron indicator for Choice (/Ch) combo boxes.
  const rightPad = field.fieldType === 'Ch' ? 14 : 4;
  if (field.fieldType === 'Ch' && w > 18) {
    const cx = w - 7.5;
    const cy = h / 2;
    cmds.push('q', rgbFill(COLOR_MUTED));
    cmds.push(
      `${fmt(cx - 2.6)} ${fmt(cy + 1.4)} m ${fmt(cx + 2.6)} ${fmt(cy + 1.4)} l ${fmt(cx)} ${fmt(cy - 2.0)} l h f`
    );
    cmds.push('Q');
  }

  // Clipped text content inside /Tx BMC ... EMC per ISO 32000-1 §12.7.3.3.
  cmds.push('/Tx BMC');
  cmds.push('q');
  cmds.push(`2 1 ${fmt(Math.max(1, w - rightPad - 2))} ${fmt(Math.max(1, h - 2))} re W n`);

  const trimmed = field.value.trim();
  if (trimmed) {
    cmds.push(rgbFill(COLOR_TEXT));
    const maxTextW = Math.max(10, w - rightPad - 6);
    if (field.multiline) {
      const lineH = size * 1.25;
      const maxLines = Math.max(1, Math.floor((h - 4) / lineH));
      const lines = wrapText(trimmed, maxTextW, size, 'F1', maxLines);
      let baselineY = h - size - 2.5;
      for (const line of lines) {
        cmds.push('BT', `/Helv ${fmt(size)} Tf`, `4 ${fmt(baselineY)} Td`, `(${escapePdfWinAnsi(line)}) Tj`, 'ET');
        baselineY -= lineH;
      }
    } else {
      const single = truncateText(trimmed, maxTextW, size, 'F1');
      const baselineY = Math.max(2.5, (h - size * 0.72) / 2);
      cmds.push('BT', `/Helv ${fmt(size)} Tf`, `4 ${fmt(baselineY)} Td`, `(${escapePdfWinAnsi(single)}) Tj`, 'ET');
    }
  }

  cmds.push('Q');
  cmds.push('EMC');
  return cmds.join('\n');
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, arr) => sum + arr.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const arr of arrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

/**
 * Generates a professional, fillable AcroForm engineering PDF report from an EngineeringReportModel.
 * Targets two US Letter pages by default (Page 1: Load Calculation, Page 2: Historical Demand Evidence)
 * and paginates cleanly onto continuation pages only when a large number of proposed loads requires it.
 */
export function buildEngineeringPdfBytes(model: EngineeringReportModel): Uint8Array {
  const labels = PDF_LABELS[model.lang];
  const pages: PageCanvas[] = [];
  const fields: AcroFieldSpec[] = [];

  // =========================================================================
  // PAGE 1 — ELECTRICAL SERVICE LOAD CALCULATION
  // =========================================================================
  const p1 = new PageCanvas();
  pages.push(p1);

  // Header block (y = 24..76).
  p1.rect(MARGIN_X, 24, CONTENT_WIDTH, 2.5, { fill: COLOR_GOLD });
  p1.rect(MARGIN_X, 26.5, CONTENT_WIDTH, 1.5, { fill: COLOR_NAVY });
  p1.drawSparkMark(MARGIN_X, 34, 44, 22);
  p1.text(labels.docTitle, MARGIN_X + 52, 46, { size: 12.2, font: 'F2', color: COLOR_NAVY, maxWidth: 336 });
  p1.text(labels.docSubtitle, MARGIN_X + 52, 59, { size: 8.0, font: 'F1', color: COLOR_MUTED, maxWidth: 336 });

  // Top-right metadata box (Report Date editable + Jurisdiction locked).
  const metaX = MARGIN_X + CONTENT_WIDTH - 142;
  p1.rect(metaX, 32, 142, 40, { fill: COLOR_FILL_SUBTLE, stroke: COLOR_BORDER, lineWidth: 0.6 });
  p1.text(labels.reportDate, metaX + 6, 42, { size: 6.8, font: 'F2', color: COLOR_MUTED });
  fields.push({
    name: 'report_date',
    fieldType: 'Tx',
    tooltip: labels.reportDate,
    value: model.generatedDateIso,
    defaultValue: model.generatedDateIso,
    x: metaX + 64,
    topY: 34,
    width: 73,
    height: 14,
    fontSize: 7.8,
    pageIndex: 0
  });
  p1.text(labels.jurisdiction, metaX + 6, 59, { size: 6.8, font: 'F2', color: COLOR_MUTED });
  p1.text((model.jurisdiction.shortName ?? model.jurisdiction.name)[model.lang], metaX + 6, 68.5, {
    size: 7.8,
    font: 'F2',
    color: COLOR_NAVY,
    maxWidth: 130
  });

  // Section 1: Project, Site & Permit Information (y = 80..170).
  let y = p1.sectionHeading(labels.sec1Title, 80, labels.sec1Tag);
  const colGap = 10;
  const leftW = 265;
  const rightX = MARGIN_X + leftW + colGap;
  const rightW = CONTENT_WIDTH - leftW - colGap;

  // Left column: Address + Work description.
  p1.text(labels.siteAddress, MARGIN_X, y + 6.5, { size: 7.0, font: 'F2', color: COLOR_MUTED });
  fields.push({
    name: 'project_address',
    fieldType: 'Tx',
    tooltip: labels.siteAddress,
    value: model.prefill.projectAddress,
    defaultValue: model.prefill.projectAddress,
    x: MARGIN_X,
    topY: y + 9,
    width: leftW,
    height: 26,
    multiline: true,
    fontSize: 8.0,
    pageIndex: 0
  });

  p1.text(labels.workDescription, MARGIN_X, y + 44, { size: 7.0, font: 'F2', color: COLOR_MUTED });
  fields.push({
    name: 'description_of_work',
    fieldType: 'Tx',
    tooltip: labels.workDescription,
    value: model.prefill.descriptionOfWork,
    defaultValue: model.prefill.descriptionOfWork,
    x: MARGIN_X,
    topY: y + 46.5,
    width: leftW,
    height: 25,
    multiline: true,
    fontSize: 8.0,
    pageIndex: 0
  });

  // Right column: Permit Ref + Site Contact, Utility dropdown + If Other.
  const rHalf = (rightW - 8) / 2;
  p1.text(labels.permitRef, rightX, y + 6.5, { size: 7.0, font: 'F2', color: COLOR_MUTED, maxWidth: rHalf });
  p1.text(labels.siteContact, rightX + rHalf + 8, y + 6.5, {
    size: 7.0,
    font: 'F2',
    color: COLOR_MUTED,
    maxWidth: rHalf
  });
  fields.push(
    {
      name: 'permit_reference',
      fieldType: 'Tx',
      tooltip: labels.permitRef,
      value: model.prefill.permitReference,
      defaultValue: model.prefill.permitReference,
      x: rightX,
      topY: y + 9,
      width: rHalf,
      height: 17,
      fontSize: 8.0,
      pageIndex: 0
    },
    {
      name: 'site_contact',
      fieldType: 'Tx',
      tooltip: labels.siteContact,
      value: model.prefill.siteContact,
      defaultValue: model.prefill.siteContact,
      x: rightX + rHalf + 8,
      topY: y + 9,
      width: rHalf,
      height: 17,
      fontSize: 8.0,
      pageIndex: 0
    }
  );

  const utilDropW = Math.round(rightW * 0.56);
  const utilOtherW = rightW - utilDropW - 8;
  const utilityOptions = model.jurisdiction.utilities.map((u) => u.label[model.lang]);
  const selectedUtility = utilityOptions.includes(model.prefill.utilityName)
    ? model.prefill.utilityName
    : utilityOptions[0] ?? '';

  p1.text(labels.utilityName, rightX, y + 44, { size: 7.0, font: 'F2', color: COLOR_MUTED, maxWidth: utilDropW });
  p1.text(labels.utilityOther, rightX + utilDropW + 8, y + 44, {
    size: 7.0,
    font: 'F2',
    color: COLOR_MUTED,
    maxWidth: utilOtherW
  });
  fields.push(
    {
      name: 'utility_name',
      fieldType: 'Ch',
      tooltip: labels.utilityName,
      value: selectedUtility,
      defaultValue: selectedUtility,
      options: utilityOptions,
      x: rightX,
      topY: y + 46.5,
      width: utilDropW,
      height: 17,
      fontSize: 7.8,
      pageIndex: 0
    },
    {
      name: 'utility_other',
      fieldType: 'Tx',
      tooltip: labels.utilityOther,
      value: model.prefill.utilityOther,
      defaultValue: model.prefill.utilityOther,
      x: rightX + utilDropW + 8,
      topY: y + 46.5,
      width: utilOtherW,
      height: 17,
      fontSize: 8.0,
      pageIndex: 0
    }
  );

  // Section 2: Jurisdiction, Methodology & Regulatory References (wraps long authority/code cleanly).
  y = p1.sectionHeading(labels.sec2Title, y + 78, labels.sec2Tag);
  const statusText =
    model.jurisdiction.regulatoryStatus === 'verified_bulletin' ? labels.statusVerified : labels.statusFallback;
  const metaLabelW = 128;
  const metaValueW = CONTENT_WIDTH - metaLabelW;

  p1.text(`${labels.authority}:`, MARGIN_X, y + 7.5, { size: 7.1, font: 'F2', color: COLOR_NAVY });
  const authLines = wrapText(model.jurisdiction.authorityName[model.lang], metaValueW, 7.1, 'F1', 2);
  authLines.forEach((line, idx) => {
    p1.text(line, MARGIN_X + metaLabelW, y + 7.5 + idx * 9.0, { size: 7.1, font: 'F1', color: COLOR_TEXT });
  });
  y += authLines.length * 9.0 + 3;

  p1.text(`${labels.adoptedCode}:`, MARGIN_X, y + 7.5, { size: 7.1, font: 'F2', color: COLOR_NAVY });
  const codeLines = wrapText(
    `${model.jurisdiction.adoptedCode[model.lang]} [${statusText}]`,
    metaValueW,
    7.0,
    'F1',
    2
  );
  codeLines.forEach((line, idx) => {
    p1.text(line, MARGIN_X + metaLabelW, y + 7.5 + idx * 8.8, { size: 7.0, font: 'F1', color: COLOR_TEXT });
  });
  y += codeLines.length * 8.8 + 4;

  p1.text(labels.regWordingLabel, MARGIN_X, y + 6.5, { size: 7.0, font: 'F2', color: COLOR_MUTED });
  const wordingOptions = model.compatibleWordings.map((w) => w.label[model.lang]);
  const defaultWording =
    model.compatibleWordings.find((w) => w.id === model.defaultWordingId)?.label[model.lang] ??
    wordingOptions[0] ??
    '';

  fields.push({
    name: 'regulatory_wording',
    fieldType: 'Ch',
    tooltip: labels.regWordingLabel,
    value: defaultWording,
    defaultValue: defaultWording,
    options: wordingOptions,
    x: MARGIN_X,
    topY: y + 9,
    width: CONTENT_WIDTH,
    height: 16.5,
    fontSize: 7.5,
    pageIndex: 0
  });
  p1.text(labels.lockNote, MARGIN_X, y + 33.5, { size: 6.4, font: 'F3', color: COLOR_MUTED, maxWidth: CONTENT_WIDTH });

  // Section 3: Existing Service, Historical Demand & Evaluated Capacity (LOCKED 3-col box).
  y = p1.sectionHeading(labels.sec3Title, y + 40, labels.sec3Tag);
  const boxH = 68;
  const colW = CONTENT_WIDTH / 3;
  p1.rect(MARGIN_X, y, CONTENT_WIDTH, boxH, { fill: COLOR_WHITE, stroke: COLOR_BORDER, lineWidth: 0.65 });
  p1.rect(MARGIN_X, y, CONTENT_WIDTH, 14, { fill: COLOR_FILL_HEADER, stroke: COLOR_BORDER, lineWidth: 0.5 });
  p1.line(MARGIN_X + colW, y, MARGIN_X + colW, y + boxH, { stroke: COLOR_BORDER, lineWidth: 0.5 });
  p1.line(MARGIN_X + colW * 2, y, MARGIN_X + colW * 2, y + boxH, { stroke: COLOR_BORDER, lineWidth: 0.5 });

  p1.text(labels.colExistingService, MARGIN_X + 6, y + 9.8, { size: 7.3, font: 'F2', color: COLOR_NAVY });
  p1.text(labels.colHistoricalDemand, MARGIN_X + colW + 6, y + 9.8, { size: 7.3, font: 'F2', color: COLOR_NAVY });
  p1.text(labels.colEvaluatedCapacity, MARGIN_X + colW * 2 + 6, y + 9.8, { size: 7.3, font: 'F2', color: COLOR_NAVY });

  const drawKv = (colIdx: number, rowIdx: number, k: string, v: string, boldVal = false) => {
    const cx = MARGIN_X + colIdx * colW;
    const ry = y + 23.5 + rowIdx * 10.6;
    p1.text(k, cx + 6, ry, { size: 7.0, font: 'F1', color: COLOR_MUTED, maxWidth: colW * 0.56 });
    p1.text(v, cx + colW - 6, ry, {
      size: 7.2,
      font: boldVal ? 'F2' : 'F1',
      color: boldVal ? COLOR_NAVY : COLOR_TEXT,
      align: 'right',
      maxWidth: colW * 0.46
    });
  };

  const s = model.summary;
  const ev = model.evidence;
  const modeLabel = ev.isManualUnverified
    ? labels.modeManual
    : model.uploadMode === 'ns-power-smoc'
      ? labels.modeSmoc
      : labels.modeFile;
  const tag = model.usingDefaultAssumptions ? labels.defaultTag : labels.customTag;

  drawKv(0, 0, labels.serviceRating, `${model.inputs.serviceRating} A`);
  drawKv(0, 1, labels.mainBreaker, `${model.inputs.mainBreaker} A`);
  drawKv(0, 2, labels.limitingRating, `${s.limitingBreakerAmps} A`, true);
  drawKv(0, 3, labels.voltage, `${model.inputs.voltage} V (1-ph)`);
  drawKv(0, 4, labels.breakerLoading, `${s.effectiveBreakerPercent}% (${tag})`, !model.usingDefaultAssumptions);

  drawKv(1, 0, labels.dataMode, modeLabel);
  drawKv(1, 1, labels.observedPeak, `${formatAmps(ev.maxAmps)} A (${ev.maxAverageKw.toFixed(2)} kW)`);
  drawKv(1, 2, labels.adjustmentFactor, `${s.effectiveAdjustmentPercent}% (${tag})`, !model.usingDefaultAssumptions);
  drawKv(
    1,
    3,
    labels.adjustedExisting,
    `${formatAmps(s.evaluatedExistingAmps)} A (${((s.evaluatedExistingAmps * model.inputs.voltage) / 1000).toFixed(2)} kW)`,
    true
  );
  drawKv(
    1,
    4,
    labels.cadence,
    ev.cadenceMinutes ? `${ev.cadenceMinutes} ${labels.minuteUnit}` : labels.notApplicable
  );

  drawKv(2, 0, labels.evaluatedCapacity, `${formatAmps(s.effectiveCapacityAmps)} A (${s.effectiveCapacityKw.toFixed(2)} kW)`, true);
  drawKv(2, 1, labels.totalAugmented, `${formatAmps(s.totalAugmentedAmps)} A (${s.totalAugmentedKw.toFixed(2)} kW)`, true);
  drawKv(
    2,
    2,
    labels.availableMargin,
    `${s.availableMarginAmps >= 0 ? '+' : ''}${formatAmps(s.availableMarginAmps)} A`,
    true
  );
  drawKv(2, 3, labels.utilization, `${s.utilizationPercent.toFixed(1)}%`);

  // Section 4: Augmented Load Calculation Table (dynamically paginates if > ~5-6 rows).
  y = p1.sectionHeading(labels.sec4Title, y + boxH + 8, labels.sec4Tag);

  const conclusionAndPreparerHeight = 224;
  const rowsToRender = model.loadRows;
  const hasProposed = rowsToRender.some((r) => r.kind === 'proposed');
  const displayRowCount = rowsToRender.length + (hasProposed ? 0 : 1);
  const fullTableHeight = 16 + displayRowCount * 14.5 + 17; // header + rows + total

  const fitsOnPage1 = y + fullTableHeight + 8 + conclusionAndPreparerHeight <= MAX_BODY_Y;

  if (fitsOnPage1) {
    y = drawTableHeader(p1, y, labels);
    rowsToRender.forEach((row, index) => {
      y = drawLoadRow(p1, row, y, index % 2 === 1);
    });
    if (!hasProposed) {
      p1.line(MARGIN_X, y + 14.5, MARGIN_X + CONTENT_WIDTH, y + 14.5, {
        stroke: COLOR_RULE_LIGHT,
        lineWidth: 0.45
      });
      p1.text(labels.noProposedLoads, MARGIN_X + 5, y + 10, { size: 7.3, font: 'F3', color: COLOR_MUTED });
      y += 14.5;
    }
    y = drawTotalRow(p1, model, labels, y);
    drawConclusionAndPreparer(p1, 0, y + 8, model, labels, fields);
  } else {
    // Paginate cleanly: fill Page 1 with rows that fit, then always emit continuation page(s)
    // carrying remaining rows, the Total row, Conclusion, and Preparer Sign-Off.
    y = drawTableHeader(p1, y, labels);
    const maxRowsP1 = Math.max(1, Math.floor((MAX_BODY_Y - 18 - y) / 14.5));
    // Keep at least 1 row for the continuation sheet when rows would otherwise finish right at page bottom
    // so the continuation schedule never shows a standalone header with zero load rows.
    const page1RowCap = rowsToRender.length > 1 ? Math.min(maxRowsP1, rowsToRender.length - 1) : rowsToRender.length;
    let rowCursor = 0;
    while (rowCursor < page1RowCap) {
      y = drawLoadRow(p1, rowsToRender[rowCursor], y, rowCursor % 2 === 1);
      rowCursor += 1;
    }
    p1.text(labels.continuedNotice, MARGIN_X + CONTENT_WIDTH, y + 12, {
      size: 7.4,
      font: 'F3',
      color: COLOR_MUTED,
      align: 'right'
    });

    let finishedSummary = false;
    while (!finishedSummary) {
      const contPage = new PageCanvas();
      pages.push(contPage);
      const contIdx = pages.length - 1;
      drawRunningHeader(contPage, model, labels, labels.continuationTitle);
      let cy = contPage.sectionHeading(labels.sec4Title, 68, labels.sec4ContTag);
      cy = drawTableHeader(contPage, cy, labels);

      const remainingRows = rowsToRender.length - rowCursor;
      const neededForFinish = remainingRows * 14.5 + 17 + 8 + conclusionAndPreparerHeight;
      if (cy + neededForFinish <= MAX_BODY_Y) {
        while (rowCursor < rowsToRender.length) {
          cy = drawLoadRow(contPage, rowsToRender[rowCursor], cy, rowCursor % 2 === 1);
          rowCursor += 1;
        }
        cy = drawTotalRow(contPage, model, labels, cy);
        drawConclusionAndPreparer(contPage, contIdx, cy + 8, model, labels, fields);
        finishedSummary = true;
      } else {
        const maxRowsHere = Math.max(1, Math.floor((MAX_BODY_Y - 18 - cy) / 14.5));
        const capHere =
          remainingRows > 1 ? Math.min(maxRowsHere, remainingRows - 1) : remainingRows;
        let drawn = 0;
        while (rowCursor < rowsToRender.length && drawn < capHere) {
          cy = drawLoadRow(contPage, rowsToRender[rowCursor], cy, rowCursor % 2 === 1);
          rowCursor += 1;
          drawn += 1;
        }
        contPage.text(labels.continuedNotice, MARGIN_X + CONTENT_WIDTH, cy + 12, {
          size: 7.4,
          font: 'F3',
          color: COLOR_MUTED,
          align: 'right'
        });
      }
    }
  }

  // =========================================================================
  // FINAL PAGE — HISTORICAL DEMAND EVIDENCE
  // =========================================================================
  const p2 = new PageCanvas();
  pages.push(p2);
  const evidencePageIdx = pages.length - 1;

  drawRunningHeader(p2, model, labels, labels.evidenceTitle);

  // Section 7: Historical Metering Data Summary (y = 66..218).
  let y2 = p2.sectionHeading(labels.sec7Title, 66, labels.sec7Tag);
  p2.text(labels.dataSourceLabel, MARGIN_X, y2 + 6.5, { size: 7.0, font: 'F2', color: COLOR_MUTED });
  fields.push({
    name: 'data_source_description',
    fieldType: 'Tx',
    tooltip: labels.dataSourceLabel,
    value: model.prefill.dataSourceDescription,
    defaultValue: model.prefill.dataSourceDescription,
    x: MARGIN_X,
    topY: y2 + 9,
    width: CONTENT_WIDTH,
    height: 17,
    fontSize: 8.0,
    pageIndex: evidencePageIdx
  });
  y2 += 32;

  // Locked 2-column evidence summary table.
  const evRows: Array<[string, string, string, string]> = [
    [
      labels.dateRange,
      ev.startDate && ev.endDate
        ? `${formatIsoDateUtc(ev.startDate)} to ${formatIsoDateUtc(ev.endDate)} (${ev.coverageDays ?? 0} ${labels.daysUnit})`
        : labels.notApplicable,
      labels.coverage,
      ev.hasIntervalData && ev.completenessPercent !== null
        ? ev.expectedIntervalCount !== null
          ? `${ev.intervalCount.toLocaleString(model.lang === 'fr' ? 'fr-CA' : 'en-CA').replace(/[\u00a0\u202f]/g, ' ')} / ${ev.expectedIntervalCount.toLocaleString(model.lang === 'fr' ? 'fr-CA' : 'en-CA').replace(/[\u00a0\u202f]/g, ' ')} ${labels.intervalsUnit} (${model.lang === 'fr' ? `${ev.completenessPercent.toFixed(1).replace('.', ',')} %` : `${ev.completenessPercent.toFixed(1)}%`})`
          : `${ev.intervalCount.toLocaleString(model.lang === 'fr' ? 'fr-CA' : 'en-CA').replace(/[\u00a0\u202f]/g, ' ')} ${labels.intervalsUnit} (${model.lang === 'fr' ? `${ev.completenessPercent.toFixed(1).replace('.', ',')} %` : `${ev.completenessPercent.toFixed(1)}%`})`
        : ev.isManualUnverified
          ? labels.modeManual
          : labels.notApplicable
    ],
    [
      labels.cadence,
      ev.cadenceMinutes ? `${ev.cadenceMinutes} ${labels.minuteUnit}` : labels.notApplicable,
      labels.originalUnits,
      ev.originalUnit ? `${ev.originalUnit} @ ${ev.nominalVoltage} V` : labels.notApplicable
    ],
    [
      labels.maxObserved,
      ev.maxIntervalKwh !== null
        ? `${formatAmps(ev.maxAmps, 2)} A · ${ev.maxAverageKw.toFixed(2)} kW · ${ev.maxIntervalKwh.toFixed(3)} kWh`
        : `${formatAmps(ev.maxAmps, 2)} A · ${ev.maxAverageKw.toFixed(2)} kW`,
      labels.peakEventTime,
      ev.peakTimestampFormatted
    ],
    [
      labels.p95Demand,
      ev.percentile95Amps !== null ? `${formatAmps(ev.percentile95Amps)} A` : labels.notApplicable,
      labels.carriedToPage1,
      s.demandFloorApplied
        ? `${formatAmps(s.evaluatedExistingAmps)} A (${s.effectiveAdjustmentPercent}%, ${model.lang === 'fr' ? 'plancher au pic' : 'floored at peak'})`
        : `${formatAmps(s.evaluatedExistingAmps)} A (${s.effectiveAdjustmentPercent}%)`
    ]
  ];

  const evRowH = 22;
  const evHalfW = CONTENT_WIDTH / 2;
  p2.rect(MARGIN_X, y2, CONTENT_WIDTH, evRows.length * evRowH, {
    fill: COLOR_WHITE,
    stroke: COLOR_BORDER,
    lineWidth: 0.65
  });
  p2.line(MARGIN_X + evHalfW, y2, MARGIN_X + evHalfW, y2 + evRows.length * evRowH, {
    stroke: COLOR_BORDER,
    lineWidth: 0.55
  });

  evRows.forEach(([k1, v1, k2, v2], idx) => {
    const ry = y2 + idx * evRowH;
    if (idx % 2 === 1) {
      p2.rect(MARGIN_X + 0.5, ry, CONTENT_WIDTH - 1, evRowH, { fill: COLOR_FILL_SUBTLE });
    }
    if (idx > 0) {
      p2.line(MARGIN_X, ry, MARGIN_X + CONTENT_WIDTH, ry, { stroke: COLOR_RULE_LIGHT, lineWidth: 0.5 });
    }
    p2.text(k1, MARGIN_X + 6, ry + 8.5, { size: 6.7, font: 'F2', color: COLOR_MUTED, maxWidth: evHalfW - 12 });
    p2.text(v1, MARGIN_X + 6, ry + 18, { size: 7.7, font: 'F2', color: COLOR_TEXT, maxWidth: evHalfW - 12 });

    p2.text(k2, MARGIN_X + evHalfW + 6, ry + 8.5, {
      size: 6.7,
      font: 'F2',
      color: COLOR_MUTED,
      maxWidth: evHalfW - 12
    });
    p2.text(v2, MARGIN_X + evHalfW + 6, ry + 18, { size: 7.7, font: 'F2', color: COLOR_TEXT, maxWidth: evHalfW - 12 });
  });

  y2 += evRows.length * evRowH + 10;

  // Section 8: Data-Quality Limitations & Notices (dynamically sized to avoid excessive empty box space).
  y2 = p2.sectionHeading(labels.sec8Title, y2, labels.sec8Tag);
  const dqBoxTop = y2;
  const hasDerAlert = hasBidirectionalIndicator(ev.bidirectionalFlags);
  const wrappedNotes: string[][] = [];
  let measuredDqH = 8;
  const limitedNotes = ev.dataQualityNotes.slice(0, 5);
  for (let noteIdx = 0; noteIdx < limitedNotes.length; noteIdx += 1) {
    const note = limitedNotes[noteIdx];
    const noteFont: FontKey = hasDerAlert && noteIdx < 2 ? 'F2' : 'F1';
    const lines = wrapText(note, CONTENT_WIDTH - 21, 7.2, noteFont, 2);
    const blockH = lines.length * 9.2 + 3;
    if (measuredDqH + blockH > 104) break;
    wrappedNotes.push(lines);
    measuredDqH += blockH;
  }
  const dqBoxHeight = Math.max(30, measuredDqH + 4);
  p2.rect(MARGIN_X, dqBoxTop, CONTENT_WIDTH, dqBoxHeight, {
    fill: COLOR_FILL_SUBTLE,
    stroke: COLOR_BORDER,
    lineWidth: 0.6
  });
  if (hasDerAlert) {
    p2.rect(MARGIN_X, dqBoxTop, 3.5, dqBoxHeight, { fill: COLOR_ALERT });
  }
  let dqY = dqBoxTop + 11;
  for (let noteIdx = 0; noteIdx < wrappedNotes.length; noteIdx += 1) {
    const lines = wrappedNotes[noteIdx];
    const highlightNote = hasDerAlert && noteIdx < 2;
    p2.text('•', MARGIN_X + 7, dqY, { size: 7.2, font: 'F2', color: highlightNote ? COLOR_ALERT : COLOR_NAVY });
    lines.forEach((line, idx) => {
      p2.text(line, MARGIN_X + 15, dqY + idx * 9.2, {
        size: 7.2,
        font: highlightNote ? 'F2' : 'F1',
        color: highlightNote ? COLOR_ALERT : COLOR_TEXT
      });
    });
    dqY += lines.length * 9.2 + 3;
  }

  y2 = dqBoxTop + dqBoxHeight + 10;

  // Section 9: Print-Optimized Historical Demand Profile (expands cleanly into remaining vertical space).
  y2 = p2.sectionHeading(labels.sec9Title, y2, labels.sec9Tag);
  const sec10Reserve = 58;
  const chartHeight = Math.max(290, MAX_BODY_Y - sec10Reserve - y2);
  drawDemandVectorChart(p2, y2, chartHeight, model, labels);
  y2 += chartHeight + 10;

  // Section 10: Evidence Integrity & Lock Notice.
  if (y2 + 48 <= MAX_BODY_Y) {
    p2.rect(MARGIN_X, y2, CONTENT_WIDTH, 48, { fill: COLOR_FILL_SUBTLE, stroke: COLOR_BORDER, lineWidth: 0.6 });
    p2.text(labels.sec10Title.toUpperCase(), MARGIN_X + 7, y2 + 11, {
      size: 7.1,
      font: 'F2',
      color: COLOR_NAVY
    });
    p2.wrappedText(labels.sec10Body, MARGIN_X + 7, y2 + 21, CONTENT_WIDTH - 14, {
      size: 6.7,
      font: 'F1',
      color: COLOR_MUTED,
      lineHeight: 8.6,
      maxLines: 3
    });
  }

  // Draw crisp stroke-only field borders on the page canvas behind every AcroForm widget
  // so empty and filled fields stay clearly defined across all viewers and grayscale prints.
  for (const field of fields) {
    pages[field.pageIndex]?.rect(field.x, field.topY, field.width, field.height, {
      stroke: COLOR_FIELD_BORDER,
      lineWidth: 0.6
    });
  }

  // Stamp running footers on every page now that total page count is final.
  const totalPages = pages.length;
  pages.forEach((page, idx) => {
    drawFooter(page, labels, idx + 1, totalPages);
  });

  // =========================================================================
  // SERIALIZE PDF 1.7 WITH ACROFORM WIDGETS + APPEARANCE STREAMS
  // =========================================================================
  const headerBytes = new Uint8Array([
    0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, // %PDF-1.7\n
    0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a // binary comment marker
  ]);

  const objects: Map<number, Uint8Array> = new Map();
  let nextObjId = 1;
  const allocId = () => nextObjId++;

  const catalogId = allocId();
  const pagesId = allocId();
  const fontRegularId = allocId();
  const fontBoldId = allocId();
  const fontObliqueId = allocId();

  objects.set(
    fontRegularId,
    encoder.encode(
      `${fontRegularId} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n`
    )
  );
  objects.set(
    fontBoldId,
    encoder.encode(
      `${fontBoldId} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n`
    )
  );
  objects.set(
    fontObliqueId,
    encoder.encode(
      `${fontObliqueId} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>\nendobj\n`
    )
  );

  // Allocate page and content object IDs first so widgets can reference /P <pageId> 0 R.
  const pageIds = pages.map(() => allocId());
  const contentIds = pages.map(() => allocId());
  const annotsByPage: number[][] = pages.map(() => []);
  const allFieldIds: number[] = [];

  for (const field of fields) {
    const widgetId = allocId();
    const apStreamId = allocId();
    allFieldIds.push(widgetId);
    annotsByPage[field.pageIndex].push(widgetId);

    const apContent = buildWidgetAppearanceStream(field);
    const apBytes = encoder.encode(apContent);
    const apResources = `<< /Font << /Helv ${fontRegularId} 0 R /HelvB ${fontBoldId} 0 R >> >>`;
    objects.set(
      apStreamId,
      concatBytes(
        encoder.encode(
          `${apStreamId} 0 obj\n<< /Type /XObject /Subtype /Form /FormType 1 /BBox [0 0 ${fmt(field.width)} ${fmt(field.height)}] /Resources ${apResources} /Length ${apBytes.length} >>\nstream\n`
        ),
        apBytes,
        encoder.encode('\nendstream\nendobj\n')
      )
    );

    const rectBottom = pdfY(field.topY + field.height);
    const rectTop = pdfY(field.topY);
    const rectStr = `[${fmt(field.x)} ${fmt(rectBottom)} ${fmt(field.x + field.width)} ${fmt(rectTop)}]`;
    const ff = field.fieldType === 'Ch' ? 131072 : field.multiline ? 4096 : 0;
    const da = `(/Helv ${fmt(field.fontSize ?? 8.2)} Tf ${fmt(COLOR_TEXT[0])} ${fmt(COLOR_TEXT[1])} ${fmt(COLOR_TEXT[2])} rg)`;
    const optEntry =
      field.fieldType === 'Ch' && field.options?.length
        ? ` /Opt [${field.options.map((o) => encodePdfTextString(o)).join(' ')}]`
        : '';

    const widgetDict =
      `${widgetId} 0 obj\n<< /Type /Annot /Subtype /Widget` +
      ` /FT /${field.fieldType}` +
      ` /T (${field.name})` +
      ` /TU ${encodePdfTextString(field.tooltip)}` +
      ` /V ${encodePdfTextString(field.value)}` +
      ` /DV ${encodePdfTextString(field.defaultValue)}` +
      ` /Ff ${ff}` +
      optEntry +
      ` /Rect ${rectStr}` +
      ` /P ${pageIds[field.pageIndex]} 0 R` +
      ` /F 4` +
      ` /DA ${da}` +
      ` /BS << /W 0.65 /S /S >>` +
      ` /MK << /BC [${fmt(COLOR_FIELD_BORDER[0])} ${fmt(COLOR_FIELD_BORDER[1])} ${fmt(COLOR_FIELD_BORDER[2])}] /BG [${fmt(COLOR_FIELD_BG[0])} ${fmt(COLOR_FIELD_BG[1])} ${fmt(COLOR_FIELD_BG[2])}] >>` +
      ` /AP << /N ${apStreamId} 0 R >>` +
      ` >>\nendobj\n`;
    objects.set(widgetId, encoder.encode(widgetDict));
  }

  const pageResources = `<< /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R /F3 ${fontObliqueId} 0 R >> >>`;

  pages.forEach((page, idx) => {
    const contentStream = encoder.encode(page.commands.join('\n'));
    const cid = contentIds[idx];
    const pid = pageIds[idx];

    objects.set(
      cid,
      concatBytes(
        encoder.encode(`${cid} 0 obj\n<< /Length ${contentStream.length} >>\nstream\n`),
        contentStream,
        encoder.encode('\nendstream\nendobj\n')
      )
    );

    const annotsEntry = annotsByPage[idx].length
      ? ` /Annots [${annotsByPage[idx].map((id) => `${id} 0 R`).join(' ')}]`
      : '';
    objects.set(
      pid,
      encoder.encode(
        `${pid} 0 obj\n<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources ${pageResources} /Contents ${cid} 0 R${annotsEntry} >>\nendobj\n`
      )
    );
  });

  objects.set(
    pagesId,
    encoder.encode(
      `${pagesId} 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>\nendobj\n`
    )
  );

  const acroFormDict =
    `/AcroForm << /Fields [${allFieldIds.map((id) => `${id} 0 R`).join(' ')}]` +
    ` /NeedAppearances true` +
    ` /DR << /Font << /Helv ${fontRegularId} 0 R /HelvB ${fontBoldId} 0 R >> >>` +
    ` /DA (/Helv 8.5 Tf ${fmt(COLOR_TEXT[0])} ${fmt(COLOR_TEXT[1])} ${fmt(COLOR_TEXT[2])} rg) >>`;

  objects.set(
    catalogId,
    encoder.encode(`${catalogId} 0 obj\n<< /Type /Catalog /Pages ${pagesId} 0 R ${acroFormDict} >>\nendobj\n`)
  );

  // Assemble deterministic xref table with exact byte offsets.
  const bodyParts: Uint8Array[] = [headerBytes];
  const offsets: number[] = [];
  let position = headerBytes.length;
  const totalObjects = nextObjId - 1;

  for (let id = 1; id <= totalObjects; id += 1) {
    const objBytes = objects.get(id);
    if (!objBytes) {
      throw new Error(`Missing PDF object ${id}.`);
    }
    offsets[id] = position;
    bodyParts.push(objBytes);
    position += objBytes.length;
  }

  const xrefStart = position;
  let xref = `xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= totalObjects; id += 1) {
    xref += `${offsets[id].toString().padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${totalObjects + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  bodyParts.push(encoder.encode(xref));

  return concatBytes(...bodyParts);
}

export function buildEngineeringPdfBlob(model: EngineeringReportModel): Blob {
  const bytes = buildEngineeringPdfBytes(model);
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}
