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

export interface AnalysisState {
  source: AnalysisSource;
  data: IntervalDatum[];
  manualPeak?: ManualPeakEstimate | null;
  mode?: UploadMode;
  sourceFileName?: string;
  sourceFormat?: 'csv' | 'excel' | 'xml';
  parseWarning?: string;
  parseWarnings?: string[];
}

export interface CsvPreview {
  columns: string[];
  rows: Record<string, string | undefined>[];
  warning?: string;
  warnings?: string[];
  discardedRowCount?: number;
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
