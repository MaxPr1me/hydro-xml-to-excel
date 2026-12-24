import { createContext, useContext } from 'react';

export type Language = 'en' | 'fr';

type Copy = typeof en;

const formatFrInt = (raw: string) => {
  const num = Number(raw.replace(/,/g, ''));
  return Number.isFinite(num) ? num.toLocaleString('fr-CA').replace(/[\u00a0\u202f]/g, ' ') : raw;
};

const formatFrDecimal = (raw: string) => raw.replace('.', ',');

export const en = {
  locale: 'en-CA',
  colon: ': ',
  organization: 'CanmetENERGY-Ottawa',
  toolName: 'LEEP’s SPARK Tool',
  subtitle: 'System for Peak Amperage from Real kWh',
  sparkLong: 'SPARK – Système pour la Pointe d’Ampérage à partir des Relevés en kWh',
  heroParagraph:
    'SPARK is a data-driven analysis tool developed by CanmetENERGY-Ottawa to support electrification retrofits in Canadian homes. Using historical interval meter data, SPARK calculates peak amperage and demonstrated demand so contractors can determine whether a main electrical panel actually requires an upgrade. By relying on real kWh consumption data rather than conservative assumptions, SPARK helps homeowners, utilities, and programs avoid unnecessary panel upgrades.',
  heroTagline: 'Real data. Real peaks. Smarter panel decisions.',
  languageToggle: 'Français',
  logoAlt: 'SPARK load profile logo',
  nav: { upload: 'Upload & validate', results: 'Results' },
  units: { amps: 'Amps' },
  footer: {
    pwa: 'Installable PWA · Works offline after first load.',
    license: 'License',
    contact: 'Safety and support contact',
    contactValue: 'leep [at] nrcan-rncan [dot] gc [dot] ca'
  },
  home: {
    calloutLabel: 'Interval data workflow',
    calloutHeading: 'Keep electrification projects moving with real kWh data.',
    calloutParagraph:
      'Confirm whether an electrical panel has the headroom needed for electrification projects. Import CSV, XLSX, or Green Button XML data, align the columns, and unlock the demand chart plus calculator.',
    bulletPoints: [
      'Validate cadence and units before relying on the data.',
      'Pick Flexible mode for generic interval data or NS Power SMOC mode to auto-read timestamps and Max A columns.',
      'Plot a year of amps or kilowatt-hours to catch spikes and seasonal trends.',
      'Summarize diversified loads plus proposed appliances in one report.'
    ],
    summaryPrefix: 'Data OK!',
    summaryCoverageIntro: 'intervals covering',
    summaryPeakIntro: 'One-year peak demand hit',
    summaryPeakUnits: 'A.',
    noFile: 'No file handy?',
    jumpTitle: 'Jump straight to the calculator',
    jumpBody: 'Enter a verified peak kWh value and cadence to run the calculator without uploading a file.',
    manualToggle: 'Use a manual peak instead',
    manualToggleHelp: 'Check to reveal fields for a customer-provided peak reading.',
    peakInput: 'Peak interval energy (kWh)',
    peakPlaceholder: 'e.g. 3.25',
    cadenceInput: 'Interval cadence',
    voltageInput: 'Service voltage',
    manualButton: 'Use manual peak',
    manualError: 'Enter a positive number for the peak kWh value.',
    manualDisclaimer:
      'Disclaimer: This path never generates a graph. Include proof of the interval reading when submitting results.'
  },
  uploader: {
    uploadType: 'Upload CSV, XLSX, or Green Button XML files.',
    flexibleTitle: 'Flexible interval data',
    flexibleDescription: 'CSV, XLSX, or Green Button XML with configurable timestamp/value mapping.',
    smocTitle: 'NS Power SMOC data',
    smocDescription: 'Dedicated XLSX parser that reads Interval Period End Timestamp Local and Max A fields.',
    dragTitle: 'Drag and drop interval data',
    dragFlexible: 'CSV, XLSX, or Green Button XML files are accepted.',
    dragSmoc: 'NS Power SMOC XLSX files (first worksheet).',
    modePrefix: 'Mode:',
    browse: 'Browse files',
    parsing: 'Parsing…'
  },
  mapper: {
    title: 'Map your columns',
    subtitle: 'Choose the timestamp and measurement fields.',
    helpLabel: 'Help for column mapping',
    time: 'Time column',
    value: 'Value column',
    units: 'Units',
    voltage: 'System voltage',
    voltageHint: '(240 V recommended)',
    continue: 'Continue',
    cadenceNote: 'We check cadence (15, 30, or 60 minute) automatically.',
    columnFallback: (index: string) => `Column ${index}`,
    closeHelp: 'Close help'
  },
  results: {
    unlock: 'Upload interval data or use the manual peak option to unlock the calculator.',
    noGraph: 'No interval data provided – graph not available.',
    noGraphBody: 'The customer-supplied peak value enables the calculator, but no demand profile image is generated.',
    smocBanner:
      'NS Power SMOC mode: intervals come from Interval Period End Timestamp Local, and amperage uses the maximum of Max A(a) and Max A(c).',
    manualBanner:
      'Strong disclaimer: No interval data was uploaded. Peak amperage is derived from user-entered kWh and is unverified.',
    derActiveTitle: 'Warning: Solar PV, battery storage, or bidirectional power flow detected',
    derNetColumnTitle: 'Notice: Net-labelled consumption column detected — verify solar PV or battery storage',
    derActiveSummary:
      'Active reverse export or negative net electricity readings were found in this file. Behind-the-meter solar PV, battery storage, or bidirectional inverter/V2G systems may have masked peak building loads during the metering period.',
    derNetColumnSummary: (columnName: string) =>
      `The mapped value column (“${columnName}”) is labelled as net consumption. Even without negative readings, utility net exports may clamp exports to 0 kWh or reflect behind-the-meter solar PV or battery storage that masked peak building loads.`,
    derGrossDemandNote:
      'Grid-import and net-exchange meter data does not equal gross building demand and cannot reconstruct peak household load when solar generation is absent (night, clouds, winter) or a battery is depleted/offline.',
    derConfirmAhjNote:
      'Confirm actual gross building demand, service/panel sizing, and applicable CEC/NEC backfeed and interconnection rules with a qualified electrician and the Authority Having Jurisdiction (AHJ).',
    derPeakExportInfo: (amps: string, kw: string) =>
      `Peak reverse export observed: ${amps} A (${kw} kW) — informational only; demonstrated import demand calculation was not modified.`,
    derFlagReverseStream: (count: string) =>
      `Green Button reverse export stream (flowDirection=19) with ${count} positive export intervals`,
    derFlagNegativeNet: (count: string) =>
      `Negative net-exchange readings detected in ${count} intervals`,
    derFlagNetColumn: (columnName: string) =>
      `Value column labelled as net consumption (“${columnName}”)`,
    derFlagHighZeroImport: (pct: string) =>
      `${pct}% of imported intervals recorded exactly 0 alongside export indicators (consistent with behind-the-meter offset)`
  },
  crash: {
    title: 'Something went wrong',
    body: 'The tool ran into an unexpected error while displaying this page. Reload the page to try again.',
    reload: 'Reload page'
  },
  chart: {
    title: 'Demand profile',
    peakLine: 'One-year peak',
    percentile: '95th percentile',
    view: 'View',
    cadenceBadge: (minutes: number) => `${minutes}-minute cadence`,
    cadenceValue: (minutes: number) => `${minutes} minute`,
    download: 'Download demand profile image',
    demandChart: 'Demand chart',
    coverage: 'Coverage',
    dataQuality: 'Data quality',
    intervals: 'intervals',
    completenessValue: (actual: string, expected: string, pct: string) =>
      `${actual} / ${expected} intervals (${pct}%)`,
    completenessDetail: (missing: string, maxGapHours: number | null) =>
      maxGapHours !== null && maxGapHours >= 1
        ? `${missing} missing · max gap ${Math.round(maxGapHours)} h`
        : `${missing} missing`,
    unableExport: 'Unable to export the demand profile.',
    peakMarker: 'Peak'
  },
  calculator: {
    title: 'Panel calculator',
    manualIntro: 'Using a user-entered peak interval. Treat these results as provisional.',
    autoIntro: 'Starting from the one-year peak demand, apply adjustment factor and breaker loading.',
    helpLabel: 'Help for panel calculator',
    serviceSize: 'Service size',
    mainBreaker: 'Main breaker',
    breakerLoading: 'Breaker loading?',
    breakerLoadingInfoLabel: 'About breaker loading',
    breakerLoadingHelp:
      'Ontario and BC use 100% breaker loading for demonstrated load. Nova Scotia uses 80% breaker loading.',
    existingLoad: 'Existing load',
    proposedLoads: 'Proposed loads',
    adjustmentFactor: 'Adjustment factor',
    adjustmentFactorInfoLabel: 'About adjustment factor',
    adjustmentFactorHelp:
      'Ontario and BC use a 125% adjustment factor when using hourly (60-minute) kWh data.',
    diversifiedTotal: 'Diversified total',
    adjustedTo: 'adjusted to',
    flooredAtPeak: (peakAmps: string) => `floored at ${peakAmps} A observed peak`,
    baselineLockedHint: 'Locked to the measured peak demand from your data.',
    addLoad: 'Add load',
    loadTypeLabel: 'Load type',
    sizingGuideLabel: 'Sizing guide & reference table',
    loadPlaceholder: 'Manufacturer & model ID (optional)',
    loadNameLabel: 'Manufacturer / model or label',
    loadAmpsLabel: 'Load amperage',
    loadValueLabel: 'Known rating / capacity',
    removedAmpsLabel: 'Removed amperage (−A credit)',
    removedValueLabel: 'Removed rating (−credit)',
    loadUnitLabel: 'Load unit',
    convertedAmpsHint: (amps: string, voltage: number) => `= ${amps} A @ ${voltage} V`,
    screeningAmpsHint: (amps: string) => `= ${amps} A (screening estimate — replace with nameplate MCA when known)`,
    typicalNotIncludedHint: 'Typical example in grey — enter a number to include in calculation.',
    enterValueBadge: 'Enter a value (not counted)',
    demandFactorLabel: 'Demand factor (%)',
    loadNotesLabel: 'Code / basis note (optional)',
    loadNotesPlaceholder: 'e.g. Nameplate MCA / CEC 8-200',
    effectiveContribution: 'Calculated contribution',
    zeroManagedBadge: '0 A (controlled / interlocked)',
    removalCreditBadge: 'Credit (−A)',
    breakerLoadingPercentLabel: 'Breaker loading percentage',
    adjustmentFactorPercentLabel: 'Adjustment factor percentage',
    remove: 'Remove',
    availableMargin: 'Available margin',
    alwaysConfirm: 'Always confirm with local code (CEC/NEC) and utility rules.',
    nonComplianceNote:
      'Screening calculation only — does not declare regulatory compliance or eliminate service upgrade requirements without field and AHJ verification.',
    effectiveCapacity: 'Effective main breaker capacity',
    capacityDetail: (effectiveAmps: string, limitingAmps: number, percent: number) =>
      `${effectiveAmps} A (capped by ${limitingAmps} A service/breaker) at ${percent}%.`,
    entered: 'entered',
    afterAdjustment: 'after adjustment',
    additions: 'Proposed additions',
    statusOk: 'Within evaluated capacity',
    statusUpgrade: 'Exceeds evaluated capacity',
    customOverrideNotice: 'Custom assumptions active (differs from jurisdiction defaults).',
    restoreDefaults: 'Restore jurisdiction defaults',
    reassessedNotice: (jurisdictionName: string, adjPercent: number, breakerPercent: number) =>
      `Jurisdiction switched to ${jurisdictionName}: defaults set to ${adjPercent}% historical adjustment and ${breakerPercent}% breaker loading. Existing data and entered loads were kept.`,
    dismissNotice: 'Dismiss'
  },
  jurisdiction: {
    stepLabel: 'Step 1 · Jurisdiction',
    title: 'Select province or territory',
    subtitle:
      'Choose where the electrical service is located to apply verified code references, terminology, defaults, and report wording.',
    selectLabel: 'Province, territory, or code scope',
    groupGeneral: 'General / Canada-wide',
    groupProvinces: 'Provinces',
    groupTerritories: 'Territories',
    authorityLabel: 'Authority',
    codeLabel: 'Adopted code / reference',
    defaultsLabel: 'Default assumptions',
    defaultsSummary: (adjPercent: number, breakerPercent: number) =>
      `${adjPercent}% historical adjustment · ${breakerPercent}% breaker loading`,
    verifiedBadge: 'Verified provincial bulletin',
    fallbackBadge: 'General CEC fallback — verify with AHJ',
    switchLabel: 'Active jurisdiction',
    switchHint: 'Switch jurisdiction anytime to reassess calculations and references without re-uploading data.',
    guidanceToggle: 'Jurisdiction guidance & regulatory references',
    referencesHeading: 'Applicable regulatory references',
    verificationsHeading: 'Required verifications',
    smocAvailableHint: 'NS Power SMOC XLSX mode is available below for Nova Scotia interval exports.'
  },
  report: {
    title: 'Summary report',
    subtitle: 'Export a print-ready, fillable AcroForm engineering calculation sheet.',
    download: 'Download fillable PDF report',
    pdfInfoNote:
      'Generates a 2-page US Letter fillable PDF (adds continuation pages only if needed) with locked calculations, editable administrative/sign-off fields, and a vector demand profile.',
    prefillToggle: 'Optional: pre-fill administrative & preparer details before download',
    prefillHint:
      'Leave blank to fill directly inside Adobe Acrobat Reader or your browser PDF viewer after downloading.',
    prefillProjectAddress: 'Project / site address',
    prefillPermitRef: 'Permit reference (if applicable)',
    prefillSiteContact: 'Site owner / contact',
    prefillWorkDescription: 'Description of proposed work',
    prefillUtility: 'Electrical utility / LDC',
    prefillUtilityOther: 'Other utility / data source',
    prefillPreparerName: 'Preparer name',
    prefillPreparerOrg: 'Organization / company',
    prefillPreparerRole: 'Role / qualification',
    prefillPreparerRoleOther: 'If other (specify)',
    prefillPreparerLicence: 'Licence / registration no. (optional)',
    prefillAdminNotes: 'Administrative / permit notes',
    coverage: 'Coverage',
    cadence: 'Cadence',
    cadenceData: (minutes: number) => `${minutes}-minute data`,
    manualCadenceValue: (minutes: number) => `${minutes}-minute`,
    notAvailable: 'n/a',
    peakAmps: 'Peak amps',
    verdict: 'Conclusion',
    margin: 'margin',
    manualPeak: 'Manual peak (kWh)',
    manualCadence: 'Manual cadence',
    manualAmps: 'Manual amps',
    noLoads: 'No proposed loads were added to this scenario.',
    loadFallback: 'Load',
    peakReverseExport: 'Peak reverse export (info)',
    peakReverseExportNote: 'Informational only — import demand calculation unchanged',
    derDisclaimerActive:
      'Solar PV / battery / bidirectional flow warning: behind-the-meter generation or storage may have masked peak building loads. Grid-import data does not equal gross building demand — confirm service/panel sizing and CEC/NEC backfeed rules with an electrician and the AHJ.',
    derDisclaimerNetColumn:
      'Net-labelled data notice: confirm whether behind-the-meter solar PV or battery storage operated during this period. Grid-import data does not equal gross building demand — verify service/panel sizing and CEC/NEC backfeed rules with an electrician and the AHJ.',
    toolDisclaimer: 'Screening tool only — always confirm against code and utility requirements.',
    manualDisclaimer: 'Manual entry disclaimer: No interval data was uploaded. Provide source kWh documentation.'
  },
  help: {
    mapper:
      'Pick the column that holds time or timestamp values and the column with your measurement (kWh, kW, or amps). Knowing which column is time and which is the reading lets us build the demand profile automatically.',
    panel:
      'This calculator shows your service and main breaker sizes and lets you test extra loads like heat pumps, EV chargers, or ranges. For heat pumps, enter the Minimum Circuit Ampacity (MCA) from the nameplate to see if the panel can handle new equipment without an upgrade.'
  },
  // English values must match the source messages in src/lib, workers, and components exactly;
  // localizeError() uses them to look up the translation.
  messages: {
    smocExcelOnly: 'NS Power SMOC uploads must be Excel workbooks (.xlsx).',
    parsingSmoc: 'Parsing NS Power SMOC Excel data…',
    parsingExcel: 'Parsing Excel data…',
    parsingXml: 'Parsing XML data…',
    xmlRecognized: 'Recognized XML format — skipping manual mapping.',
    xmlAutoMapFailed: 'We could not auto-map the XML file. Map the columns manually to continue.',
    xmlFieldsNotDetected:
      'XML parsed, but we could not detect the timestamp and kWh fields. Map them manually to continue.',
    unableParseFile: 'Unable to parse the file.',
    unableReadFile: 'Unable to read the file.',
    excelTimeout: 'Excel parsing timed out. Try again or use a smaller file.',
    excelWorkerCrashed: 'Excel worker crashed.',
    unableParseExcel: 'Unable to parse the Excel file.',
    sheetJsFailed: 'SheetJS library failed to load.',
    noHeaders: 'No headers detected. Add column names to the first row.',
    noWorksheets: 'Workbook did not contain any worksheets.',
    worksheetUnreadable: 'Worksheet data could not be read.',
    worksheetEmpty: 'Worksheet is empty.',
    firstRowHeaders: 'The first row must include headers.',
    noTimestampColumn:
      'Could not find a timestamp column. Label the time field clearly (e.g., "Timestamp"), or ensure one column contains parseable dates.',
    noUsableRows: 'No usable rows were found in the first worksheet.',
    noValidXml: 'No valid data found in the XML file.',
    notEnoughData: 'Not enough data for analysis. At least one year of data is required.',
    noUsableSmocRows:
      'No usable NS Power SMOC rows were found. Confirm that timestamp and Max A columns contain valid data.',
    noIntervalEndColumn: 'Could not find an "Interval Period End Timestamp" column.',
    noMaxAColumns: 'Expected Max A(a) or Max A(c) columns to derive amperage.',
    smocGaps:
      'Detected off-grid timestamps that do not align with the expected cadence in the NS Power SMOC data. Check for irregular intervals or clock drift before retrying.',
    needRowsForCadence: 'Need at least a few rows with valid timestamps to understand the cadence.',
    cadenceUncomputable: 'Unable to compute cadence from the first rows. Check for duplicate or missing timestamps.',
    irregularIntervals:
      'Intervals appear irregular across the series (timestamps do not align with the detected cadence). Check for mixed cadences, clock drift, or malformed timestamps.',
    noRowsAfterParse: 'No rows remained after parsing.',
    needContinuousYear: 'Upload at least one continuous year of interval data.',
    noRecentData: 'No recent data points were found in the last year.',
    needRecent12Months: 'We need data covering the most recent 12 months to proceed.',
    invalidXml: 'Uploaded file contains invalid XML.',
    xmlDoctypeNotAllowed: 'Uploaded XML cannot contain DOCTYPE or entity declarations.',
    xmlNonElectricity:
      'Uploaded Green Button XML does not contain electricity data. Only electrical consumption feeds are supported.',
    xmlUnsupportedUnit:
      'Uploaded Green Button XML does not contain electrical energy readings in Watt-hours (Wh). Unsupported units (such as W, VArh, or VAh) cannot be imported automatically.',
    xmlCumulativeOnly:
      'Uploaded Green Button XML only contains cumulative register readings, which cannot be used as interval energy consumption.',
    xmlNoDeliveredStream:
      'Uploaded Green Button XML does not contain a delivered interval electricity consumption stream (only export, net, or cumulative register streams were found).',
    xmlAmbiguousStreams:
      'Uploaded Green Button XML contains multiple or conflicting ReadingType definitions without valid stream links and cannot be safely combined.',
    xmlMicroKwhAdjusted:
      'Utility compatibility adjustment applied: this Green Button XML declared powerOfTenMultiplier=-6 (micro-Wh), but its values were encoded in micro-kWh (1,000x larger). Verify the calculated peak against your utility bill.',
    xmlMixedDurations:
      'Mixed interval durations were detected within the selected Green Button stream; verify cadence and readings carefully.',
    pdfSectionRequired: 'At least one section is required to build the PDF.',
    unableGeneratePdf: 'Unable to generate the PDF report.',
    verdictOk: 'Demand appears to be within the main breaker allowance.',
    verdictServiceUpgrade: 'Service size increase required to match the main breaker rating.',
    verdictExceeds: 'Calculated load exceeds the effective main breaker capacity; consider an upgrade.',
    unableRenderChart: 'Unable to render chart image.',
    unablePrepareCanvas: 'Unable to prepare the export canvas.',
    rowLimit: (rows: string) =>
      `Only the first ${rows} rows were processed to keep the browser responsive on GitHub Pages.`,
    rowLimitRecent: (rows: string) =>
      `Only the most recent ${rows} rows were processed to keep the browser responsive on GitHub Pages.`,
    skippedInvalidRows: (count: string) =>
      `Skipped ${count} rows with invalid timestamps or non-numeric readings during import.`,
    timestepOverHour: (minutes: string) => `Data timestep is larger than 1 hour: ${minutes} minutes.`,
    timestepOver60: (minutes: string) => `Data timestep is larger than 60 minutes: ${minutes} minutes.`,
    unexpectedCadence: (expected: string, detected: string) =>
      `We expected ${expected}-minute data; detected ${detected}-minute cadence.`,
    insufficientCoverageDays: (missingDays: string, coveredDays: string) =>
      `Not enough data for analysis. At least one year of data is required (about ${missingDays} ${missingDays === '1' ? 'day' : 'days'} missing; ${coveredDays} ${coveredDays === '1' ? 'day' : 'days'} provided).`,
    staleDataWarning: (lastDate: string) =>
      `Historical data may be outdated: the latest reading is from ${lastDate} (more than 12 months ago). Calculations are supposed to use the latest year of utility data; confirm acceptance with the AHJ.`,
    xmlDuplicateResolved: (count: string) =>
      `Resolved ${count} ${count === '1' ? 'duplicate timestamp' : 'duplicate timestamps'} with conflicting values by keeping the highest reading.`,
    xmlMultipleStreams: (count: string) =>
      `Multiple eligible electricity streams (${count}) were found in this Green Button XML; the most complete stream was selected automatically.`,
    mixedCadence: (smaller: string, larger: string) =>
      `Mixed interval cadences detected across the series (both ${smaller}-minute and ${larger}-minute intervals). Upload a file with a single consistent cadence.`,
    insufficientCompleteness: (pct: string, actual: string, expected: string, minPct: string) =>
      `Interval data is too incomplete for analysis (${pct}% complete: ${actual} of ${expected} expected intervals; at least ${minPct}% is required).`,
    excessiveContiguousGap: (gapDays: string, maxDays: string) =>
      `Interval data has a contiguous missing gap of ${gapDays} days (maximum allowed is ${maxDays} days). Continuous 12-month coverage is required to establish demonstrated peak demand.`,
    completenessWarning: (pct: string, missing: string, expected: string) =>
      `Interval data completeness is ${pct}% (${missing} missing of ${expected} expected intervals). Confirm that missing readings do not coincide with peak demand.`,
    contiguousGapWarning: (gapHours: string) =>
      `Interval data contains a contiguous missing gap of ${gapHours} hours. Confirm with the AHJ that this gap did not occur during peak seasonal load.`
  }
};

