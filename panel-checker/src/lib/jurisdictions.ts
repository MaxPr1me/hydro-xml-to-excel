import type { JurisdictionId, UploadMode } from '../types';

export interface LocalizedText {
  en: string;
  fr: string;
}

export type JurisdictionCategory = 'general' | 'province' | 'territory';

/**
 * Regulatory evidence level:
 * - verified_bulletin: Provincial authority publishes a verified residential Rule 8-106 8) bulletin.
 * - verified_code_general_cec: Official authority and adopted code edition are verified, but no dedicated
 *   residential Rule 8-106 8) historical-demand bulletin was verified; General CEC methodology applies.
 * - general_cec_fallback: General CEC screening fallback (or conflicting/unverified edition metadata).
 */
export type RegulatoryStatus = 'verified_bulletin' | 'verified_code_general_cec' | 'general_cec_fallback';

export interface JurisdictionCalculationDefaults {
  existingAdjustmentEnabled: boolean;
  existingAdjustmentPercent: number;
  breakerLoadingEnabled: boolean;
  breakerLoadingPercent: number;
}

export interface RegulatoryReference {
  id: string;
  citation: LocalizedText;
  detail: LocalizedText;
  url?: string;
}

export interface WordingCompatibilityContext {
  existingAdjustmentEnabled: boolean;
  existingAdjustmentPercent: number;
  breakerLoadingEnabled: boolean;
  breakerLoadingPercent: number;
  cadenceMinutes: number | null;
  manualMode: boolean;
  uploadMode: UploadMode;
}

export interface CompatibleWordingOption {
  id: string;
  label: LocalizedText;
  isDefault?: boolean;
}

export interface PreparerRoleOption {
  id: string;
  label: LocalizedText;
}

export interface PreparerConfig {
  sectionTitle: LocalizedText;
  roles: PreparerRoleOption[];
  defaultRoleId: string;
  allowOtherRole: boolean;
  includeLicenceField: boolean;
  licenceLabel: LocalizedText;
  licenceRequired: boolean;
  includeSealBox: boolean;
  sealLabel?: LocalizedText;
  note: LocalizedText;
}

export interface UtilityOption {
  id: string;
  label: LocalizedText;
}

export interface JurisdictionTerminology {
  existingDemandLabel: LocalizedText;
  augmentedLoadLabel: LocalizedText;
  adjustmentFactorLabel: LocalizedText;
  breakerLoadingHelp: LocalizedText;
  adjustmentFactorHelp: LocalizedText;
}

export interface JurisdictionConfig {
  id: JurisdictionId;
  code: string;
  category: JurisdictionCategory;
  name: LocalizedText;
  /** Optional concise display label for narrow report header badges. */
  shortName?: LocalizedText;
  authorityName: LocalizedText;
  adoptedCode: LocalizedText;
  regulatoryStatus: RegulatoryStatus;
  supportsSmocHighlight?: boolean;
  defaults: JurisdictionCalculationDefaults;
  terminology: JurisdictionTerminology;
  references: RegulatoryReference[];
  utilities: UtilityOption[];
  preparer: PreparerConfig;
  uploadNote?: LocalizedText;
  resultsGuidance: LocalizedText[];
  verificationChecklist: LocalizedText[];
  fallbackNotice?: LocalizedText;
  getCompatibleWordings: (ctx: WordingCompatibilityContext) => CompatibleWordingOption[];
}

export const DEFAULT_JURISDICTION_ID: JurisdictionId = 'CEC';

const GENERIC_ROLES: PreparerRoleOption[] = [
  { id: 'contractor', label: { en: 'Electrical Contractor / Master Electrician', fr: 'Entrepreneur électricien / Maître électricien' } },
  { id: 'electrician', label: { en: 'Licensed / Certified Electrician', fr: 'Électricien licencié / certifié' } },
  { id: 'engineer', label: { en: 'Professional Engineer (P.Eng.)', fr: 'Ingénieur (ing.)' } },
  { id: 'designer', label: { en: 'Electrical Designer / Energy Advisor', fr: 'Concepteur électrique / Conseiller en énergie' } },
  { id: 'owner', label: { en: 'Homeowner / Property Owner', fr: 'Propriétaire' } },
  { id: 'other', label: { en: 'Other (specify)', fr: 'Autre (préciser)' } }
];

const GENERIC_PREPARER_BASE: PreparerConfig = {
  sectionTitle: { en: 'Preparer Information & Sign-Off', fr: 'Renseignements sur le préparateur et signature' },
  roles: GENERIC_ROLES,
  defaultRoleId: 'contractor',
  allowOtherRole: true,
  includeLicenceField: false,
  licenceLabel: { en: 'Licence / Registration No. (if applicable)', fr: 'No de licence / d’inscription (s’il y a lieu)' },
  licenceRequired: false,
  includeSealBox: false,
  note: {
    en: 'Preparer qualification and sign-off requirements vary by jurisdiction and permit type. Confirm acceptable signatory qualifications with the Authority Having Jurisdiction (AHJ).',
    fr: 'Les exigences relatives aux qualifications et à la signature du préparateur varient selon la compétence et le type de permis. Confirmez les qualifications acceptées auprès de l’autorité compétente (AC).'
  }
};

function makeGenericFallbackNotice(authority: LocalizedText, codeDetail?: LocalizedText): LocalizedText {
  const codeSuffixEn = codeDetail ? ` (${codeDetail.en})` : '';
  const codeSuffixFr = codeDetail ? ` (${codeDetail.fr})` : '';
  return {
    en: `General CEC methodology fallback: No dedicated provincial/territorial residential Rule 8-106 8) historical-demand bulletin was verified for this jurisdiction${codeSuffixEn}. Confirm acceptable interval length, adjustment factor, breaker loading limits (Rule 8-104), and permit documentation with ${authority.en}.`,
    fr: `Méthodologie générale du CCÉ (repli) : aucun bulletin provincial ou territorial propre à la règle 8-106 8) pour la demande historique résidentielle n’a été vérifié pour cette compétence${codeSuffixFr}. Confirmez la durée d’intervalle, le facteur d’ajustement, le chargement du disjoncteur (règle 8-104) et les exigences de permis auprès de : ${authority.fr}.`
  };
}

function standardGeneralWordings(
  codeLabel: LocalizedText,
  authorityShort: LocalizedText,
  ctx: WordingCompatibilityContext
): CompatibleWordingOption[] {
  const matchesDefaults =
    ctx.existingAdjustmentEnabled &&
    ctx.existingAdjustmentPercent === 125 &&
    !ctx.breakerLoadingEnabled &&
    !ctx.manualMode;

  if (matchesDefaults) {
    return [
      {
        id: 'jurisdiction-cec-8-106-8',
        isDefault: true,
        label: {
          en: `${codeLabel.en}, Rule 8-106 8) — General historical demand method (confirm with ${authorityShort.en})`,
          fr: `${codeLabel.fr}, règle 8-106 8) — Méthode générale de demande historique (confirmer auprès de : ${authorityShort.fr})`
        }
      },
      {
        id: 'general-cec-8-106-8',
        label: {
          en: 'CSA C22.1 (CEC) Rule 8-106 8) & Rule 8-104 — General screening worksheet',
          fr: 'CSA C22.1 (CCÉ) règle 8-106 8) et règle 8-104 — Feuille de présélection générale'
        }
      }
    ];
  }

  return [
    {
      id: 'jurisdiction-cec-custom',
      isDefault: true,
      label: {
        en: `${codeLabel.en}, Rule 8-106 8) — User-configured parameters (confirm with ${authorityShort.en})`,
        fr: `${codeLabel.fr}, règle 8-106 8) — Paramètres définis par l’utilisateur (confirmer auprès de : ${authorityShort.fr})`
      }
    },
    {
      id: 'general-cec-custom',
      label: {
        en: 'CSA C22.1 (CEC) Rule 8-106 8) — General screening with user-configured assumptions',
        fr: 'CSA C22.1 (CCÉ) règle 8-106 8) — Présélection générale avec hypothèses personnalisées'
      }
    }
  ];
}

const GENERAL_TERMINOLOGY: JurisdictionTerminology = {
  existingDemandLabel: {
    en: 'Historical Peak Demand (12-Month Max)',
    fr: 'Demande de pointe historique (max. 12 mois)'
  },
  augmentedLoadLabel: {
    en: 'Total Augmented Service Demand',
    fr: 'Demande augmentée totale du service'
  },
  adjustmentFactorLabel: {
    en: 'Historical Demand Adjustment Factor',
    fr: 'Facteur d’ajustement de la demande historique'
  },
  breakerLoadingHelp: {
    en: 'CEC Rule 8-104 limits continuous loads to 80% on standard-rated overcurrent devices (100% if specifically marked). Ontario and BC bulletins evaluate 100% of limiting service/breaker rating in their residential examples; Nova Scotia SPARK workflows default to 80%. Confirm with your local AHJ.',
    fr: 'La règle 8-104 du CCÉ limite les charges continues à 80 % pour un disjoncteur standard (100 % si marqué). Les bulletins de l’Ontario et de la C.-B. utilisent 100 % dans leurs exemples résidentiels; en Nouvelle-Écosse, SPARK utilise 80 % par défaut. Confirmez auprès de votre autorité compétente.'
  },
  adjustmentFactorHelp: {
    en: 'A 125% factor (25% allowance) is commonly applied to hourly (60-minute) kWh data to account for sub-hourly demand peaks. Confirm whether 125% or another factor applies for your data interval and jurisdiction.',
    fr: 'Un facteur de 125 % (majoration de 25 %) est couramment appliqué aux données horaires (60 minutes) en kWh pour tenir compte des pointes infra-horaires. Confirmez le facteur applicable à votre intervalle et à votre compétence.'
  }
};

