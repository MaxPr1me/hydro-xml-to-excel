export type IntervalUnit = 'kWh' | 'kW' | 'Amps';
export type UploadMode = 'flexible' | 'ns-power-smoc';

export type JurisdictionId =
  | 'CEC'
  | 'AB'
  | 'BC'
  | 'MB'
  | 'NB'
  | 'NL'
  | 'NS'
  | 'NT'
  | 'NU'
  | 'ON'
  | 'PE'
  | 'QC'
  | 'SK'
  | 'YT';

export interface IntervalDatum {
  timestamp: Date;
  value: number; // original measurement
  unit: IntervalUnit;
  amps: number; // derived amps
  voltage: number;
  intervalMinutes: number;
}

export type AnalysisSource = 'none' | 'file' | 'manual';

export interface ManualPeakEstimate {
  kwh: number;
  intervalMinutes: number;
  voltage: 120 | 208 | 240;
  amps: number;
}

export interface BidirectionalFlags {
  /** Green Button XML contains a reverse export stream (flowDirection === 19) with any value > 0. */
  hasReverseExportStream: boolean;
  /** Peak reverse export current in Amps (informational only — never alters demonstrated import demand). */
  peakReverseExportAmps?: number;
  /** Peak reverse export average power in kW (informational only). */
  peakReverseExportKw?: number;
  /** Number of reverse export intervals with value > 0 (Green Button flowDirection === 19). */
  reverseExportIntervalCount?: number;
  /** Green Button flowDirection === 4 stream or CSV/XLSX/SMOC mapped values contain any reading < 0. */
  hasNegativeNetValues: boolean;
  /** Number of intervals with value < 0 (Green Button flowDirection === 4 or mapped CSV/XLSX/SMOC values). */
  negativeIntervalCount?: number;
  /** CSV/XLSX mapped value column header matches /\bnet(?:te)?\b/i. */
  isNetLabelledColumn: boolean;
  /** Name of the matched net-labelled column when isNetLabelledColumn is true. */
  netColumnName?: string;
  /** True when >15% of imported intervals are exactly 0 alongside reverse export, negative net, or net-column indicators. */
  highZeroImportRatio: boolean;
  /** Fraction (0..1) of imported intervals equal to 0 when bidirectional/DER indicators are present. */
  zeroImportRatio?: number;
}

export interface AnalysisState {
  source: AnalysisSource;
  data: IntervalDatum[];
  manualPeak?: ManualPeakEstimate | null;
  mode?: UploadMode;
  sourceFileName?: string;
  sourceFormat?: 'csv' | 'excel' | 'xml';
  parseWarning?: string;
  parseWarnings?: string[];
  bidirectionalFlags?: BidirectionalFlags;
}

export interface CsvPreview {
  columns: string[];
  rows: Record<string, string | undefined>[];
  warning?: string;
  warnings?: string[];
  discardedRowCount?: number;
  bidirectionalFlags?: BidirectionalFlags;
}

export interface ColumnMapping {
  timeColumn: string;
  valueColumn: string;
  unit: IntervalUnit;
  voltage: 120 | 208 | 240;
}

export interface DemandStats {
  cadenceMinutes: number;
  maxAmps: number;
  percentile95: number;
  start: Date;
  end: Date;
}

export type ProposedLoadType =
  | 'heat-pump'
  | 'supplementary-heat'
  | 'backup-heat'
  | 'ev-charger'
  | 'removed-baseboards'
  | 'electric-space-heating'
  | 'hot-tub-pool'
  | 'water-heater'
  | 'electric-range'
  | 'dryer-appliance'
  | 'air-conditioner'
  | 'removed-other'
  | 'custom';

export type LoadInputUnit = 'A' | 'kW' | 'W' | 'tons' | 'BTU/h';

export interface LoadEntry {
  id: string;
  name: string;
  amps: number;
  /**
   * Metadata flag indicating continuous-duty equipment presets. Service calculations do not apply
   * an extra 1.25x multiplier to this flag; enter nameplate MCA / rated amps with CEC demand factors
   * (`demandFactorPercent`) and use main-breaker loading controls (CEC Rule 8-104) instead.
   */
  continuous: boolean;
  /** Structured residential load category driving code guidance and defaults. */
  loadType?: ProposedLoadType;
  /** Optional raw value entered by the user (undefined when input is left blank). */
  inputValue?: number;
  /** Unit used for inputValue (defaults to 'A'). */
  inputUnit?: LoadInputUnit;
  /** Optional demand factor percentage applied to the load nameplate amps (defaults to 100%). */
  demandFactorPercent?: number;
  /**
   * When true, the load is controlled by a compliant EVEMS / Energy Management System
   * (CEC/OESC Rule 8-106 11) & Rule 8-500) or non-coincident interlock (Rule 8-106 2)/3)),
   * setting its service-calculation contribution to 0 A while retaining nameplate amps for documentation.
   */
  loadManagedZero?: boolean;
  /** Optional engineering or code reference note (e.g., "CEC 8-200 1)a)v)"). */
  notes?: string;
}

export interface PanelInputs {
  serviceRating: number;
  mainBreaker: number;
  breakerLoadingEnabled: boolean;
  breakerLoadingPercent: number;
  busRating: number;
  voltage: 120 | 208 | 240;
  existingLoads: LoadEntry[];
  newLoads: LoadEntry[];
  existingAdjustmentEnabled: boolean;
  existingAdjustmentPercent: number;
}

export interface PanelVerdict {
  diversifiedLoad: number;
  availableMargin: number;
  status: 'OK' | 'Upgrade';
  message: string;
  proposedLoads: Array<
    Pick<
      LoadEntry,
      'name' | 'amps' | 'continuous' | 'loadType' | 'inputValue' | 'inputUnit' | 'demandFactorPercent' | 'loadManagedZero' | 'notes'
    >
  >;
}

export interface ReportAdminPrefill {
  projectAddress?: string;
  permitReference?: string;
  siteContact?: string;
  descriptionOfWork?: string;
  utilityName?: string;
  utilityOther?: string;
  dataSourceDescription?: string;
  preparerName?: string;
  preparerOrganization?: string;
  preparerRole?: string;
  preparerRoleOther?: string;
  preparerLicence?: string;
  administrativeNotes?: string;
}