export const fr: Copy = {
  locale: 'fr-CA',
  colon: ' : ',
  organization: 'CanmetÉNERGIE-Ottawa',
  toolName: 'Outil SPARK du LEEP',
  subtitle: 'Système pour la Pointe d’Ampérage à partir des Relevés en kWh',
  sparkLong: 'SPARK – Système pour la Pointe d’Ampérage à partir des Relevés en kWh',
  heroParagraph:
    'SPARK est un outil d’analyse fondé sur les données, développé par CanmetÉNERGIE-Ottawa pour appuyer les rénovations d’électrification dans les habitations canadiennes. À partir de données historiques de compteur à intervalles, SPARK calcule la pointe d’ampérage et la demande démontrée afin que les entrepreneurs puissent déterminer si un panneau électrique principal doit réellement être mis à niveau. En s’appuyant sur des données de consommation réelles en kWh plutôt que sur des hypothèses prudentes, SPARK aide les propriétaires, les services publics et les programmes à éviter des mises à niveau de panneau inutiles.',
  heroTagline: 'Données réelles. Pointes réelles. Décisions plus éclairées pour les panneaux.',
  languageToggle: 'English',
  logoAlt: 'Logo du profil de charge SPARK',
  nav: { upload: 'Téléverser et valider', results: 'Résultats' },
  units: { amps: 'Ampères' },
  footer: {
    pwa: 'Application Web installable · Fonctionne hors ligne après le premier chargement.',
    license: 'Licence',
    contact: 'Contact sécurité et soutien',
    contactValue: 'leep [at] nrcan-rncan [dot] gc [dot] ca'
  },
  home: {
    calloutLabel: 'Flux de travail des données intervalle',
    calloutHeading: 'Faites avancer les projets d’électrification avec des données kWh réelles.',
    calloutParagraph:
      'Confirmez si un panneau électrique dispose de la capacité nécessaire pour des projets d’électrification. Importez des données CSV, XLSX ou XML Green Button, associez les colonnes et activez le graphique de demande ainsi que le calculateur.',
    bulletPoints: [
      'Validez la cadence et les unités avant d’utiliser les données.',
      'Choisissez le mode Flexible pour les données d’intervalle génériques ou le mode NS Power SMOC afin de lire automatiquement les horodatages et les colonnes Max A.',
      'Tracez une année d’ampères ou de kWh pour repérer les pointes et tendances saisonnières.',
      'Résumez les charges diversifiées et les appareils proposés dans un seul rapport.'
    ],
    summaryPrefix: 'Données valides!',
    summaryCoverageIntro: 'intervalles couvrant',
    summaryPeakIntro: 'La pointe annuelle atteint',
    summaryPeakUnits: 'A.',
    noFile: 'Aucun fichier sous la main?',
    jumpTitle: 'Accéder directement au calculateur',
    jumpBody: 'Entrez une valeur kWh de pointe vérifiée et la cadence pour utiliser le calculateur sans fichier.',
    manualToggle: 'Utiliser plutôt une pointe manuelle',
    manualToggleHelp: 'Cochez pour afficher les champs de pointe fournie par le client.',
    peakInput: 'Énergie de pointe de l’intervalle (kWh)',
    peakPlaceholder: 'ex. 3.25',
    cadenceInput: 'Cadence d’intervalle',
    voltageInput: 'Tension de service',
    manualButton: 'Utiliser la pointe manuelle',
    manualError: 'Entrez une valeur kWh de pointe positive.',
    manualDisclaimer:
      'Avis : ce parcours ne génère jamais de graphique. Joignez la preuve de la lecture intervalle lors de la soumission.'
  },
  uploader: {
    uploadType: 'Téléversez des fichiers CSV, XLSX ou XML Green Button.',
    flexibleTitle: 'Données intervalle flexibles',
    flexibleDescription: 'CSV, XLSX ou XML Green Button avec mappage configurable horodatage/valeur.',
    smocTitle: 'Données SMOC de NS Power',
    smocDescription: 'Analyseur XLSX dédié lisant Interval Period End Timestamp Local et les champs Max A.',
    dragTitle: 'Glissez-déposez les données intervalle',
    dragFlexible: 'Les fichiers CSV, XLSX ou XML Green Button sont acceptés.',
    dragSmoc: 'Fichiers XLSX SMOC de NS Power (première feuille).',
    modePrefix: 'Mode :',
    browse: 'Parcourir les fichiers',
    parsing: 'Analyse…'
  },
  mapper: {
    title: 'Associer vos colonnes',
    subtitle: 'Choisissez les champs horodatage et mesure.',
    helpLabel: 'Aide pour l’association des colonnes',
    time: 'Colonne temporelle',
    value: 'Colonne de valeur',
    units: 'Unités',
    voltage: 'Tension du système',
    voltageHint: '(240 V recommandé)',
    continue: 'Continuer',
    cadenceNote: 'Nous vérifions automatiquement la cadence (15, 30 ou 60 minutes).',
    columnFallback: (index: string) => `Colonne ${index}`,
    closeHelp: 'Fermer l’aide'
  },
  results: {
    unlock: 'Téléversez des données intervalle ou utilisez l’option de pointe manuelle pour activer le calculateur.',
    noGraph: 'Aucune donnée intervalle fournie – graphique non disponible.',
    noGraphBody: 'La valeur de pointe fournie par le client active le calculateur, mais aucune image de profil ne sera générée.',
    smocBanner:
      'Mode SMOC de NS Power : les intervalles proviennent de Interval Period End Timestamp Local et l’ampérage utilise le maximum de Max A(a) et Max A(c).',
    manualBanner:
      'Avertissement important : aucune donnée intervalle n’a été téléversée. L’ampérage de pointe provient d’un kWh saisi par l’utilisateur et n’est pas vérifié.',
    derActiveTitle: 'Avertissement : solaire PV, stockage sur batterie ou flux bidirectionnel détecté',
    derNetColumnTitle: 'Avis : colonne de consommation nette détectée — vérifier la présence de solaire PV ou de batterie',
    derActiveSummary:
      'Des exportations inverses actives ou des relevés nets négatifs ont été détectés dans ce fichier. Une production solaire PV, une batterie ou un onduleur bidirectionnel/V2G derrière le compteur a pu masquer les pointes de charge du bâtiment durant la période mesurée.',
    derNetColumnSummary: (columnName: string) =>
      `La colonne de valeur associée (« ${columnName} ») est libellée comme consommation nette. Même sans valeurs négatives, les exportations nettes peuvent plafonner la réinjection à 0 kWh ou refléter une production solaire PV ou une batterie ayant masqué les pointes du bâtiment.`,
    derGrossDemandNote:
      'Les données d’importation ou d’échange net du compteur ne correspondent pas à la demande brute du bâtiment et ne permettent pas de reconstituer la pointe réelle sans solaire (nuit, nuages, hiver) ou lorsque la batterie est déchargée/hors ligne.',
    derConfirmAhjNote:
      'Confirmez la demande brute réelle, le dimensionnement du branchement/panneau et les règles de réinjection et d’interconnexion du CCÉ/NEC applicables auprès d’un électricien qualifié et de l’autorité compétente (AC).',
    derPeakExportInfo: (amps: string, kw: string) =>
      `Exportation inverse maximale observée : ${amps} A (${kw} kW) — à titre informatif seulement; le calcul de la demande importée démontrée n’a pas été modifié.`,
    derFlagReverseStream: (count: string) =>
      `Série d’exportation inverse Green Button (flowDirection=19) comptant ${count} intervalles d’exportation positifs`,
    derFlagNegativeNet: (count: string) =>
      `Relevés d’échange net négatifs détectés dans ${count} intervalles`,
    derFlagNetColumn: (columnName: string) =>
      `Colonne de mesure libellée comme consommation nette (« ${columnName} »)`,
    derFlagHighZeroImport: (pct: string) =>
      `${pct} % des intervalles importés enregistrent exactement 0 avec des indicateurs d’exportation (cohérent avec une compensation derrière le compteur)`
  },
  crash: {
    title: 'Un problème est survenu',
    body: 'L’outil a rencontré une erreur inattendue lors de l’affichage de cette page. Rechargez la page pour réessayer.',
    reload: 'Recharger la page'
  },
  chart: {
    title: 'Profil de demande',
    peakLine: 'Pointe annuelle',
    percentile: '95e centile',
    view: 'Vue',
    cadenceBadge: (minutes: number) => `Cadence de ${minutes} minutes`,
    cadenceValue: (minutes: number) => `${minutes} minutes`,
    download: 'Télécharger l’image du profil de demande',
    demandChart: 'Graphique de demande',
    coverage: 'Couverture',
    dataQuality: 'Qualité des données',
    intervals: 'intervalles',
    completenessValue: (actual: string, expected: string, pct: string) =>
      `${actual} / ${expected} intervalles (${pct} %)`,
    completenessDetail: (missing: string, maxGapHours: number | null) =>
      maxGapHours !== null && maxGapHours >= 1
        ? `${missing} manquants · écart max. ${Math.round(maxGapHours)} h`
        : `${missing} manquants`,
    unableExport: 'Impossible d’exporter le profil de demande.',
    peakMarker: 'Pointe'
  },
  calculator: {
    title: 'Calculateur de panneau',
    manualIntro: 'Pointe intervalle saisie par l’utilisateur. Traitez ces résultats comme provisoires.',
    autoIntro: 'À partir de la pointe annuelle, appliquez un facteur d’ajustement et le chargement du disjoncteur.',
    helpLabel: 'Aide pour le calculateur de panneau',
    serviceSize: 'Taille du service',
    mainBreaker: 'Disjoncteur principal',
    breakerLoading: 'Chargement du disjoncteur?',
    breakerLoadingInfoLabel: 'À propos du chargement du disjoncteur',
    breakerLoadingHelp:
      'L’Ontario et la Colombie-Britannique utilisent un chargement du disjoncteur de 100 % pour la charge démontrée. La Nouvelle-Écosse utilise un chargement du disjoncteur de 80 %.',
    existingLoad: 'Charge existante',
    proposedLoads: 'Charges proposées',
    adjustmentFactor: 'Facteur d’ajustement',
    adjustmentFactorInfoLabel: 'À propos du facteur d’ajustement',
    adjustmentFactorHelp:
      'L’Ontario et la Colombie-Britannique utilisent un facteur d’ajustement de 125 % avec des données horaires (60 minutes) en kWh.',
    diversifiedTotal: 'Total diversifié',
    adjustedTo: 'ajusté à',
    flooredAtPeak: (peakAmps: string) => `plancher à la pointe observée de ${peakAmps} A`,
    baselineLockedHint: 'Verrouillé sur la pointe mesurée provenant de vos données.',
    addLoad: 'Ajouter une charge',
    loadTypeLabel: 'Type de charge',
    sizingGuideLabel: 'Guide de dimensionnement et tableau de référence',
    loadPlaceholder: 'Fabricant et no de modèle (facultatif)',
    loadNameLabel: 'Fabricant / modèle ou libellé',
    loadAmpsLabel: 'Ampérage de la charge',
    loadValueLabel: 'Puissance / capacité connue',
    removedAmpsLabel: 'Ampérage retiré (crédit −A)',
    removedValueLabel: 'Valeur retirée (crédit −)',
    loadUnitLabel: 'Unité de la charge',
    convertedAmpsHint: (amps: string, voltage: number) => `= ${amps} A à ${voltage} V`,
    screeningAmpsHint: (amps: string) => `= ${amps} A (présélection — remplacer par le MCA de la plaque dès que connu)`,
    typicalNotIncludedHint: 'Exemple typique en gris — saisissez un nombre pour l’inclure au calcul.',
    enterValueBadge: 'Entrez une valeur (non comptée)',
    demandFactorLabel: 'Facteur de demande (%)',
    loadNotesLabel: 'Note / référence du code (facultatif)',
    loadNotesPlaceholder: 'ex. MCA plaque / CCÉ 8-200',
    effectiveContribution: 'Contribution calculée',
    zeroManagedBadge: '0 A (contrôlée / verrouillée)',
    removalCreditBadge: 'Crédit (−A)',
    breakerLoadingPercentLabel: 'Pourcentage de chargement du disjoncteur',
    adjustmentFactorPercentLabel: 'Pourcentage du facteur d’ajustement',
    remove: 'Retirer',
    availableMargin: 'Marge disponible',
    alwaysConfirm: 'Confirmez toujours avec les exigences du code local (CEC/NEC) et du service public.',
    nonComplianceNote:
      'Calcul de présélection seulement — ne certifie pas la conformité réglementaire ni l’absence de mise à niveau sans vérification sur place et approbation de l’AC.',
    effectiveCapacity: 'Capacité effective du disjoncteur principal',
    capacityDetail: (effectiveAmps: string, limitingAmps: number, percent: number) =>
      `${effectiveAmps} A (plafonnée par le service/disjoncteur de ${limitingAmps} A) à ${percent} %.`,
    entered: 'saisie',
    afterAdjustment: 'après ajustement',
    additions: 'Ajouts proposés',
    statusOk: 'Dans la capacité évaluée',
    statusUpgrade: 'Dépasse la capacité évaluée',
    customOverrideNotice: 'Hypothèses personnalisées actives (diffèrent des valeurs par défaut de la compétence).',
    restoreDefaults: 'Rétablir les valeurs par défaut',
    reassessedNotice: (jurisdictionName: string, adjPercent: number, breakerPercent: number) =>
      `Compétence changée pour ${jurisdictionName} : valeurs par défaut réglées à ${adjPercent} % d’ajustement historique et ${breakerPercent} % de chargement du disjoncteur. Vos données et charges saisies ont été conservées.`,
    dismissNotice: 'Masquer'
  },
  jurisdiction: {
    stepLabel: 'Étape 1 · Compétence',
    title: 'Sélectionner la province ou le territoire',
    subtitle:
      'Choisissez où se situe le service électrique afin d’appliquer les références réglementaires, la terminologie, les valeurs par défaut et la formulation du rapport.',
    selectLabel: 'Province, territoire ou cadre réglementaire',
    groupGeneral: 'Général / Pancanadien',
    groupProvinces: 'Provinces',
    groupTerritories: 'Territoires',
    authorityLabel: 'Autorité',
    codeLabel: 'Code adopté / référence',
    defaultsLabel: 'Hypothèses par défaut',
    defaultsSummary: (adjPercent: number, breakerPercent: number) =>
      `Ajustement historique ${adjPercent} % · Chargement disjoncteur ${breakerPercent} %`,
    verifiedBadge: 'Bulletin provincial vérifié',
    fallbackBadge: 'Repli CCÉ général — confirmer auprès de l’AC',
    switchLabel: 'Compétence active',
    switchHint: 'Changez de compétence à tout moment pour réévaluer calculs et références sans téléverser à nouveau vos données.',
    guidanceToggle: 'Directives de la compétence et références réglementaires',
    referencesHeading: 'Références réglementaires applicables',
    verificationsHeading: 'Vérifications requises',
    smocAvailableHint: 'Le mode XLSX SMOC de NS Power est offert ci-dessous pour les exportations de Nouvelle-Écosse.'
  },
  report: {
    title: 'Rapport sommaire',
    subtitle: 'Exportez une feuille de calcul d’ingénierie PDF AcroForm remplissable et prête à imprimer.',
    download: 'Télécharger le rapport PDF remplissable',
    pdfInfoNote:
      'Génère un PDF remplissable de 2 pages format lettre US (pages de suite ajoutées au besoin) avec calculs verrouillés, champs administratifs/signature modifiables et profil vectoriel.',
    prefillToggle: 'Facultatif : préremplir les renseignements administratifs et du préparateur avant le téléchargement',
    prefillHint:
      'Laissez vide pour remplir directement dans Adobe Acrobat Reader ou votre navigateur après le téléchargement.',
    prefillProjectAddress: 'Adresse du projet / du site',
    prefillPermitRef: 'Référence de permis (s’il y a lieu)',
    prefillSiteContact: 'Propriétaire / contact du site',
    prefillWorkDescription: 'Description des travaux proposés',
    prefillUtility: 'Service public d’électricité / distributeur',
    prefillUtilityOther: 'Autre service public / source',
    prefillPreparerName: 'Nom du préparateur',
    prefillPreparerOrg: 'Organisation / entreprise',
    prefillPreparerRole: 'Rôle / qualification',
    prefillPreparerRoleOther: 'Si autre (préciser)',
    prefillPreparerLicence: 'No de licence / d’inscription (facultatif)',
    prefillAdminNotes: 'Notes administratives / permis',
    coverage: 'Couverture',
    cadence: 'Cadence',
    cadenceData: (minutes: number) => `Données aux ${minutes} minutes`,
    manualCadenceValue: (minutes: number) => `${minutes} minutes`,
    notAvailable: 's.o.',
    peakAmps: 'Ampères de pointe',
    verdict: 'Conclusion',
    margin: 'marge',
    manualPeak: 'Pointe manuelle (kWh)',
    manualCadence: 'Cadence manuelle',
    manualAmps: 'Ampères manuels',
    noLoads: 'Aucune charge proposée n’a été ajoutée à ce scénario.',
    loadFallback: 'Charge',
    peakReverseExport: 'Exportation inverse max. (info)',
    peakReverseExportNote: 'À titre informatif seulement — calcul de la demande importée inchangé',
    derDisclaimerActive:
      'Avertissement solaire PV / batterie / flux bidirectionnel : la production ou le stockage derrière le compteur a pu masquer les pointes du bâtiment. Les données d’importation ne correspondent pas à la demande brute — confirmez le dimensionnement et les règles de réinjection CCÉ/NEC auprès d’un électricien et de l’AC.',
    derDisclaimerNetColumn:
      'Avis colonne nette : confirmez si une installation solaire PV ou une batterie fonctionnait durant cette période. Les données d’importation ne correspondent pas à la demande brute — vérifiez le dimensionnement et les règles de réinjection CCÉ/NEC auprès d’un électricien et de l’AC.',
    toolDisclaimer: 'Outil de présélection seulement — validez toujours selon le code et les exigences du service public.',
    manualDisclaimer: 'Avis de saisie manuelle : aucune donnée intervalle n’a été téléversée. Fournissez la preuve de la lecture kWh.'
  },
  help: {
    mapper:
      'Choisissez la colonne qui contient l’heure ou les horodatages, ainsi que la colonne de mesure (kWh, kW ou ampères). En identifiant correctement la colonne de temps et la colonne de lecture, SPARK peut générer automatiquement le profil de demande.',
    panel:
      'Ce calculateur présente les calibres de service et de disjoncteur principal, puis vous permet de tester des charges supplémentaires comme les thermopompes, les bornes de recharge de VE ou les cuisinières. Pour les thermopompes, entrez l’intensité minimale du circuit (MCA) indiquée sur la plaque signalétique afin de vérifier si le panneau peut accepter le nouvel équipement sans mise à niveau.'
  },
  messages: {
    smocExcelOnly: 'Les téléversements SMOC de NS Power doivent être des classeurs Excel (.xlsx).',
    parsingSmoc: 'Analyse des données Excel SMOC de NS Power…',
    parsingExcel: 'Analyse des données Excel…',
    parsingXml: 'Analyse des données XML…',
    xmlRecognized: 'Format XML reconnu — association manuelle non requise.',
    xmlAutoMapFailed:
      'Impossible d’associer automatiquement le fichier XML. Associez les colonnes manuellement pour continuer.',
    xmlFieldsNotDetected:
      'Le fichier XML a été analysé, mais les champs d’horodatage et de kWh n’ont pas été détectés. Associez-les manuellement pour continuer.',
    unableParseFile: 'Impossible d’analyser le fichier.',
    unableReadFile: 'Impossible de lire le fichier.',
    excelTimeout: 'L’analyse du fichier Excel a expiré. Réessayez ou utilisez un fichier plus petit.',
    excelWorkerCrashed: 'Le processus d’analyse Excel s’est arrêté de façon inattendue.',
    unableParseExcel: 'Impossible d’analyser le fichier Excel.',
    sheetJsFailed: 'Échec du chargement de la bibliothèque SheetJS.',
    noHeaders: 'Aucun en-tête détecté. Ajoutez des noms de colonnes à la première ligne.',
    noWorksheets: 'Le classeur ne contient aucune feuille de calcul.',
    worksheetUnreadable: 'Les données de la feuille de calcul n’ont pas pu être lues.',
    worksheetEmpty: 'La feuille de calcul est vide.',
    firstRowHeaders: 'La première ligne doit contenir des en-têtes.',
    noTimestampColumn:
      'Aucune colonne d’horodatage trouvée. Nommez clairement le champ de temps (p. ex. « Timestamp ») ou assurez-vous qu’une colonne contient des dates lisibles.',
    noUsableRows: 'Aucune ligne utilisable n’a été trouvée dans la première feuille de calcul.',
    noValidXml: 'Aucune donnée valide trouvée dans le fichier XML.',
    notEnoughData: 'Données insuffisantes pour l’analyse. Au moins une année de données est requise.',
    noUsableSmocRows:
      'Aucune ligne SMOC de NS Power utilisable n’a été trouvée. Vérifiez que les colonnes d’horodatage et Max A contiennent des données valides.',
    noIntervalEndColumn: 'Colonne « Interval Period End Timestamp » introuvable.',
    noMaxAColumns: 'Les colonnes Max A(a) ou Max A(c) sont requises pour calculer l’ampérage.',
    smocGaps:
      'Des horodatages hors grille ne correspondant pas à la cadence prévue ont été détectés dans les données SMOC de NS Power. Vérifiez s’il y a des intervalles irréguliers ou une dérive d’horloge avant de réessayer.',
    needRowsForCadence: 'Quelques lignes avec des horodatages valides sont nécessaires pour déterminer la cadence.',
    cadenceUncomputable:
      'Impossible de calculer la cadence à partir des premières lignes. Vérifiez s’il y a des horodatages en double ou manquants.',
    irregularIntervals:
      'Les intervalles semblent irréguliers dans l’ensemble de la série (les horodatages ne correspondent pas à la cadence détectée). Vérifiez s’il y a des cadences mixtes, une dérive d’horloge ou des horodatages invalides.',
    noRowsAfterParse: 'Aucune ligne ne reste après l’analyse.',
    needContinuousYear: 'Téléversez au moins une année continue de données intervalle.',
    noRecentData: 'Aucune donnée récente n’a été trouvée pour la dernière année.',
    needRecent12Months: 'Des données couvrant les 12 derniers mois sont nécessaires pour continuer.',
    invalidXml: 'Le fichier téléversé contient du XML non valide.',
    xmlDoctypeNotAllowed: 'Le fichier XML téléversé ne peut pas contenir de déclarations DOCTYPE ou d’entités.',
    xmlNonElectricity:
      'Le fichier XML Green Button téléversé ne contient pas de données d’électricité. Seuls les relevés de consommation électrique sont pris en charge.',
    xmlUnsupportedUnit:
      'Le fichier XML Green Button téléversé ne contient pas de relevés d’énergie électrique en wattheures (Wh). Les unités non prises en charge (telles que W, VArh ou VAh) ne peuvent pas être importées automatiquement.',
    xmlCumulativeOnly:
      'Le fichier XML Green Button téléversé ne contient que des relevés de registre cumulatif, qui ne peuvent pas être utilisés comme consommation d’énergie par intervalle.',
    xmlNoDeliveredStream:
      'Le fichier XML Green Button téléversé ne contient aucune série d’intervalle de consommation électrique livrée (seules des séries d’exportation, nettes ou de registre cumulatif ont été trouvées).',
    xmlAmbiguousStreams:
      'Le fichier XML Green Button téléversé contient plusieurs définitions ReadingType ou des multiplicateurs contradictoires sans liens de série valides et ne peut pas être combiné de façon sécuritaire.',
    xmlMicroKwhAdjusted:
      'Ajustement de compatibilité du service public appliqué : ce fichier XML Green Button déclarait powerOfTenMultiplier=-6 (micro-Wh), mais ses valeurs étaient encodées en micro-kWh (1 000 fois plus grandes). Vérifiez la pointe calculée avec votre facture.',
    xmlMixedDurations:
      'Des durées d’intervalle mixtes ont été détectées dans la série Green Button sélectionnée; vérifiez attentivement la cadence et les relevés.',
    pdfSectionRequired: 'Au moins une section est requise pour générer le PDF.',
    unableGeneratePdf: 'Impossible de générer le rapport PDF.',
    verdictOk: 'La demande semble respecter la capacité permise du disjoncteur principal.',
    verdictServiceUpgrade:
      'Une augmentation de la taille du service est requise pour correspondre au calibre du disjoncteur principal.',
    verdictExceeds:
      'La charge calculée dépasse la capacité effective du disjoncteur principal; envisagez une mise à niveau.',
    unableRenderChart: 'Impossible de générer l’image du graphique.',
    unablePrepareCanvas: 'Impossible de préparer le canevas d’exportation.',
    rowLimit: (rows: string) =>
      `Seules les ${rows} premières lignes ont été traitées afin que le navigateur reste réactif sur GitHub Pages.`,
    rowLimitRecent: (rows: string) =>
      `Seules les ${rows} lignes les plus récentes ont été traitées afin que le navigateur reste réactif sur GitHub Pages.`,
    skippedInvalidRows: (count: string) =>
      `${count} lignes contenant des horodatages invalides ou des valeurs non numériques ont été ignorées lors de l’importation.`,
    timestepOverHour: (minutes: string) => `Le pas de temps des données dépasse 1 heure : ${minutes} minutes.`,
    timestepOver60: (minutes: string) => `Le pas de temps des données dépasse 60 minutes : ${minutes} minutes.`,
    unexpectedCadence: (expected: string, detected: string) =>
      `Données aux ${expected} minutes attendues; cadence de ${detected} minutes détectée.`,
    insufficientCoverageDays: (missingDays: string, coveredDays: string) =>
      `Données insuffisantes pour l’analyse. Au moins une année complète de données est requise (il manque environ ${missingDays} ${missingDays === '1' ? 'jour' : 'jours'}; ${coveredDays} ${coveredDays === '1' ? 'jour' : 'jours'} fournis).`,
    staleDataWarning: (lastDate: string) =>
      `Les données historiques peuvent être périmées : le dernier relevé date du ${lastDate} (il y a plus de 12 mois). Les calculs doivent utiliser la dernière année de données du service public; confirmez l’acceptation auprès de l’AC.`,
    xmlDuplicateResolved: (count: string) =>
      `${count} ${count === '1' ? 'horodatage en double' : 'horodatages en double'} avec valeurs contradictoires résolus en conservant la valeur la plus élevée.`,
    xmlMultipleStreams: (count: string) =>
      `Plusieurs séries d’électricité admissibles (${count}) ont été trouvées dans ce fichier XML Green Button; la série la plus complète a été sélectionnée automatiquement.`,
    mixedCadence: (smaller: string, larger: string) =>
      `Des cadences d’intervalle mixtes ont été détectées dans la série (intervalles de ${smaller} minutes et de ${larger} minutes). Téléversez un fichier ayant une seule cadence uniforme.`,
    insufficientCompleteness: (pct: string, actual: string, expected: string, minPct: string) =>
      `Données intervalle trop incomplètes pour l’analyse (${formatFrDecimal(pct)} % complètes : ${formatFrInt(actual)} sur ${formatFrInt(expected)} intervalles attendus; au moins ${minPct} % est requis).`,
    excessiveContiguousGap: (gapDays: string, maxDays: string) =>
      `Les données intervalle présentent une coupure continue de ${formatFrDecimal(gapDays)} jours (maximum permis : ${maxDays} jours). Une couverture continue de 12 mois est requise pour établir la pointe démontrée.`,
    completenessWarning: (pct: string, missing: string, expected: string) =>
      `La complétude des données intervalle est de ${formatFrDecimal(pct)} % (${formatFrInt(missing)} manquants sur ${formatFrInt(expected)} intervalles attendus). Confirmez que les relevés manquants ne coïncident pas avec la pointe de demande.`,
    contiguousGapWarning: (gapHours: string) =>
      `Les données intervalle contiennent une coupure continue de ${gapHours} heures. Confirmez auprès de l’AC que cette coupure n’est pas survenue durant la période de pointe saisonnière.`
  }
};

