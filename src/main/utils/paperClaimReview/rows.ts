import { answerPathForName, pathsRelated } from './linking';

/** A part of the form that takes one or more related answers, and the answer paths it takes. */
export interface FormRow {
  id: string;
  paths: readonly string[];
  /** The rows whose page to share, nearest first, when the scan has nothing located for this one. */
  nearest: readonly string[];
}

export const OTHER_ROW = 'other';

export const ROWS: readonly FormRow[] = [
  { id: 'propertyAddress', paths: ['propertyAddress'], nearest: ['legislativeCountry', 'defendants', 'claimant'] },
  { id: 'legislativeCountry', paths: ['legislativeCountry'], nearest: ['propertyAddress', 'claimant', 'defendants'] },
  {
    id: 'claimant',
    paths: ['claimant', 'additionalClaimants'],
    nearest: ['claimantType', 'defendants', 'propertyAddress'],
  },
  { id: 'claimantType', paths: ['claimantType'], nearest: ['claimant', 'defendants', 'propertyAddress'] },
  { id: 'defendants', paths: ['defendants'], nearest: ['claimant', 'propertyAddress'] },
  {
    id: 'tenancyType',
    paths: ['tenancy.type', 'tenancy.otherTypeDetails', 'tenancy.walesType', 'tenancy.walesOtherTypeDetails'],
    nearest: ['tenancyStartDate', 'rentFrequency', 'rentAmount', 'dailyRate', 'grounds'],
  },
  {
    id: 'tenancyStartDate',
    paths: ['tenancy.startDate'],
    nearest: ['tenancyType', 'rentFrequency', 'rentAmount', 'dailyRate'],
  },
  { id: 'grounds', paths: ['grounds'], nearest: ['tenancyType', 'tenancyStartDate', 'rentFrequency', 'claimant'] },
  {
    id: 'rentFrequency',
    paths: ['rent.frequency', 'rent.otherFrequency'],
    nearest: ['rentAmount', 'dailyRate', 'tenancyStartDate', 'tenancyType'],
  },
  {
    id: 'rentAmount',
    paths: ['rent.amount', 'rent.dailyCharge'],
    nearest: ['rentFrequency', 'dailyRate', 'tenancyStartDate', 'tenancyType'],
  },
  { id: 'dailyRate', paths: ['dailyRate'], nearest: ['rentAmount', 'rentFrequency', 'tenancyStartDate'] },
  {
    id: 'arrearsTotal',
    paths: ['arrearsTotal'],
    nearest: ['rentAmount', 'dailyRate', 'rentFrequency', 'tenancyStartDate'],
  },
  { id: 'fees', paths: ['fees'], nearest: ['statementOfTruth', 'arrearsTotal', 'grounds', 'rentAmount'] },
  {
    id: 'statementOfTruth',
    paths: ['statementOfTruth'],
    nearest: ['fees', 'arrearsTotal', 'grounds', 'rentAmount'],
  },
  {
    id: 'contact',
    paths: ['contact', 'paperOnly.reference', 'paperOnly.dxNumber'],
    nearest: ['statementOfTruth', 'fees', 'claimant'],
  },
  {
    id: 'residentialProperty',
    paths: ['paperOnly.includesResidentialProperty'],
    nearest: ['legalCosts', 'totalAmount', 'claimant'],
  },
  {
    id: 'legalCosts',
    paths: ['paperOnly.legalRepresentativeCosts'],
    nearest: ['totalAmount', 'residentialProperty', 'claimant'],
  },
  { id: 'totalAmount', paths: ['paperOnly.totalAmount'], nearest: ['legalCosts', 'residentialProperty', 'claimant'] },
  { id: 'humanRightsAct', paths: ['paperOnly.humanRightsAct'], nearest: ['grounds', 'fees', 'tenancyType'] },
  { id: 'personsInPossession', paths: ['paperOnly.personsInPossession'], nearest: ['defendants', 'propertyAddress'] },
  { id: 'groundReasons', paths: ['particulars.groundReasons'], nearest: ['grounds', 'tenancyType'] },
  {
    id: 'arrearsRecovery',
    paths: ['particulars.arrearsRecovery'],
    nearest: ['arrearsSchedule', 'arrearsTotal', 'rentAmount'],
  },
  { id: 'notice', paths: ['particulars.notice'], nearest: ['arrearsRecovery', 'groundReasons', 'grounds'] },
  {
    id: 'defendantCircumstances',
    paths: ['particulars.defendantCircumstances'],
    nearest: ['claimantCircumstances', 'notice', 'defendants'],
  },
  {
    id: 'claimantCircumstances',
    paths: ['particulars.claimantCircumstances'],
    nearest: ['defendantCircumstances', 'notice', 'claimant'],
  },
  {
    id: 'underlessee',
    paths: ['particulars.underlesseeOrMortgagee'],
    nearest: ['claimantCircumstances', 'defendantCircumstances', 'notice'],
  },
  {
    id: 'alternativesChoice',
    paths: [
      'particulars.alternatives.demotion',
      'particulars.alternatives.suspension',
      'particulars.alternatives.demotionHousingAct',
      'particulars.alternatives.suspensionHousingAct',
    ],
    nearest: ['underlessee', 'grounds', 'claimantType'],
  },
  {
    id: 'expressTerms',
    paths: ['particulars.alternatives.expressTermsServed', 'particulars.alternatives.expressTermsDetails'],
    nearest: ['alternativesChoice', 'alternativesReason'],
  },
  {
    id: 'alternativesReason',
    paths: ['particulars.alternatives.demotionReason', 'particulars.alternatives.suspensionReason'],
    nearest: ['expressTerms', 'alternativesChoice'],
  },
  { id: 'arrearsSchedule', paths: ['particulars.arrears'], nearest: ['arrearsTotal', 'rentAmount', 'dailyRate'] },
];

/** The row an answer path belongs to. */
export function rowForPath(path: string): string | undefined {
  return ROWS.find(row => row.paths.some(candidate => pathsRelated(candidate, path)))?.id;
}

/** The row a form control's id belongs to, such as `propertyAddress-postCode` or the add defendant button. */
export function rowForControlId(id: string): string | undefined {
  if (id === 'add-defendant') {
    return 'defendants';
  }
  if (id === 'add-claimant') {
    return 'claimant';
  }
  const path = answerPathForName(id);
  return path ? rowForPath(path) : undefined;
}