export const JURISDICTIONS: Record<JurisdictionId, JurisdictionConfig> = {
  CEC: {
    id: 'CEC',
    code: 'CEC',
    category: 'general',
    name: {
      en: 'General Canadian Electrical Code (Canada-wide / Other)',
      fr: 'Code canadien de l’électricité — général (Canada / Autre)'
    },
    shortName: {
      en: 'General CEC (Canada)',
      fr: 'CCÉ général (Canada)'
    },
    authorityName: {
      en: 'Local Electrical Safety Authority Having Jurisdiction (AHJ)',
      fr: 'Autorité compétente locale en sécurité électrique (AC)'
    },
    adoptedCode: {
      en: 'Canadian Electrical Code, Part I (CSA C22.1)',
      fr: 'Code canadien de l’électricité, Première partie (CSA C22.1)'
    },
    regulatoryStatus: 'general_cec_fallback',
    defaults: {
      existingAdjustmentEnabled: true,
      existingAdjustmentPercent: 125,
      breakerLoadingEnabled: false,
      breakerLoadingPercent: 80
    },
    terminology: GENERAL_TERMINOLOGY,
    references: [
      {
        id: 'cec-8-106-8',
        citation: { en: 'CSA C22.1, Rule 8-106 8)', fr: 'CSA C22.1, règle 8-106 8)' },
        detail: {
          en: 'Permits adding code-adjusted new loads to the maximum demand of an existing installation measured over the most recent 12 months, subject to Rule 8-104 5) and 6).',
          fr: 'Permet d’ajouter les nouvelles charges (avec facteurs de demande applicables) à la demande maximale mesurée de l’installation existante sur les 12 derniers mois, sous réserve de la règle 8-104 5) et 6).'
        }
      },
      {
        id: 'cec-8-104',
        citation: { en: 'CSA C22.1, Rule 8-104 5) & 6)', fr: 'CSA C22.1, règle 8-104 5) et 6)' },
        detail: {
          en: 'Maximum continuous loading of overcurrent devices and switches (80% standard rating vs. 100% continuous-duty marked equipment).',
          fr: 'Chargement continu maximal des dispositifs de protection contre les surintensités (80 % standard ou 100 % pour équipement marqué service continu).'
        }
      }
    ],
    utilities: [
      { id: 'local-utility', label: { en: 'Local Electric Utility / LDC', fr: 'Service public / distributeur' } },
      { id: 'submeter-logger', label: { en: 'Third-Party Data Logger / Meter', fr: 'Enregistreur / compteur tiers' } },
      { id: 'other', label: { en: 'Other (specify)', fr: 'Autre (préciser)' } }
    ],
    preparer: GENERIC_PREPARER_BASE,
    fallbackNotice: {
      en: 'General CEC screening mode: Provincial, territorial, and municipal electrical amendments and bulletins vary across Canada. Select a province or territory if applicable, and verify assumptions with the local Authority Having Jurisdiction (AHJ).',
      fr: 'Mode de présélection générale du CCÉ : les modifications et bulletins provinciaux, territoriaux et municipaux varient au Canada. Sélectionnez une province ou un territoire s’il y a lieu et validez les hypothèses auprès de l’autorité compétente locale.'
    },
    resultsGuidance: [
      {
        en: 'CSA C22.1 Rule 8-106 8) permits using 12-month measured maximum demand plus proposed loads (with Code demand factors), subject to Rule 8-104 5) and 6).',
        fr: 'La règle 8-106 8) de la norme CSA C22.1 permet d’utiliser la demande maximale mesurée sur 12 mois plus les charges proposées (avec facteurs de demande du Code), sous réserve de la règle 8-104 5) et 6).'
      },
      {
        en: 'CSA C22.1 Rule 8-106 8) does not itself prescribe a universal 125% factor or specific metering interval; confirm local AHJ acceptance of the 125% hourly adjustment and breaker loading percentage.',
        fr: 'La règle 8-106 8) ne prescrit pas elle-même un facteur universel de 125 % ni un intervalle unique; confirmez l’acceptation locale du facteur de 125 % et du pourcentage de chargement du disjoncteur.'
      }
    ],
    verificationChecklist: [
      {
        en: 'Verify adopted CEC edition, provincial/municipal amendments, and Rule 8-106 8) acceptance with the local AHJ.',
        fr: 'Vérifier l’édition du CCÉ en vigueur, les modifications locales et l’acceptation de la règle 8-106 8) auprès de l’AC locale.'
      },
      {
        en: 'Confirm existing service conductor ampacity, main overcurrent rating, and Rule 8-104 5)/6) continuous-duty limits on site.',
        fr: 'Confirmer sur place l’intensité admissible des conducteurs de branchement, le calibre du disjoncteur principal et les limites de la règle 8-104 5)/6).'
      },
      {
        en: 'Confirm demand factors for each proposed load and any utility notification or permit requirements.',
        fr: 'Confirmer les facteurs de demande de chaque charge proposée ainsi que les avis au service public ou permis requis.'
      }
    ],
    getCompatibleWordings: (ctx) =>
      standardGeneralWordings(
        { en: 'CSA C22.1 (Canadian Electrical Code)', fr: 'CSA C22.1 (Code canadien de l’électricité)' },
        { en: 'local AHJ', fr: 'l’AC locale' },
        ctx
      )
  },

  BC: {
    id: 'BC',
    code: 'BC',
    category: 'province',
    name: { en: 'British Columbia', fr: 'Colombie-Britannique' },
    authorityName: {
      en: 'Technical Safety BC (and local municipal AHJs where applicable)',
      fr: 'Technical Safety BC (et autorités municipales compétentes s’il y a lieu)'
    },
    adoptedCode: {
      en: '2024 BC Electrical Code (CSA C22.1:24 with BC amendments)',
      fr: 'Code électrique de la Colombie-Britannique 2024 (CSA C22.1:24 avec modifications de la C.-B.)'
    },
    regulatoryStatus: 'verified_bulletin',
    defaults: {
      existingAdjustmentEnabled: true,
      existingAdjustmentPercent: 125,
      breakerLoadingEnabled: false,
      breakerLoadingPercent: 80
    },
    terminology: {
      existingDemandLabel: {
        en: 'Historical Load (12-Month Max)',
        fr: 'Charge historique (max. 12 mois)'
      },
      augmentedLoadLabel: {
        en: 'Augmented Load (Rule 8-106 8))',
        fr: 'Charge augmentée (règle 8-106 8))'
      },
      adjustmentFactorLabel: {
        en: 'Safety Factor — Historical Hourly Load',
        fr: 'Facteur de sécurité — charge historique horaire'
      },
      breakerLoadingHelp: {
        en: 'TSBC Information Bulletin IB-EL 2023-01 (Rev. 2) evaluates the worked single-dwelling example against 100% of the service rating, while noting Rule 8-106 8) remains subject to Rule 8-104 5) and 6). Enable 80% if required by the local AHJ or equipment markings.',
        fr: 'Le bulletin IB-EL 2023-01 (rév. 2) de Technical Safety BC évalue l’exemple résidentiel à 100 % du calibre du service, tout en rappelant que la règle 8-106 8) demeure assujettie à la règle 8-104 5) et 6). Activez 80 % si l’AC locale ou le marquage l’exige.'
      },
      adjustmentFactorHelp: {
        en: 'TSBC IB-EL 2023-01 (Rev. 2, March 2025) applies a 125% safety factor (+25%) to the highest utility-supplied hourly (60-minute) kWh value to account for sub-hourly diversity. The bulletin does not specify a separate 15-minute factor; confirm with the AHJ if using sub-hourly data.',
        fr: 'Le bulletin IB-EL 2023-01 (rév. 2, mars 2025) de Technical Safety BC applique un facteur de sécurité de 125 % (+25 %) à la valeur horaire maximale (kWh) du service public pour tenir compte de la diversité infra-horaire. Aucun facteur distinct de 15 minutes n’est établi; confirmez auprès de l’AC.'
      }
    },
    references: [
      {
        id: 'bc-code-2024',
        citation: { en: '2024 BC Electrical Code, Rule 8-106 8) & Rule 8-104 5)/6)', fr: 'Code électrique de la C.-B. 2024, règle 8-106 8) et règle 8-104 5)/6)' },
        detail: {
          en: 'Adopted under the BC Electrical Safety Regulation (s. 20), incorporating CSA C22.1:24 with BC amendments.',
          fr: 'Adopté en vertu du BC Electrical Safety Regulation (art. 20), intégrant CSA C22.1:24 avec modifications de la C.-B.'
        },
        url: 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/12_100_2004'
      },
      {
        id: 'tsbc-ib-el-2023-01',
        citation: { en: 'Technical Safety BC Information Bulletin IB-EL 2023-01 (Rev. 2, March 4, 2025)', fr: 'Bulletin d’information Technical Safety BC IB-EL 2023-01 (rév. 2, 4 mars 2025)' },
        detail: {
          en: 'Demand Factors and Use of Rule 8-106 8) for a Detached Single Dwelling: 125% factor on hourly utility kWh and mandatory Rule 2-100 n) service labelling.',
          fr: 'Facteurs de demande et utilisation de la règle 8-106 8) pour une habitation individuelle isolée : facteur de 125 % sur les kWh horaires et étiquetage du service selon la règle 2-100 n).'
        },
        url: 'https://www.technicalsafetybc.ca/regulatory-resources/regulatory-notices/information-bulletin-demand-factors-use-rule-8-106-8-for-a-detached-single-dwelling'
      },
      {
        id: 'bc-rule-2-100-n',
        citation: { en: '2024 BC Electrical Code, Rule 2-100 n)', fr: 'Code électrique de la C.-B. 2024, règle 2-100 n)' },
        detail: {
          en: 'Requires service equipment marking showing the newly determined augmented load based on historical data under Rule 8-106 8) and the date of calculation.',
          fr: 'Exige un marquage sur l’équipement de branchement indiquant la nouvelle charge augmentée déterminée selon la règle 8-106 8) et la date du calcul.'
        }
      }
    ],
    utilities: [
      { id: 'bc-hydro', label: { en: 'BC Hydro', fr: 'BC Hydro' } },
      { id: 'fortisbc', label: { en: 'FortisBC', fr: 'FortisBC' } },
      { id: 'new-westminster', label: { en: 'City of New Westminster Electric Utility', fr: 'Service électrique de New Westminster' } },
      { id: 'other', label: { en: 'Other / Data Logger (specify)', fr: 'Autre / enregistreur de données (préciser)' } }
    ],
    preparer: {
      sectionTitle: { en: 'Preparer / Qualified Person Information & Sign-Off', fr: 'Renseignements sur le préparateur / personne qualifiée et signature' },
      roles: [
        { id: 'fsr', label: { en: 'Electrical Field Safety Representative (FSR)', fr: 'Représentant en sécurité sur le terrain (Electrical FSR)' } },
        { id: 'contractor', label: { en: 'Licensed Electrical Contractor', fr: 'Entrepreneur électricien licencié' } },
        { id: 'engineer', label: { en: 'Professional Engineer (P.Eng.)', fr: 'Ingénieur (ing. / P.Eng.)' } },
        { id: 'owner', label: { en: 'Homeowner / Permit Applicant', fr: 'Propriétaire / demandeur de permis' } },
        { id: 'other', label: { en: 'Other (specify)', fr: 'Autre (préciser)' } }
      ],
      defaultRoleId: 'fsr',
      allowOtherRole: true,
      includeLicenceField: true,
      licenceLabel: { en: 'Licence / FSR No. (optional)', fr: 'No de licence / FSR (facultatif)' },
      licenceRequired: false,
      includeSealBox: true,
      sealLabel: { en: 'Seal / Stamp (optional — if required by AHJ)', fr: 'Sceau / timbre (facultatif — si exigé par l’AC)' },
      note: {
        en: 'IB-EL 2023-01 does not mandate a universal engineer’s seal; permit and signatory requirements (e.g., Electrical FSR, contractor licence, or local municipal AHJ rules) depend on the permit type and municipality.',
        fr: 'Le bulletin IB-EL 2023-01 n’impose pas universellement un sceau d’ingénieur; les exigences de permis et de signature (FSR, licence d’entrepreneur ou règles municipales) dépendent du type de permis et de la municipalité.'
      }
    },
    uploadNote: {
      en: 'BC IB-EL 2023-01 applies to detached buildings containing one dwelling unit using 12+ months of utility interval data (125% factor on hourly kWh).',
      fr: 'Le bulletin IB-EL 2023-01 de la C.-B. vise les habitations individuelles isolées avec 12 mois ou plus de données du service public (facteur de 125 % sur les kWh horaires).'
    },
    resultsGuidance: [
      {
        en: 'Scope limit (IB-EL 2023-01 Rev. 2): Applies only to a detached building containing one dwelling unit — not row housing or apartments under Rules 8-200 2) and 8-202 3).',
        fr: 'Limite de portée (IB-EL 2023-01 rév. 2) : s’applique uniquement à un bâtiment isolé comprenant un seul logement — non applicable aux maisons en rangée ni aux appartements (règles 8-200 2) et 8-202 3)).'
      },
      {
        en: 'Service marking required: Label the service per Rule 2-100 n) with the augmented load under Rule 8-106 8) and the date of calculation. Any future load additions require a new 12-month dataset.',
        fr: 'Marquage requis : étiquetez le service selon la règle 2-100 n) avec la charge augmentée (règle 8-106 8)) et la date du calcul. Tout ajout ultérieur exige 12 nouveaux mois de données.'
      },
      {
        en: 'Local municipal AHJs in BC (e.g., Vancouver, Burnaby, Surrey, Victoria) may impose additional local requirements; consult the local AHJ before work.',
        fr: 'Les autorités municipales compétentes en C.-B. (p. ex. Vancouver, Burnaby, Surrey, Victoria) peuvent avoir des exigences supplémentaires; consultez l’AC locale avant les travaux.'
      }
    ],
    verificationChecklist: [
      {
        en: 'Confirm building is a detached single dwelling (IB-EL 2023-01 excludes row housing and apartments).',
        fr: 'Confirmer qu’il s’agit d’une habitation individuelle isolée (IB-EL 2023-01 exclut les maisons en rangée et appartements).'
      },
      {
        en: 'Apply Rule 2-100 n) label showing the augmented load (Rule 8-106 8)) and calculation date on the service.',
        fr: 'Apposer l’étiquette de la règle 2-100 n) indiquant la charge augmentée (règle 8-106 8)) et la date du calcul sur le service.'
      },
      {
        en: 'Verify Rule 8-104 5)/6) continuous-duty limits, conductor ampacity, and any local municipal AHJ requirements.',
        fr: 'Vérifier les limites de la règle 8-104 5)/6), l’intensité des conducteurs et toute exigence de l’AC municipale.'
      }
    ],
    getCompatibleWordings: (ctx) => {
      const bulletinCompatible =
        ctx.existingAdjustmentEnabled &&
        ctx.existingAdjustmentPercent === 125 &&
        !ctx.breakerLoadingEnabled &&
        !ctx.manualMode &&
        (ctx.cadenceMinutes === 60 || ctx.cadenceMinutes === null);

      if (bulletinCompatible) {
        return [
          {
            id: 'bc-ib-el-2023-01-rev2',
            isDefault: true,
            label: {
              en: '2024 BC Electrical Code Rule 8-106 8) & TSBC IB-EL 2023-01 (Rev. 2, Mar 2025)',
              fr: 'Code électrique de la C.-B. 2024, règle 8-106 8) et TSBC IB-EL 2023-01 (rév. 2, mars 2025)'
            }
          },
          {
            id: 'bc-cec-8-106-8-general',
            label: {
              en: 'CSA C22.1:24 (CEC) Rule 8-106 8) — General historical demand method',
              fr: 'CSA C22.1:24 (CCÉ) règle 8-106 8) — Méthode générale de demande historique'
            }
          }
        ];
      }

      return [
        {
          id: 'bc-code-custom',
          isDefault: true,
          label: {
            en: '2024 BC Electrical Code Rule 8-106 8) — Modified/non-hourly parameters (confirm with TSBC / local AHJ)',
            fr: 'Code électrique de la C.-B. 2024, règle 8-106 8) — Paramètres modifiés/non horaires (confirmer auprès de TSBC / AC locale)'
          }
        },
        {
          id: 'bc-cec-8-106-8-custom',
          label: {
            en: 'CSA C22.1:24 (CEC) Rule 8-106 8) — General historical demand method (user-configured)',
            fr: 'CSA C22.1:24 (CCÉ) règle 8-106 8) — Méthode générale (paramètres personnalisés)'
          }
        }
      ];
    }
  },

  ON: {
    id: 'ON',
    code: 'ON',
    category: 'province',
    name: { en: 'Ontario', fr: 'Ontario' },
    authorityName: {
      en: 'Electrical Safety Authority (ESA)',
      fr: 'Office de la sécurité des installations électriques (ESA)'
    },
    adoptedCode: {
      en: '2024 Ontario Electrical Safety Code (29th Edition, effective May 1, 2025)',
      fr: 'Code de sécurité électrique de l’Ontario 2024 (29e édition, en vigueur le 1er mai 2025)'
    },
    regulatoryStatus: 'verified_bulletin',
    defaults: {
      existingAdjustmentEnabled: true,
      existingAdjustmentPercent: 125,
      breakerLoadingEnabled: false,
      breakerLoadingPercent: 80
    },
    terminology: {
      existingDemandLabel: {
        en: 'Demonstrated Peak Demand (12-Month LDC Data)',
        fr: 'Demande de pointe démontrée (données LDC sur 12 mois)'
      },
      augmentedLoadLabel: {
        en: 'Total Calculated Service Demand (OESC Rule 8-106 8))',
        fr: 'Demande calculée totale du service (OESC règle 8-106 8))'
      },
      adjustmentFactorLabel: {
        en: 'Hourly Diversity Adjustment Factor (ESA 8-3-16)',
        fr: 'Facteur d’ajustement horaire (bulletin ESA 8-3-16)'
      },
      breakerLoadingHelp: {
        en: 'ESA Bulletin 8-3-16 (May 2025, Answer 3) compares peak demand plus added load against 100% of the lesser of service conductor ampacity or overcurrent device rating (for example, a 100 A breaker with No. 2 AWG Al conductors per Table 39 is limited to 90 A).',
        fr: 'Le bulletin ESA 8-3-16 (mai 2025, réponse 3) compare la demande de pointe plus la charge ajoutée à 100 % du moindre entre l’intensité des conducteurs de branchement et le calibre du disjoncteur (p. ex., 90 A avec conducteurs Al no 2 AWG selon le tableau 39).'
      },
      adjustmentFactorHelp: {
        en: 'ESA Bulletin 8-3-16 (May 2025, Answer 4) permits multiplying the highest LDC hourly (60-minute) kWh value from the last 12 months by 125% (+25% for intra-hour diversity). Confirm with ESA if using 15-minute or 30-minute data.',
        fr: 'Le bulletin ESA 8-3-16 (mai 2025, réponse 4) permet de multiplier la plus haute valeur horaire (kWh) du distributeur local des 12 derniers mois par 125 % (+25 % pour la diversité dans l’heure). Confirmez auprès de l’ESA pour les données de 15 ou 30 minutes.'
      }
    },
    references: [
      {
        id: 'on-oesc-2024',
        citation: { en: '2024 Ontario Electrical Safety Code (29th Ed.), Rule 8-106 8)', fr: 'Code de sécurité électrique de l’Ontario 2024 (29e éd.), règle 8-106 8)' },
        detail: {
          en: 'Effective May 1, 2025; permits using 12-month LDC peak demand plus added load for existing single dwelling units.',
          fr: 'En vigueur le 1er mai 2025; permet d’utiliser la pointe LDC sur 12 mois plus les charges ajoutées pour les logements individuels existants.'
        },
        url: 'https://esasafe.com/role/oesc/'
      },
      {
        id: 'on-esa-8-3-16',
        citation: { en: 'ESA Bulletin 8-3-16 (Issued May 2025, supersedes 8-3-15)', fr: 'Bulletin ESA 8-3-16 (publié en mai 2025, remplace 8-3-15)' },
        detail: {
          en: 'Maximum circuit loading and demand factors: 125% hourly LDC peak formula (Section 4), conductor vs. OCPD rating limit (Tables 4 & 39), and 100% demand factor for heat pumps (Section 7).',
          fr: 'Chargement maximal des circuits et facteurs de demande : formule à 125 % sur les kWh horaires LDC (section 4), limite conducteur/disjoncteur (tableaux 4 et 39) et facteur de demande de 100 % pour les thermopompes (section 7).'
        },
        url: 'https://esasafe.com/assets/files/esasafe/pdf/Electrical_Safety_Products/Bulletins/08-03-16.pdf'
      }
    ],
    utilities: [
      { id: 'hydro-one', label: { en: 'Hydro One', fr: 'Hydro One' } },
      { id: 'toronto-hydro', label: { en: 'Toronto Hydro', fr: 'Toronto Hydro' } },
      { id: 'hydro-ottawa', label: { en: 'Hydro Ottawa', fr: 'Hydro Ottawa' } },
      { id: 'alectra', label: { en: 'Alectra Utilities', fr: 'Alectra Utilities' } },
      { id: 'elexicon', label: { en: 'Elexicon Energy', fr: 'Elexicon Energy' } },
      { id: 'london-hydro', label: { en: 'London Hydro', fr: 'London Hydro' } },
      { id: 'enwin', label: { en: 'ENWIN Utilities', fr: 'ENWIN Utilities' } },
      { id: 'other', label: { en: 'Other Ontario LDC (specify)', fr: 'Autre distributeur local de l’Ontario (préciser)' } }
    ],
    preparer: {
      sectionTitle: { en: 'Preparer Information & Sign-Off', fr: 'Renseignements sur le préparateur et signature' },
      roles: [
        { id: 'lec', label: { en: 'Licensed Electrical Contractor (LEC) / Master Electrician', fr: 'Entrepreneur électricien titulaire de licence (LEC) / Maître électricien' } },
        { id: 'engineer', label: { en: 'Professional Engineer (P.Eng.)', fr: 'Ingénieur (ing. / P.Eng.)' } },
        { id: 'designer', label: { en: 'Electrical Designer', fr: 'Concepteur électrique' } },
        { id: 'owner', label: { en: 'Homeowner / Property Owner', fr: 'Propriétaire' } },
        { id: 'other', label: { en: 'Other (specify)', fr: 'Autre (préciser)' } }
      ],
      defaultRoleId: 'lec',
      allowOtherRole: true,
      includeLicenceField: true,
      licenceLabel: { en: 'ECRA / ESA Licence No. (optional)', fr: 'No licence ECRA / ESA (facultatif)' },
      licenceRequired: false,
      includeSealBox: false,
      note: {
        en: 'ESA Bulletin 8-3-16 Section 5 addresses “qualified person” for Rules 8-106 5) and 8-106 9) (non-residential facilities) and does not establish a universal P.Eng. seal requirement for residential Rule 8-106 8) calculations. Confirm permit eligibility with ESA.',
        fr: 'La section 5 du bulletin ESA 8-3-16 porte sur la « personne qualifiée » pour les règles 8-106 5) et 9) (installations non résidentielles) et n’impose pas universellement un sceau d’ingénieur pour les calculs résidentiels selon 8-106 8). Confirmez auprès de l’ESA.'
      }
    },
    uploadNote: {
      en: 'Ontario ESA Bulletin 8-3-16 (May 2025) uses 12 months of LDC hourly kWh data with a 125% factor and compares total demand to the lesser of conductor ampacity or overcurrent rating.',
      fr: 'Le bulletin ESA 8-3-16 (mai 2025) utilise 12 mois de données horaires LDC en kWh avec un facteur de 125 % et compare le total au moindre entre l’intensité des conducteurs et le calibre du disjoncteur.'
    },
    resultsGuidance: [
      {
        en: 'Service conductor ampacity check (ESA 8-3-16 Answer 3): Compare total load against the lesser of service conductor ampacity or main breaker rating (e.g., No. 2 AWG Al on a 100 A breaker is limited to 90 A per Table 39; No. 1 AWG Al permits 100 A per Table 4). Adjust Service Size accordingly if conductors are smaller.',
        fr: 'Vérification des conducteurs (ESA 8-3-16, réponse 3) : comparez la charge totale au moindre entre l’intensité admissible des conducteurs et le calibre du disjoncteur (p. ex., Al no 2 AWG sur disjoncteur 100 A = 90 A selon le tableau 39; Al no 1 AWG = 100 A selon le tableau 4).'
      },
      {
        en: 'Heat pump demand (ESA 8-3-16 Section 7): Enter heat pump nameplate ratings at 100% demand factor (Section 62 electric heating demand factors do not apply to heat pumps). If supplemented by non-interlocked electric heat, add supplemental heat per Section 62.',
        fr: 'Thermopompes (ESA 8-3-16, section 7) : appliquez un facteur de demande de 100 % à la plaque signalétique de la thermopompe (les facteurs de la section 62 ne s’appliquent pas). Ajoutez le chauffage électrique d’appoint non verrouillé selon la section 62.'
      }
    ],
    verificationChecklist: [
      {
        en: 'Verify existing service conductor size and ampacity (OESC Tables 4 and 39) — do not assume 100 A if fed by No. 2 AWG Al (90 A).',
        fr: 'Vérifier le calibre et l’intensité des conducteurs de branchement (tableaux 4 et 39 du CSEO) — ne pas présumer 100 A si alimenté en Al no 2 AWG (90 A).'
      },
      {
        en: 'Verify heat pump nameplate loads are entered at 100% demand factor per ESA Bulletin 8-3-16 Section 7.',
        fr: 'Vérifier que les charges de thermopompe sont saisies à 100 % conformément à la section 7 du bulletin ESA 8-3-16.'
      },
      {
        en: 'Confirm ESA Notification of Work / permit requirements and LDC data documentation with ESA.',
        fr: 'Confirmer les exigences de notification de travaux / permis et la documentation des données LDC auprès de l’ESA.'
      }
    ],
    getCompatibleWordings: (ctx) => {
      const bulletinCompatible =
        ctx.existingAdjustmentEnabled &&
        ctx.existingAdjustmentPercent === 125 &&
        !ctx.breakerLoadingEnabled &&
        !ctx.manualMode &&
        (ctx.cadenceMinutes === 60 || ctx.cadenceMinutes === null);

      if (bulletinCompatible) {
        return [
          {
            id: 'on-esa-8-3-16',
            isDefault: true,
            label: {
              en: '2024 OESC (29th Ed.) Rule 8-106 8) & ESA Bulletin 8-3-16 (May 2025)',
              fr: 'CSEO 2024 (29e éd.), règle 8-106 8) et bulletin ESA 8-3-16 (mai 2025)'
            }
          },
          {
            id: 'on-cec-8-106-8-general',
            label: {
              en: 'CSA C22.1:24 (CEC) Rule 8-106 8) — General historical demand method',
              fr: 'CSA C22.1:24 (CCÉ) règle 8-106 8) — Méthode générale de demande historique'
            }
          }
        ];
      }

      return [
        {
          id: 'on-oesc-custom',
          isDefault: true,
          label: {
            en: '2024 OESC (29th Ed.) Rule 8-106 8) — Modified/non-hourly parameters (confirm with ESA)',
            fr: 'CSEO 2024 (29e éd.), règle 8-106 8) — Paramètres modifiés/non horaires (confirmer auprès de l’ESA)'
          }
        },
        {
          id: 'on-cec-8-106-8-custom',
          label: {
            en: 'CSA C22.1:24 (CEC) Rule 8-106 8) — General historical demand method (user-configured)',
            fr: 'CSA C22.1:24 (CCÉ) règle 8-106 8) — Méthode générale (paramètres personnalisés)'
          }
        }
      ];
    }
  },

  NS: {
    id: 'NS',
    code: 'NS',
    category: 'province',
    name: { en: 'Nova Scotia', fr: 'Nouvelle-Écosse' },
    authorityName: {
      en: 'NS Dept. of Labour, Skills and Immigration (Chief Electrical Inspector) & Authorized Inspecting Utilities (e.g., Nova Scotia Power)',
      fr: 'Ministère du Travail, des Compétences et de l’Immigration de la N.-É. (Inspecteur en chef) et services publics inspecteurs (p. ex., Nova Scotia Power)'
    },
    adoptedCode: {
      en: 'CSA C22.1:24 (2024 CEC, adopted without amendments per Safety Bulletin 2024-35, effective July 2, 2024)',
      fr: 'CSA C22.1:24 (CCÉ 2024, adopté sans modification selon le bulletin de sécurité 2024-35, en vigueur le 2 juillet 2024)'
    },
    regulatoryStatus: 'verified_code_general_cec',
    supportsSmocHighlight: true,
    defaults: {
      existingAdjustmentEnabled: true,
      existingAdjustmentPercent: 125,
      breakerLoadingEnabled: true,
      breakerLoadingPercent: 80
    },
    terminology: {
      existingDemandLabel: {
        en: 'Historical Peak Demand (12-Month Max)',
        fr: 'Demande de pointe historique (max. 12 mois)'
      },
      augmentedLoadLabel: {
        en: 'Total Augmented Service Demand (CSA C22.1:24 Rule 8-106 8))',
        fr: 'Demande augmentée totale du service (CSA C22.1:24 règle 8-106 8))'
      },
      adjustmentFactorLabel: {
        en: 'Historical Demand Adjustment Factor',
        fr: 'Facteur d’ajustement de la demande historique'
      },
      breakerLoadingHelp: {
        en: 'Nova Scotia defaults to 80% breaker loading in SPARK (consistent with standard-rated continuous-duty equipment under CEC Rule 8-104). Confirm applicable breaker loading with Nova Scotia Power or the inspecting utility.',
        fr: 'En Nouvelle-Écosse, SPARK utilise 80 % de chargement du disjoncteur par défaut (conformément à la règle 8-104 du CCÉ). Confirmez le chargement applicable auprès de Nova Scotia Power ou du service public inspecteur.'
      },
      adjustmentFactorHelp: {
        en: 'Defaults to 125% as a conservative baseline. No published residential NS bulletin prescribing 100% vs. 125% for SMOC peak-amp or interval data was verified — confirm with the inspecting utility (e.g., Nova Scotia Power) before submission.',
        fr: 'Réglé à 125 % par défaut par prudence. Aucun bulletin résidentiel publié en N.-É. précisant 100 % ou 125 % pour les données SMOC ou d’intervalle n’a été vérifié — confirmez auprès du service public inspecteur (p. ex., Nova Scotia Power).'
      }
    },
    references: [
      {
        id: 'ns-safety-bulletin-2024-35',
        citation: { en: 'NS Safety Bulletin 2024-35 — Adoption of CSA C22.1:24 (effective July 2, 2024)', fr: 'Bulletin de sécurité de la N.-É. 2024-35 — Adoption de CSA C22.1:24 (en vigueur le 2 juillet 2024)' },
        detail: {
          en: 'Adopts the 2024 Canadian Electrical Code, Part I without code amendments under the Nova Scotia Electrical Code Regulations.',
          fr: 'Adopte le Code canadien de l’électricité 2024, Première partie sans modification en vertu du règlement de la Nouvelle-Écosse.'
        },
        url: 'https://novascotia.ca/lae/healthandsafety/docs/safety-bulletin-0000035-en.pdf'
      },
      {
        id: 'ns-electrical-regs',
        citation: { en: 'Nova Scotia Electrical Code Regulations (ss. 7–8) & Chief Electrical Inspector', fr: 'Nova Scotia Electrical Code Regulations (art. 7–8) et Inspecteur en chef en électricité' },
        detail: {
          en: 'Permits and electrical inspections are overseen by the Chief Electrical Inspector and delivered by seven authorized electric utilities including Nova Scotia Power.',
          fr: 'Les permis et inspections électriques sont supervisés par l’Inspecteur en chef et effectués par sept services publics autorisés, dont Nova Scotia Power.'
        },
        url: 'https://novascotia.ca/lae/publicsafety/electricalsafety.asp'
      },
      {
        id: 'ns-cec-8-106-8',
        citation: { en: 'CSA C22.1:24, Rule 8-106 8) & Rule 8-104', fr: 'CSA C22.1:24, règle 8-106 8) et règle 8-104' },
        detail: {
          en: 'Historical 12-month maximum demand calculation subject to Rule 8-104 5) and 6) continuous loading limits.',
          fr: 'Calcul selon la demande maximale historique sur 12 mois, sous réserve des limites de chargement continu de la règle 8-104 5) et 6).'
        }
      }
    ],
    utilities: [
      { id: 'nspi', label: { en: 'Nova Scotia Power (NSPI)', fr: 'Nova Scotia Power (NSPI)' } },
      { id: 'berwick', label: { en: 'Berwick Electric Commission', fr: 'Berwick Electric Commission' } },
      { id: 'antigonish', label: { en: 'Town of Antigonish Electric Utility', fr: 'Service électrique de Town of Antigonish' } },
      { id: 'lunenburg', label: { en: 'Town of Lunenburg Electric Utility', fr: 'Service électrique de Town of Lunenburg' } },
      { id: 'mahone-bay', label: { en: 'Town of Mahone Bay Electric Utility', fr: 'Service électrique de Town of Mahone Bay' } },
      { id: 'riverport', label: { en: 'Riverport Electric Light Commission', fr: 'Riverport Electric Light Commission' } },
      { id: 'other', label: { en: 'Other Utility / Data Source (specify)', fr: 'Autre service public / source de données (préciser)' } }
    ],
    preparer: {
      ...GENERIC_PREPARER_BASE,
      includeLicenceField: true,
      licenceLabel: { en: 'Licence / Permit Ref. (optional)', fr: 'No licence / réf. permis (facultatif)' }
    },
    uploadNote: {
      en: 'Nova Scotia supports both Flexible interval data (CSV/XLSX/XML) and NS Power SMOC XLSX exports (reads Interval Period End Timestamp Local and max of Max A(a) / Max A(c)).',
      fr: 'La Nouvelle-Écosse prend en charge les données flexibles (CSV/XLSX/XML) et les fichiers XLSX SMOC de NS Power (lit Interval Period End Timestamp Local et le maximum de Max A(a) / Max A(c)).'
    },
    fallbackNotice: {
      en: 'Verification notice: While Nova Scotia adopted CSA C22.1:24 (Safety Bulletin 2024-35), no published provincial residential bulletin specifically prescribing SMOC Max A(a)/Max A(c) interpretation, 80% breaker loading, or 100% vs. 125% adjustment factors was verified. Confirm calculation assumptions with the inspecting utility (e.g., Nova Scotia Power) before permit submission.',
      fr: 'Avis de vérification : bien que la Nouvelle-Écosse ait adopté CSA C22.1:24 (bulletin 2024-35), aucun bulletin résidentiel provincial publié précisant l’interprétation SMOC Max A(a)/Max A(c), le chargement à 80 % ou le facteur de 100 % c. 125 % n’a été vérifié. Confirmez les hypothèses auprès du service public inspecteur (p. ex., Nova Scotia Power).'
    },
    resultsGuidance: [
      {
        en: 'NS Power SMOC mode derives peak interval current from max(Max A(a), Max A(c)) across phases and defaults to 80% breaker loading.',
        fr: 'Le mode SMOC de NS Power dérive le courant de pointe par intervalle du maximum entre Max A(a) et Max A(c) et règle le chargement du disjoncteur à 80 % par défaut.'
      },
      {
        en: 'Confirm with Nova Scotia Power or your local inspecting utility whether 80% breaker loading and 100% vs. 125% adjustment apply to your specific meter data format.',
        fr: 'Confirmez auprès de Nova Scotia Power ou de votre service public inspecteur si le chargement de 80 % et le facteur de 100 % ou 125 % s’appliquent à votre format de données.'
      }
    ],
    verificationChecklist: [
      {
        en: 'Confirm 80% breaker loading and historical adjustment factor (100% vs. 125%) with the inspecting utility (e.g., Nova Scotia Power).',
        fr: 'Confirmer le chargement du disjoncteur (80 %) et le facteur d’ajustement historique (100 % c. 125 %) auprès du service public inspecteur (p. ex., Nova Scotia Power).'
      },
      {
        en: 'Verify service conductor ampacity, main breaker continuous-duty rating (Rule 8-104), and permit requirements under NS Electrical Code Regulations.',
        fr: 'Vérifier l’intensité admissible des conducteurs, le calibre du disjoncteur principal (règle 8-104) et les exigences de permis en Nouvelle-Écosse.'
      }
    ],
    getCompatibleWordings: (ctx) => {
      const uses80 = ctx.breakerLoadingEnabled && ctx.breakerLoadingPercent === 80;
      return [
        {
          id: uses80 ? 'ns-cec-8-106-8-80pct' : 'ns-cec-8-106-8-custom',
          isDefault: true,
          label: uses80
            ? {
                en: 'CSA C22.1:24 Rule 8-106 8) & Rule 8-104 (80% loading) — Nova Scotia Electrical Code Regulations',
                fr: 'CSA C22.1:24 règle 8-106 8) et règle 8-104 (chargement 80 %) — Règlement électrique de la N.-É.'
              }
            : {
                en: 'CSA C22.1:24 Rule 8-106 8) — Nova Scotia (user-configured assumptions; confirm with inspecting utility)',
                fr: 'CSA C22.1:24 règle 8-106 8) — Nouvelle-Écosse (hypothèses personnalisées; confirmer auprès du service public)'
              }
        },
        {
          id: 'ns-cec-general',
          label: {
            en: 'CSA C22.1:24 (CEC) Rule 8-106 8) — General historical demand method (confirm with inspecting utility)',
            fr: 'CSA C22.1:24 (CCÉ) règle 8-106 8) — Méthode générale de demande historique (confirmer auprès du service public)'
          }
        }
      ];
    }
  },

  AB: {
    id: 'AB',
    code: 'AB',
    category: 'province',
    name: { en: 'Alberta', fr: 'Alberta' },
    authorityName: {
      en: 'Alberta Municipal Affairs / Safety Codes Council (and accredited municipal/agency AHJs)',
      fr: 'Alberta Municipal Affairs / Safety Codes Council (et autorités accréditées locales)'
    },
    adoptedCode: {
      en: 'CSA C22.1:24 (in force April 1, 2025; Alberta Electrical Utility Code separately in force)',
      fr: 'CSA C22.1:24 (en vigueur le 1er avril 2025; Alberta Electrical Utility Code en vigueur séparément)'
    },
    regulatoryStatus: 'verified_code_general_cec',
    defaults: { existingAdjustmentEnabled: true, existingAdjustmentPercent: 125, breakerLoadingEnabled: false, breakerLoadingPercent: 80 },
    terminology: GENERAL_TERMINOLOGY,
    references: [
      {
        id: 'ab-codes',
        citation: { en: 'Alberta Electrical Codes — CSA C22.1:24 (in force April 1, 2025)', fr: 'Codes électriques de l’Alberta — CSA C22.1:24 (en vigueur le 1er avril 2025)' },
        detail: {
          en: 'CSA C22.1:24 is adopted in Alberta; STANDATA 24-ECB-008 covers Section 8 generally but does not address the 12-month residential historical-demand method.',
          fr: 'CSA C22.1:24 est en vigueur en Alberta; STANDATA 24-ECB-008 traite de la section 8 en général mais ne couvre pas la méthode résidentielle sur 12 mois.'
        },
        url: 'https://www.alberta.ca/electrical-codes-and-standards'
      },
      {
        id: 'ab-cec-8-106-8',
        citation: { en: 'CSA C22.1:24, Rule 8-106 8) & Rule 8-104', fr: 'CSA C22.1:24, règle 8-106 8) et règle 8-104' },
        detail: {
          en: 'General CEC historical 12-month demand framework; confirm local Safety Codes Officer acceptance.',
          fr: 'Cadre général du CCÉ pour la demande historique sur 12 mois; confirmer auprès d’un agent des codes de sécurité.'
        }
      }
    ],
    utilities: [
      { id: 'epcor', label: { en: 'EPCOR Distribution & Transmission', fr: 'EPCOR Distribution & Transmission' } },
      { id: 'enmax', label: { en: 'ENMAX Power', fr: 'ENMAX Power' } },
      { id: 'fortis-ab', label: { en: 'FortisAlberta', fr: 'FortisAlberta' } },
      { id: 'atco', label: { en: 'ATCO Electric', fr: 'ATCO Electric' } },
      { id: 'other', label: { en: 'Other Utility / Data Logger (specify)', fr: 'Autre service public / enregistreur (préciser)' } }
    ],
    preparer: GENERIC_PREPARER_BASE,
    fallbackNotice: makeGenericFallbackNotice(
      { en: 'the accredited Alberta Safety Codes Officer / AHJ', fr: 'l’agent des codes de sécurité / AC accréditée de l’Alberta' },
      { en: 'STANDATA 24-ECB-008 does not address 12-month residential historical demand', fr: 'STANDATA 24-ECB-008 ne traite pas de la demande historique résidentielle sur 12 mois' }
    ),
    resultsGuidance: [
      {
        en: 'CSA C22.1:24 has been in force in Alberta since April 1, 2025; STANDATA 24-ECB-008 does not establish a provincial 12-month residential historical-demand factor.',
        fr: 'CSA C22.1:24 est en vigueur en Alberta depuis le 1er avril 2025; STANDATA 24-ECB-008 n’établit pas de facteur provincial pour la demande historique résidentielle sur 12 mois.'
      }
    ],
    verificationChecklist: [
      {
        en: 'Confirm Rule 8-106 8) methodology, adjustment factor, and breaker loading with the local Alberta Safety Codes Officer / AHJ.',
        fr: 'Confirmer la méthodologie de la règle 8-106 8), le facteur d’ajustement et le chargement du disjoncteur auprès de l’agent des codes de sécurité / AC locale.'
      },
      {
        en: 'Verify service conductor ampacity, Rule 8-104 limits, and utility distribution requirements.',
        fr: 'Vérifier l’intensité admissible des conducteurs, les limites de la règle 8-104 et les exigences du distributeur.'
      }
    ],
    getCompatibleWordings: (ctx) =>
      standardGeneralWordings(
        { en: 'CSA C22.1:24 (Alberta)', fr: 'CSA C22.1:24 (Alberta)' },
        { en: 'Alberta AHJ / Safety Codes Officer', fr: 'l’AC / agent des codes de sécurité de l’Alberta' },
        ctx
      )
  },

  SK: {
    id: 'SK',
    code: 'SK',
    category: 'province',
    name: { en: 'Saskatchewan', fr: 'Saskatchewan' },
    authorityName: {
      en: 'Technical Safety Authority of Saskatchewan (TSASK)',
      fr: 'Technical Safety Authority of Saskatchewan (TSASK)'
    },
    adoptedCode: {
      en: '2024 Canadian Electrical Code (CSA C22.1:24, enforced June 1, 2025)',
      fr: 'Code canadien de l’électricité 2024 (CSA C22.1:24, appliqué depuis le 1er juin 2025)'
    },
    regulatoryStatus: 'verified_code_general_cec',
    defaults: { existingAdjustmentEnabled: true, existingAdjustmentPercent: 125, breakerLoadingEnabled: false, breakerLoadingPercent: 80 },
    terminology: GENERAL_TERMINOLOGY,
    references: [
      {
        id: 'sk-tsask-2024',
        citation: { en: 'TSASK — 2024 Canadian Electrical Code (adopted Mar 1, 2025; enforced Jun 1, 2025)', fr: 'TSASK — Code canadien de l’électricité 2024 (adopté le 1er mars 2025; appliqué le 1er juin 2025)' },
        detail: {
          en: '2024 Saskatchewan Interpretations cover other Rule 8-106 subrules; no dedicated residential 12-month historical-demand bulletin was verified.',
          fr: 'Les interprétations 2024 de la Saskatchewan traitent d’autres alinéas de la règle 8-106; aucun bulletin dédié à la demande historique résidentielle sur 12 mois n’a été vérifié.'
        },
        url: 'https://www.tsask.ca/electrical/'
      }
    ],
    utilities: [
      { id: 'saskpower', label: { en: 'SaskPower', fr: 'SaskPower' } },
      { id: 'saskatoon-light', label: { en: 'Saskatoon Light & Power', fr: 'Saskatoon Light & Power' } },
      { id: 'swift-current', label: { en: 'City of Swift Current Light & Power', fr: 'City of Swift Current Light & Power' } },
      { id: 'other', label: { en: 'Other Utility / Data Logger (specify)', fr: 'Autre service public / enregistreur (préciser)' } }
    ],
    preparer: GENERIC_PREPARER_BASE,
    fallbackNotice: makeGenericFallbackNotice({ en: 'TSASK', fr: 'TSASK' }),
    resultsGuidance: [
      {
        en: 'TSASK enforces the 2024 CEC (since June 1, 2025). Confirm residential Rule 8-106 8) documentation and adjustment assumptions with TSASK Electrical Inspections.',
        fr: 'TSASK applique le CCÉ 2024 (depuis le 1er juin 2025). Confirmez la documentation et les hypothèses de la règle 8-106 8) auprès de TSASK.'
      }
    ],
    verificationChecklist: [
      {
        en: 'Confirm Rule 8-106 8) acceptance, adjustment factor, and breaker loading with TSASK.',
        fr: 'Confirmer l’acceptation de la règle 8-106 8), le facteur d’ajustement et le chargement du disjoncteur auprès de TSASK.'
      },
      {
        en: 'Verify existing service conductor ampacity and Rule 8-104 continuous-duty limits on site.',
        fr: 'Vérifier sur place l’intensité admissible des conducteurs existants et les limites de la règle 8-104.'
      }
    ],
    getCompatibleWordings: (ctx) =>
      standardGeneralWordings(
        { en: '2024 CEC (Saskatchewan)', fr: 'CCÉ 2024 (Saskatchewan)' },
        { en: 'TSASK', fr: 'TSASK' },
        ctx
      )
  },

  MB: {
    id: 'MB',
    code: 'MB',
    category: 'province',
    name: { en: 'Manitoba', fr: 'Manitoba' },
    authorityName: {
      en: 'Inspection and Technical Services Manitoba / Manitoba Hydro / City of Winnipeg',
      fr: 'Services d’inspection et techniques du Manitoba / Manitoba Hydro / Ville de Winnipeg'
    },
    adoptedCode: {
      en: 'Manitoba Electrical Code (M.R. 30/2026 — CSA C22.1:24 with Manitoba amendments)',
      fr: 'Code de l’électricité du Manitoba (R.M. 30/2026 — CSA C22.1:24 avec modifications du Manitoba)'
    },
    regulatoryStatus: 'verified_code_general_cec',
    defaults: { existingAdjustmentEnabled: true, existingAdjustmentPercent: 125, breakerLoadingEnabled: false, breakerLoadingPercent: 80 },
    terminology: GENERAL_TERMINOLOGY,
    references: [
      {
        id: 'mb-code-2026',
        citation: { en: 'Manitoba Electrical Code, M.R. 30/2026 (CSA C22.1:24 with Manitoba amendments)', fr: 'Code de l’électricité du Manitoba, R.M. 30/2026 (CSA C22.1:24 avec modifications)' },
        detail: {
          en: 'Adopts CSA C22.1:24 with Manitoba amendments.',
          fr: 'Adopte CSA C22.1:24 avec les modifications du Manitoba.'
        },
        url: 'https://web2.gov.mb.ca/laws/regs/annual/2026/030.php?lang=en'
      },
      {
        id: 'mb-hydro-interp',
        citation: { en: 'Manitoba Hydro Technical Interpretations (p. 22 — Rule 8-106 9) distinction)', fr: 'Manitoba Hydro Technical Interpretations (p. 22 — distinction règle 8-106 9))' },
        detail: {
          en: 'Manitoba Hydro requires notification prior to load increases (including Winnipeg). Note: Rule 8-106 9) (24-month non-residential demonstrated load) is distinct from Rule 8-106 8).',
          fr: 'Manitoba Hydro exige un avis avant toute augmentation de charge (y compris à Winnipeg). Note : la règle 8-106 9) (24 mois, non résidentiel) est distincte de la règle 8-106 8).'
        },
        url: 'https://www.hydro.mb.ca/docs/permits/technical-interpretations-v0626.pdf'
      }
    ],
    utilities: [
      { id: 'manitoba-hydro', label: { en: 'Manitoba Hydro', fr: 'Manitoba Hydro' } },
      { id: 'other', label: { en: 'Other / Data Logger (specify)', fr: 'Autre / enregistreur de données (préciser)' } }
    ],
    preparer: GENERIC_PREPARER_BASE,
    fallbackNotice: makeGenericFallbackNotice(
      { en: 'Manitoba Hydro / City of Winnipeg / Inspection and Technical Services Manitoba', fr: 'Manitoba Hydro / Ville de Winnipeg / Services d’inspection et techniques du Manitoba' },
      { en: 'do not conflate Rule 8-106 8) with Manitoba Hydro’s Rule 8-106 9) non-residential 24-month process', fr: 'ne pas confondre la règle 8-106 8) avec le processus non résidentiel de 24 mois de la règle 8-106 9)' }
    ),
    resultsGuidance: [
      {
        en: 'Manitoba Hydro requires notification before a service load increase (including within Winnipeg).',
        fr: 'Manitoba Hydro exige un avis préalable avant toute augmentation de charge du service (y compris à Winnipeg).'
      },
      {
        en: 'Do not conflate Rule 8-106 8) with Rule 8-106 9): Manitoba Hydro’s 24-month demonstrated-load pre-approval guidance applies to Rule 8-106 9) (non-residential). Confirm Rule 8-106 8) acceptance directly with Manitoba Hydro / the local AHJ.',
        fr: 'Ne confondez pas la règle 8-106 8) et la règle 8-106 9) : les directives de 24 mois de Manitoba Hydro visent la règle 8-106 9) (non résidentiel). Confirmez l’acceptation de la règle 8-106 8) auprès de Manitoba Hydro ou de l’AC locale.'
      }
    ],
    verificationChecklist: [
      {
        en: 'Notify Manitoba Hydro prior to increasing service load and confirm Rule 8-106 8) acceptance with Manitoba Hydro / City of Winnipeg.',
        fr: 'Aviser Manitoba Hydro avant d’augmenter la charge du service et confirmer l’acceptation de la règle 8-106 8) auprès de Manitoba Hydro / Ville de Winnipeg.'
      },
      {
        en: 'Confirm conductor ampacity, Rule 8-104 limits, and adjustment factor assumptions on site.',
        fr: 'Confirmer sur place l’intensité des conducteurs, les limites de la règle 8-104 et le facteur d’ajustement.'
      }
    ],
    getCompatibleWordings: (ctx) =>
      standardGeneralWordings(
        { en: 'Manitoba Electrical Code (M.R. 30/2026)', fr: 'Code de l’électricité du Manitoba (R.M. 30/2026)' },
        { en: 'Manitoba Hydro / local AHJ', fr: 'Manitoba Hydro / AC locale' },
        ctx
      )
  },

  QC: {
    id: 'QC',
    code: 'QC',
    category: 'province',
    name: { en: 'Quebec', fr: 'Québec' },
    authorityName: {
      en: 'Régie du bâtiment du Québec (RBQ)',
      fr: 'Régie du bâtiment du Québec (RBQ)'
    },
    adoptedCode: {
      en: 'Quebec Construction Code, Chapter V – Electricity (CSA C22.10:26, effective March 26, 2026; transitional period to October 17, 2027)',
      fr: 'Code de construction du Québec, chapitre V – Électricité (CSA C22.10:26, en vigueur le 26 mars 2026; période transitoire jusqu’au 17 octobre 2027)'
    },
    regulatoryStatus: 'verified_code_general_cec',
    defaults: { existingAdjustmentEnabled: true, existingAdjustmentPercent: 125, breakerLoadingEnabled: false, breakerLoadingPercent: 80 },
    terminology: GENERAL_TERMINOLOGY,
    references: [
      {
        id: 'qc-rbq-code',
        citation: { en: 'Quebec Construction Code, Chapter V – Electricity (CSA C22.10:26)', fr: 'Code de construction du Québec, chapitre V – Électricité (CSA C22.10:26)' },
        detail: {
          en: 'Based on the 25th edition CEC with Quebec modifications (effective March 26, 2026; transitional rules apply for qualifying work started before October 17, 2027).',
          fr: 'Basé sur la 25e édition du CCÉ avec modifications du Québec (en vigueur le 26 mars 2026; période transitoire jusqu’au 17 octobre 2027 pour les travaux admissibles).'
        },
        url: 'https://www.rbq.gouv.qc.ca/domaines-dintervention/electricite/la-rbq-et-lelectricite/reglementation/ce-qui-sapplique/'
      }
    ],
    utilities: [
      { id: 'hydro-quebec', label: { en: 'Hydro-Québec', fr: 'Hydro-Québec' } },
      { id: 'hydro-sherbrooke', label: { en: 'Hydro-Sherbrooke', fr: 'Hydro-Sherbrooke' } },
      { id: 'hydro-westmount', label: { en: 'Hydro Westmount', fr: 'Hydro Westmount' } },
      { id: 'municipal-qc', label: { en: 'Other Municipal Utility (AREQ)', fr: 'Autre réseau municipal (AREQ)' } },
      { id: 'other', label: { en: 'Other / Data Logger (specify)', fr: 'Autre / enregistreur de données (préciser)' } }
    ],
    preparer: {
      ...GENERIC_PREPARER_BASE,
      roles: [
        { id: 'cmeq', label: { en: 'Master Electrician (CMEQ Member)', fr: 'Maître électricien (membre de la CMEQ)' } },
        { id: 'engineer', label: { en: 'Engineer (OIQ)', fr: 'Ingénieur (OIQ)' } },
        { id: 'designer', label: { en: 'Electrical Designer / Energy Advisor', fr: 'Concepteur électrique / Conseiller en énergie' } },
        { id: 'owner', label: { en: 'Building / Home Owner', fr: 'Propriétaire' } },
        { id: 'other', label: { en: 'Other (specify)', fr: 'Autre (préciser)' } }
      ],
      defaultRoleId: 'cmeq',
      includeLicenceField: true,
      licenceLabel: { en: 'RBQ / CMEQ Licence No. (if applicable)', fr: 'No de licence RBQ / CMEQ (s’il y a lieu)' }
    },
    fallbackNotice: makeGenericFallbackNotice(
      { en: 'the Régie du bâtiment du Québec (RBQ)', fr: 'la Régie du bâtiment du Québec (RBQ)' },
      { en: 'CSA C22.10:26 with Quebec modifications', fr: 'CSA C22.10:26 avec modifications du Québec' }
    ),
    resultsGuidance: [
      {
        en: 'Quebec applies the Construction Code, Chapter V – Electricity (CSA C22.10:26, effective March 26, 2026, with transitional period to October 17, 2027). No dedicated residential 12-month historical-demand RBQ directive was verified.',
        fr: 'Le Québec applique le Code de construction, chapitre V – Électricité (CSA C22.10:26, en vigueur le 26 mars 2026, période transitoire jusqu’au 17 octobre 2027). Aucune directive résidentielle propre à la demande historique sur 12 mois n’a été vérifiée.'
      },
      {
        en: 'Confirm Rule 8-106 8) applicability, Quebec-specific modifications, and Hydro-Québec / utility service connection requirements with a Master Electrician (CMEQ) and the RBQ.',
        fr: 'Confirmez l’applicabilité de la règle 8-106 8), les modifications du Québec et les exigences de raccordement d’Hydro-Québec auprès d’un maître électricien (CMEQ) et de la RBQ.'
      }
    ],
    verificationChecklist: [
      {
        en: 'Verify Quebec modifications in Chapter V – Electricity (CSA C22.10:26) and confirm Rule 8-106 8) acceptance with the RBQ.',
        fr: 'Vérifier les modifications du Québec au chapitre V – Électricité (CSA C22.10:26) et confirmer l’acceptation de la règle 8-106 8) auprès de la RBQ.'
      },
      {
        en: 'Confirm electrical work licensing (CMEQ/RBQ) and Hydro-Québec / municipal utility service limits.',
        fr: 'Confirmer les exigences de licence (CMEQ/RBQ) et les limites de branchement d’Hydro-Québec ou du réseau municipal.'
      }
    ],
    getCompatibleWordings: (ctx) =>
      standardGeneralWordings(
        { en: 'Quebec Construction Code Ch. V (CSA C22.10:26)', fr: 'Code de construction du Québec, chap. V (CSA C22.10:26)' },
        { en: 'RBQ', fr: 'la RBQ' },
        ctx
      )
  },

  NB: {
    id: 'NB',
    code: 'NB',
    category: 'province',
    name: { en: 'New Brunswick', fr: 'Nouveau-Brunswick' },
    authorityName: {
      en: 'Technical Inspection Services (Dept. of Justice and Public Safety)',
      fr: 'Services d’inspection technique (Ministère de la Justice et de la Sécurité publique)'
    },
    adoptedCode: {
      en: '2024 Canadian Electrical Code with New Brunswick amendments (Regulation 84-165)',
      fr: 'Code canadien de l’électricité 2024 avec modifications du Nouveau-Brunswick (Règlement 84-165)'
    },
    regulatoryStatus: 'verified_code_general_cec',
    defaults: { existingAdjustmentEnabled: true, existingAdjustmentPercent: 125, breakerLoadingEnabled: false, breakerLoadingPercent: 80 },
    terminology: GENERAL_TERMINOLOGY,
    references: [
      {
        id: 'nb-reg-84-165',
        citation: { en: 'NB Regulation 84-165 — 2024 CEC with New Brunswick amendments', fr: 'Règlement du N.-B. 84-165 — CCÉ 2024 avec modifications du Nouveau-Brunswick' },
        detail: {
          en: 'Administered by Technical Inspection Services / Services d’inspection technique. No dedicated residential Rule 8-106 8) bulletin was verified.',
          fr: 'Administré par Services d’inspection technique. Aucun bulletin résidentiel dédié à la règle 8-106 8) n’a été vérifié.'
        },
        url: 'https://laws.gnb.ca/en/document/cr/84-165'
      }
    ],
    utilities: [
      { id: 'nb-power', label: { en: 'NB Power / Énergie NB', fr: 'Énergie NB / NB Power' } },
      { id: 'saint-john-energy', label: { en: 'Saint John Energy', fr: 'Saint John Energy' } },
      { id: 'edmundston', label: { en: 'Énergie Edmundston', fr: 'Énergie Edmundston' } },
      { id: 'other', label: { en: 'Other Utility / Data Logger (specify)', fr: 'Autre service public / enregistreur (préciser)' } }
    ],
    preparer: GENERIC_PREPARER_BASE,
    fallbackNotice: makeGenericFallbackNotice({ en: 'Technical Inspection Services (NB)', fr: 'Services d’inspection technique (N.-B.)' }),
    resultsGuidance: [
      {
        en: 'New Brunswick adopts the 2024 CEC with NB amendments (Reg. 84-165). Confirm historical demand adjustment and breaker loading assumptions with Technical Inspection Services.',
        fr: 'Le Nouveau-Brunswick adopte le CCÉ 2024 avec modifications (Règl. 84-165). Confirmez le facteur d’ajustement et le chargement du disjoncteur auprès des Services d’inspection technique.'
      }
    ],
    verificationChecklist: [
      {
        en: 'Confirm Rule 8-106 8) acceptance, adjustment factor, and breaker loading with Technical Inspection Services.',
        fr: 'Confirmer l’acceptation de la règle 8-106 8), le facteur d’ajustement et le chargement du disjoncteur auprès des Services d’inspection technique.'
      },
      {
        en: 'Verify service conductor ampacity, Rule 8-104 limits, and utility connection requirements.',
        fr: 'Vérifier l’intensité des conducteurs, les limites de la règle 8-104 et les exigences du service public.'
      }
    ],
    getCompatibleWordings: (ctx) =>
      standardGeneralWordings(
        { en: '2024 CEC (NB Reg. 84-165)', fr: 'CCÉ 2024 (Règl. N.-B. 84-165)' },
        { en: 'Technical Inspection Services (NB)', fr: 'Services d’inspection technique (N.-B.)' },
        ctx
      )
  },

  PE: {
    id: 'PE',
    code: 'PE',
    category: 'province',
    name: { en: 'Prince Edward Island', fr: 'Île-du-Prince-Édouard' },
    authorityName: {
      en: 'Inspection Services — Chief Electrical Inspector (PEI)',
      fr: 'Services d’inspection — Inspecteur en chef en électricité (Î.-P.-É.)'
    },
    adoptedCode: {
      en: '2024 Canadian Electrical Code (Electrical Inspection and Code Regulations, consolidated Oct. 2024)',
      fr: 'Code canadien de l’électricité 2024 (Electrical Inspection and Code Regulations, codifié oct. 2024)'
    },
    regulatoryStatus: 'verified_code_general_cec',
    defaults: { existingAdjustmentEnabled: true, existingAdjustmentPercent: 125, breakerLoadingEnabled: false, breakerLoadingPercent: 80 },
    terminology: GENERAL_TERMINOLOGY,
    references: [
      {
        id: 'pe-regs-2024',
        citation: { en: 'PEI Electrical Inspection and Code Regulations — 2024 CEC', fr: 'Electrical Inspection and Code Regulations (Î.-P.-É.) — CCÉ 2024' },
        detail: {
          en: 'Overseen by PEI Inspection Services / Chief Electrical Inspector. No dedicated residential Rule 8-106 8) bulletin was verified.',
          fr: 'Supervisé par les Services d’inspection / Inspecteur en chef de l’Î.-P.-É. Aucun bulletin résidentiel dédié à la règle 8-106 8) n’a été vérifié.'
        },
        url: 'https://www.princeedwardisland.ca/sites/default/files/legislation/e03-1-electrical_inspection_act_electrical_inspection_and_code_regulations_0.pdf'
      }
    ],
    utilities: [
      { id: 'maritime-electric', label: { en: 'Maritime Electric', fr: 'Maritime Electric' } },
      { id: 'summerside', label: { en: 'City of Summerside Electric', fr: 'Service électrique de Summerside' } },
      { id: 'other', label: { en: 'Other Utility / Data Logger (specify)', fr: 'Autre service public / enregistreur (préciser)' } }
    ],
    preparer: GENERIC_PREPARER_BASE,
    fallbackNotice: makeGenericFallbackNotice({ en: 'the PEI Chief Electrical Inspector', fr: 'l’Inspecteur en chef en électricité de l’Î.-P.-É.' }),
    resultsGuidance: [
      {
        en: 'Confirm Rule 8-106 8) historical demand acceptance, adjustment factor, and breaker loading with PEI Inspection Services / Chief Electrical Inspector.',
        fr: 'Confirmez l’acceptation de la règle 8-106 8), le facteur d’ajustement et le chargement du disjoncteur auprès de l’Inspecteur en chef de l’Î.-P.-É.'
      }
    ],
    verificationChecklist: [
      {
        en: 'Confirm active regulations and Rule 8-106 8) assumptions with the PEI Chief Electrical Inspector.',
        fr: 'Confirmer les règlements en vigueur et les hypothèses de la règle 8-106 8) auprès de l’Inspecteur en chef de l’Î.-P.-É.'
      },
      {
        en: 'Verify service conductor ampacity and Rule 8-104 limits on site.',
        fr: 'Vérifier sur place l’intensité des conducteurs et les limites de la règle 8-104.'
      }
    ],
    getCompatibleWordings: (ctx) =>
      standardGeneralWordings(
        { en: '2024 CEC (PEI)', fr: 'CCÉ 2024 (Î.-P.-É.)' },
        { en: 'PEI Chief Electrical Inspector', fr: 'l’Inspecteur en chef (Î.-P.-É.)' },
        ctx
      )
  },

  NL: {
    id: 'NL',
    code: 'NL',
    category: 'province',
    name: { en: 'Newfoundland and Labrador', fr: 'Terre-Neuve-et-Labrador' },
    authorityName: {
      en: 'Department of Government Services — Chief Electrical Inspector (NL)',
      fr: 'Department of Government Services — Inspecteur en chef en électricité (T.-N.-L.)'
    },
    adoptedCode: {
      en: '2024 Canadian Electrical Code (CSA C22.1:24, enforced July 1, 2024 per Bulletin EB 02/24)',
      fr: 'Code canadien de l’électricité 2024 (CSA C22.1:24, appliqué le 1er juillet 2024 selon le bulletin EB 02/24)'
    },
    regulatoryStatus: 'verified_code_general_cec',
    defaults: { existingAdjustmentEnabled: true, existingAdjustmentPercent: 125, breakerLoadingEnabled: false, breakerLoadingPercent: 80 },
    terminology: GENERAL_TERMINOLOGY,
    references: [
      {
        id: 'nl-eb-02-24',
        citation: { en: 'NL Bulletin EB 02/24 — Adoption of 2024 CEC (enforced July 1, 2024)', fr: 'Bulletin EB 02/24 (T.-N.-L.) — Adoption du CCÉ 2024 (appliqué le 1er juillet 2024)' },
        detail: {
          en: 'Issued by the NL Department of Government Services / Chief Electrical Inspector. No dedicated residential Rule 8-106 8) bulletin was verified.',
          fr: 'Publié par l’Inspecteur en chef de T.-N.-L. Aucun bulletin résidentiel dédié à la règle 8-106 8) n’a été vérifié.'
        },
        url: 'https://www.gov.nl.ca/gs/files/EBulletin-CEC-Code-2024-Adoption.pdf'
      }
    ],
    utilities: [
      { id: 'nl-power', label: { en: 'Newfoundland Power', fr: 'Newfoundland Power' } },
      { id: 'nl-hydro', label: { en: 'Newfoundland and Labrador Hydro', fr: 'Newfoundland and Labrador Hydro' } },
      { id: 'other', label: { en: 'Other Utility / Data Logger (specify)', fr: 'Autre service public / enregistreur (préciser)' } }
    ],
    preparer: GENERIC_PREPARER_BASE,
    fallbackNotice: makeGenericFallbackNotice({ en: 'the NL Chief Electrical Inspector', fr: 'l’Inspecteur en chef en électricité de T.-N.-L.' }),
    resultsGuidance: [
      {
        en: 'NL enforces the 2024 CEC (Bulletin EB 02/24). Confirm residential Rule 8-106 8) acceptance, adjustment factor, and breaker loading with the Chief Electrical Inspector.',
        fr: 'T.-N.-L. applique le CCÉ 2024 (bulletin EB 02/24). Confirmez l’acceptation de la règle 8-106 8), le facteur d’ajustement et le chargement du disjoncteur auprès de l’Inspecteur en chef.'
      }
    ],
    verificationChecklist: [
      {
        en: 'Confirm Rule 8-106 8) acceptance, adjustment factor, and breaker loading with the NL Chief Electrical Inspector.',
        fr: 'Confirmer l’acceptation de la règle 8-106 8), le facteur d’ajustement et le chargement du disjoncteur auprès de l’Inspecteur en chef de T.-N.-L.'
      },
      {
        en: 'Verify service conductor ampacity and Rule 8-104 limits on site.',
        fr: 'Vérifier sur place l’intensité des conducteurs et les limites de la règle 8-104.'
      }
    ],
    getCompatibleWordings: (ctx) =>
      standardGeneralWordings(
        { en: '2024 CEC (NL Bulletin EB 02/24)', fr: 'CCÉ 2024 (T.-N.-L., bulletin EB 02/24)' },
        { en: 'NL Chief Electrical Inspector', fr: 'l’Inspecteur en chef (T.-N.-L.)' },
        ctx
      )
  },

  YT: {
    id: 'YT',
    code: 'YT',
    category: 'territory',
    name: { en: 'Yukon', fr: 'Yukon' },
    authorityName: {
      en: 'Community Services, Building Safety — Chief Electrical Inspector (Yukon)',
      fr: 'Services aux collectivités, Sécurité des bâtiments — Inspecteur en chef en électricité (Yukon)'
    },
    adoptedCode: {
      en: '2024 Canadian Electrical Code (effective April 1, 2025 per Bulletin 25-01)',
      fr: 'Code canadien de l’électricité 2024 (en vigueur le 1er avril 2025 selon le bulletin 25-01)'
    },
    regulatoryStatus: 'verified_code_general_cec',
    defaults: { existingAdjustmentEnabled: true, existingAdjustmentPercent: 125, breakerLoadingEnabled: false, breakerLoadingPercent: 80 },
    terminology: GENERAL_TERMINOLOGY,
    references: [
      {
        id: 'yt-bulletin-25-01',
        citation: { en: 'Yukon Building Safety Bulletin 25-01 — 2024 CEC (effective April 1, 2025)', fr: 'Bulletin de sécurité des bâtiments du Yukon 25-01 — CCÉ 2024 (en vigueur le 1er avril 2025)' },
        detail: {
          en: 'Adopts the 2024 CEC in Yukon. No dedicated residential Rule 8-106 8) historical-demand bulletin was verified.',
          fr: 'Adopte le CCÉ 2024 au Yukon. Aucun bulletin résidentiel dédié à la règle 8-106 8) n’a été vérifié.'
        }
      }
    ],
    utilities: [
      { id: 'atco-yukon', label: { en: 'ATCO Electric Yukon', fr: 'ATCO Electric Yukon' } },
      { id: 'yukon-energy', label: { en: 'Yukon Energy', fr: 'Yukon Energy' } },
      { id: 'other', label: { en: 'Other Utility / Data Logger (specify)', fr: 'Autre service public / enregistreur (préciser)' } }
    ],
    preparer: GENERIC_PREPARER_BASE,
    fallbackNotice: makeGenericFallbackNotice({ en: 'Yukon Building Safety — Chief Electrical Inspector', fr: 'Sécurité des bâtiments du Yukon — Inspecteur en chef' }),
    resultsGuidance: [
      {
        en: 'Confirm Rule 8-106 8) historical demand acceptance, adjustment factor, and breaker loading with the Yukon Chief Electrical Inspector.',
        fr: 'Confirmez l’acceptation de la règle 8-106 8), le facteur d’ajustement et le chargement du disjoncteur auprès de l’Inspecteur en chef du Yukon.'
      }
    ],
    verificationChecklist: [
      {
        en: 'Confirm active Yukon code amendments and Rule 8-106 8) acceptance with Yukon Building Safety.',
        fr: 'Confirmer les modifications locales et l’acceptation de la règle 8-106 8) auprès de la Sécurité des bâtiments du Yukon.'
      },
      {
        en: 'Verify service conductor ampacity and Rule 8-104 limits on site.',
        fr: 'Vérifier sur place l’intensité des conducteurs et les limites de la règle 8-104.'
      }
    ],
    getCompatibleWordings: (ctx) =>
      standardGeneralWordings(
        { en: '2024 CEC (Yukon)', fr: 'CCÉ 2024 (Yukon)' },
        { en: 'Yukon Chief Electrical Inspector', fr: 'l’Inspecteur en chef (Yukon)' },
        ctx
      )
  },

  NT: {
    id: 'NT',
    code: 'NT',
    category: 'territory',
    name: { en: 'Northwest Territories', fr: 'Territoires du Nord-Ouest' },
    authorityName: {
      en: 'Electrical Section (Government of the Northwest Territories)',
      fr: 'Section de la sécurité en matière de systèmes électriques (GTNO)'
    },
    adoptedCode: {
      en: 'Canadian Electrical Code (confirm active edition with GNWT Electrical Section — official sources show both 2024 adoption bulletin and 23rd edition page)',
      fr: 'Code canadien de l’électricité (confirmer l’édition en vigueur auprès du GTNO — les pages officielles mentionnent le bulletin 2024 et la 23e édition)'
    },
    regulatoryStatus: 'general_cec_fallback',
    defaults: { existingAdjustmentEnabled: true, existingAdjustmentPercent: 125, breakerLoadingEnabled: false, breakerLoadingPercent: 80 },
    terminology: GENERAL_TERMINOLOGY,
    references: [
      {
        id: 'nt-gnwt-electrical',
        citation: { en: 'GNWT Electrical Section — Canadian Electrical Code adoption', fr: 'GTNO, Section de la sécurité en matière de systèmes électriques — Adoption du CCÉ' },
        detail: {
          en: 'Official GNWT sources conflict between 2024 CEC (enforced Oct. 1, 2024 bulletin) and 23rd edition (systems page). Confirm active edition and Rule 8-106 8) with the Electrical Section.',
          fr: 'Les sources officielles du GTNO divergent entre le CCÉ 2024 (bulletin du 1er oct. 2024) et la 23e édition (page systèmes électriques). Confirmez l’édition active et la règle 8-106 8) auprès de la Section.'
        },
        url: 'https://gnwt.ca/resources/adoption-canadian-electrical-code-part-one'
      }
    ],
    utilities: [
      { id: 'ntpc', label: { en: 'Northwest Territories Power Corporation (NTPC)', fr: 'Société d’énergie des Territoires du Nord-Ouest (NTPC)' } },
      { id: 'northland', label: { en: 'Northland Utilities (NWT)', fr: 'Northland Utilities (T.N.-O.)' } },
      { id: 'other', label: { en: 'Other Utility / Data Logger (specify)', fr: 'Autre service public / enregistreur (préciser)' } }
    ],
    preparer: GENERIC_PREPARER_BASE,
    fallbackNotice: makeGenericFallbackNotice(
      { en: 'the GNWT Electrical Section', fr: 'la Section de la sécurité en matière de systèmes électriques (GTNO)' },
      { en: 'confirm active CEC edition directly with GNWT due to conflicting official pages', fr: 'confirmer l’édition active du CCÉ auprès du GTNO en raison de pages officielles divergentes' }
    ),
    resultsGuidance: [
      {
        en: 'Official GNWT sources list both a 2024 CEC adoption bulletin (Oct. 1, 2024) and the 23rd edition. Confirm active code edition and Rule 8-106 8) acceptance directly with the GNWT Electrical Section.',
        fr: 'Les sources officielles du GTNO indiquent à la fois un bulletin d’adoption du CCÉ 2024 (1er oct. 2024) et la 23e édition. Confirmez l’édition active et la règle 8-106 8) auprès du GTNO.'
      }
    ],
    verificationChecklist: [
      {
        en: 'Confirm the active CEC edition and Rule 8-106 8) acceptance with the GNWT Electrical Section.',
        fr: 'Confirmer l’édition active du CCÉ et l’acceptation de la règle 8-106 8) auprès de la Section électrique du GTNO.'
      },
      {
        en: 'Verify service conductor ampacity, adjustment factor, and Rule 8-104 limits on site.',
        fr: 'Vérifier sur place l’intensité des conducteurs, le facteur d’ajustement et les limites de la règle 8-104.'
      }
    ],
    getCompatibleWordings: (ctx) =>
      standardGeneralWordings(
        { en: 'Canadian Electrical Code (NWT — confirm edition)', fr: 'Code canadien de l’électricité (T.N.-O. — confirmer l’édition)' },
        { en: 'GNWT Electrical Section', fr: 'la Section électrique du GTNO' },
        ctx
      )
  },

  NU: {
    id: 'NU',
    code: 'NU',
    category: 'territory',
    name: { en: 'Nunavut', fr: 'Nunavut' },
    authorityName: {
      en: 'Office of the Chief Electrical Inspector (Government of Nunavut)',
      fr: 'Bureau de l’inspecteur en chef en électricité (Gouvernement du Nunavut)'
    },
    adoptedCode: {
      en: 'Canadian Electrical Code (active edition not stated on official office page — confirm with authority)',
      fr: 'Code canadien de l’électricité (édition en vigueur non précisée sur la page officielle — confirmer auprès de l’autorité)'
    },
    regulatoryStatus: 'general_cec_fallback',
    defaults: { existingAdjustmentEnabled: true, existingAdjustmentPercent: 125, breakerLoadingEnabled: false, breakerLoadingPercent: 80 },
    terminology: GENERAL_TERMINOLOGY,
    references: [
      {
        id: 'nu-chief-inspector',
        citation: { en: 'Government of Nunavut — Office of the Chief Electrical Inspector', fr: 'Gouvernement du Nunavut — Bureau de l’inspecteur en chef en électricité' },
        detail: {
          en: 'Identifies the Canadian Electrical Code as applicable without specifying an edition on the office page; no dedicated residential Rule 8-106 8) bulletin was verified.',
          fr: 'Désigne le Code canadien de l’électricité sans préciser d’édition sur la page officielle; aucun bulletin résidentiel dédié à la règle 8-106 8) n’a été vérifié.'
        },
        url: 'https://www.gov.nu.ca/en/service-nunavut/about-office-chief-electrical-inspector'
      }
    ],
    utilities: [
      { id: 'qec', label: { en: 'Qulliq Energy Corporation (QEC)', fr: 'Société d’énergie Qulliq (QEC)' } },
      { id: 'other', label: { en: 'Other / Data Logger (specify)', fr: 'Autre / enregistreur de données (préciser)' } }
    ],
    preparer: GENERIC_PREPARER_BASE,
    fallbackNotice: makeGenericFallbackNotice(
      { en: 'the Office of the Chief Electrical Inspector (Nunavut)', fr: 'le Bureau de l’inspecteur en chef en électricité (Nunavut)' },
      { en: 'active CEC edition not stated on official office page', fr: 'édition active du CCÉ non précisée sur la page officielle' }
    ),
    resultsGuidance: [
      {
        en: 'Confirm the active CEC edition, Rule 8-106 8) historical demand acceptance, adjustment factor, and breaker loading with the Nunavut Chief Electrical Inspector.',
        fr: 'Confirmez l’édition active du CCÉ, l’acceptation de la règle 8-106 8), le facteur d’ajustement et le chargement du disjoncteur auprès de l’Inspecteur en chef du Nunavut.'
      }
    ],
    verificationChecklist: [
      {
        en: 'Confirm active CEC edition and Rule 8-106 8) acceptance with the Office of the Chief Electrical Inspector (Nunavut).',
        fr: 'Confirmer l’édition active du CCÉ et l’acceptation de la règle 8-106 8) auprès du Bureau de l’inspecteur en chef en électricité (Nunavut).'
      },
      {
        en: 'Verify service conductor ampacity and Rule 8-104 limits on site.',
        fr: 'Vérifier sur place l’intensité des conducteurs et les limites de la règle 8-104.'
      }
    ],
    getCompatibleWordings: (ctx) =>
      standardGeneralWordings(
        { en: 'Canadian Electrical Code (Nunavut — confirm edition)', fr: 'Code canadien de l’électricité (Nunavut — confirmer l’édition)' },
        { en: 'Nunavut Chief Electrical Inspector', fr: 'l’Inspecteur en chef (Nunavut)' },
        ctx
      )
  }
};