export const translations = { en, fr };

export function buildSnapshotLabels(copy: Copy) {
  return {
    title: copy.chart.title,
    oneYearPeak: copy.chart.peakLine,
    percentile95: copy.chart.percentile,
    viewing: copy.chart.view,
    highlights: copy.report.title,
    coverage: copy.chart.coverage,
    coverageMissing: copy.results.noGraph,
    cadence: copy.report.cadence,
    cadenceMissing: copy.report.notAvailable,
    dataQuality: copy.chart.dataQuality,
    intervals: copy.chart.intervals,
    amps: copy.units.amps,
    formatCadence: copy.report.cadenceData,
    formatCompleteness: copy.chart.completenessValue,
    locale: copy.locale,
    colon: copy.colon
  };
}

export interface I18nContextValue {
  lang: Language;
  copy: Copy;
  toggleLanguage: () => void;
  formatDate: (date: Date) => string;
  translateError: (message: string) => string;
}

export const I18nContext = createContext<I18nContextValue | null>(null);

export function useI18n() {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error('useI18n must be used within I18nContext provider.');
  }
  return context;
}

type MessageKey = keyof Copy['messages'];

const normalize = (message: string) => message.toLowerCase().trim();

const errorMap: Record<string, string> = {
  [normalize(en.home.manualError)]: 'home.manualError',
  [normalize(en.chart.unableExport)]: 'chart.unableExport',
  [normalize(en.uploader.uploadType)]: 'uploader.uploadType'
};
(Object.keys(en.messages) as MessageKey[]).forEach((key) => {
  const value = en.messages[key];
  if (typeof value === 'string') {
    errorMap[normalize(value)] = `messages.${key}`;
  }
});