export const JURISDICTION_ORDER: JurisdictionId[] = [
  'CEC',
  'AB',
  'BC',
  'MB',
  'NB',
  'NL',
  'NS',
  'ON',
  'PE',
  'QC',
  'SK',
  'NT',
  'NU',
  'YT'
];

export const ALL_PROVINCE_AND_TERRITORY_IDS: JurisdictionId[] = JURISDICTION_ORDER.filter((id) => id !== 'CEC');

export function getJurisdiction(id?: JurisdictionId | null): JurisdictionConfig {
  if (id && id in JURISDICTIONS) {
    return JURISDICTIONS[id];
  }
  return JURISDICTIONS[DEFAULT_JURISDICTION_ID];
}

export function isJurisdictionId(value: string | null | undefined): value is JurisdictionId {
  return Boolean(value && value in JURISDICTIONS);
}

/**
 * Resolves recommended calculation defaults for a jurisdiction and upload mode.
 * Preserves existing SPARK behavior: NS (or NS Power SMOC in General CEC mode) defaults to 80% breaker loading;
 * all other jurisdictions default to 100% breaker loading (unchecked) and 125% existing adjustment.
 */
export function resolveJurisdictionDefaults(
  jurisdictionId: JurisdictionId,
  uploadMode: UploadMode = 'flexible'
): JurisdictionCalculationDefaults {
  const config = getJurisdiction(jurisdictionId);
  if (jurisdictionId === 'CEC' && uploadMode === 'ns-power-smoc') {
    return {
      ...config.defaults,
      breakerLoadingEnabled: true,
      breakerLoadingPercent: 80
    };
  }
  return { ...config.defaults };
}

export function isUsingDefaultAssumptions(
  jurisdictionId: JurisdictionId,
  uploadMode: UploadMode,
  actual: JurisdictionCalculationDefaults
): boolean {
  const expected = resolveJurisdictionDefaults(jurisdictionId, uploadMode);
  const actualBreakerEffective = actual.breakerLoadingEnabled ? actual.breakerLoadingPercent : 100;
  const expectedBreakerEffective = expected.breakerLoadingEnabled ? expected.breakerLoadingPercent : 100;
  const actualAdjEffective = actual.existingAdjustmentEnabled ? actual.existingAdjustmentPercent : 100;
  const expectedAdjEffective = expected.existingAdjustmentEnabled ? expected.existingAdjustmentPercent : 100;
  return (
    Math.abs(actualBreakerEffective - expectedBreakerEffective) < 1e-6 &&
    Math.abs(actualAdjEffective - expectedAdjEffective) < 1e-6
  );
}