const patternMessages: Array<{ pattern: RegExp; render: (copy: Copy, groups: string[]) => string }> = [
  {
    pattern: /^Only the first (.+) rows were processed to keep the browser responsive on GitHub Pages\.$/,
    render: (copy, [rows]) => copy.messages.rowLimit(rows)
  },
  {
    pattern: /^Only the most recent (.+) rows were processed to keep the browser responsive on GitHub Pages\.$/,
    render: (copy, [rows]) => copy.messages.rowLimitRecent(rows)
  },
  {
    pattern: /^Skipped (.+) rows with invalid timestamps or non-numeric readings during import\.$/,
    render: (copy, [count]) => copy.messages.skippedInvalidRows(count)
  },
  {
    pattern: /^Data timestep is larger than 1 hour: (.+) minutes\.$/,
    render: (copy, [minutes]) => copy.messages.timestepOverHour(minutes)
  },
  {
    pattern: /^Data timestep is larger than 60 minutes: (.+) minutes\.$/,
    render: (copy, [minutes]) => copy.messages.timestepOver60(minutes)
  },
  {
    pattern: /^We expected (.+)-minute data; detected (.+)-minute cadence\.$/,
    render: (copy, [expected, detected]) => copy.messages.unexpectedCadence(expected, detected)
  },
  {
    pattern: /^Not enough data for analysis\. At least one year of data is required \(about (\d+) days? missing; (\d+) days? provided\)\.$/,
    render: (copy, [missingDays, coveredDays]) => copy.messages.insufficientCoverageDays(missingDays, coveredDays)
  },
  {
    pattern: /^Historical data may be outdated: the latest reading is from (\d{4}-\d{2}-\d{2}) \(more than 12 months ago\)\. Calculations are supposed to use the latest year of utility data; confirm acceptance with the AHJ\.$/,
    render: (copy, [lastDate]) => copy.messages.staleDataWarning(lastDate)
  },
  {
    pattern: /^Resolved (\d+) duplicate timestamps? with conflicting values by keeping the highest reading\.$/,
    render: (copy, [count]) => copy.messages.xmlDuplicateResolved(count)
  },
  {
    pattern: /^Multiple eligible electricity streams \((\d+)\) were found in this Green Button XML; the most complete stream was selected automatically\.$/,
    render: (copy, [count]) => copy.messages.xmlMultipleStreams(count)
  },
  {
    pattern: /^Mixed interval cadences detected across the series \(both (\d+)-minute and (\d+)-minute intervals\)\. Upload a file with a single consistent cadence\.$/,
    render: (copy, [smaller, larger]) => copy.messages.mixedCadence(smaller, larger)
  },
  {
    pattern: /^Interval data is too incomplete for analysis \((\d+\.\d)% complete: ([\d,]+) of ([\d,]+) expected intervals; at least (\d+)% is required\)\.$/,
    render: (copy, [pct, actual, expected, minPct]) => copy.messages.insufficientCompleteness(pct, actual, expected, minPct)
  },
  {
    pattern: /^Interval data has a contiguous missing gap of (\d+\.\d) days \(maximum allowed is (\d+) days\)\. Continuous 12-month coverage is required to establish demonstrated peak demand\.$/,
    render: (copy, [gapDays, maxDays]) => copy.messages.excessiveContiguousGap(gapDays, maxDays)
  },
  {
    pattern: /^Interval data completeness is (\d+\.\d)% \(([\d,]+) missing of ([\d,]+) expected intervals\)\. Confirm that missing readings do not coincide with peak demand\.$/,
    render: (copy, [pct, missing, expected]) => copy.messages.completenessWarning(pct, missing, expected)
  },
  {
    pattern: /^Interval data contains a contiguous missing gap of (\d+) hours\. Confirm with the AHJ that this gap did not occur during peak seasonal load\.$/,
    render: (copy, [gapHours]) => copy.messages.contiguousGapWarning(gapHours)
  }
];

export function localizeError(message: string, lang: Language) {
  const copy = translations[lang];
  const trimmed = message.trim();
  const key = errorMap[normalize(trimmed)];
  if (key) {
    const resolved = key
      .split('.')
      .reduce<unknown>((current, part) => (current as Record<string, unknown>)?.[part], copy);
    return typeof resolved === 'string' ? resolved : message;
  }
  for (const { pattern, render } of patternMessages) {
    const match = trimmed.match(pattern);
    if (match) {
      return render(copy, match.slice(1));
    }
  }
  return message;
}

// Maps an auto-generated default label (e.g. a load name) to the active language, leaving user-typed names untouched.
export function relabelDefault(label: string, lang: Language) {
  const defaults: Array<(copy: Copy) => string> = [
    (copy) => copy.chart.peakLine,
    (copy) => copy.report.manualPeak,
    (copy) => copy.calculator.proposedLoads,
    (copy) => copy.report.loadFallback
  ];
  for (const pick of defaults) {
    if (pick(en) === label || pick(fr) === label) {
      return pick(translations[lang]);
    }
  }
  return label;
}
