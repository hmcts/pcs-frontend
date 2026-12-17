import escapeHtml from 'escape-html';
import type { Request } from 'express';
import type { TFunction } from 'i18next';

import { formatCcdAddress, formatCcdAddressLines } from '../utils/ccdAddress';

import { readClaim } from './claimDraft';
import {
  accountEmailOf,
  propertyAddressOf,
  reasonGroundLabelKey,
  rentStatementRange,
  usableAccountEmailOf,
} from './claimMapping';
import { usesTable } from './conditions';
import { formatClaimDate } from './dates';
import { flowConfig } from './flow.config';
import { equalityQuestionsOpen } from './handOffs';
import { formatPence } from './rentHistory';
import { rentStatementRows } from './rentTables';
import { makeAClaimSections } from './sections.config';

import { getRequestLanguage } from '@modules/i18n';
import { getTranslationFunction } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import {
  type AdditionalClaimantDetails,
  type CitizenPossessionClaim,
  type ClaimDocuments,
  DISCRETIONARY_GROUNDS_LISTED,
  type DefendantDetails,
  ESTATE_MANAGEMENT_GROUND,
  EXCLUDED_GROUNDS,
  MANDATORY_GROUNDS_LISTED,
  NOTICE_METHODS,
  NOTICE_METHOD_DETAILS,
  OTHER_GROUND,
  RENT_ARREARS_GROUNDS,
  type RentStatementDetails,
  type ServiceDetails,
  WALES_DISCRETIONARY_GROUNDS,
  WALES_ESTATE_MANAGEMENT_GROUNDS,
  WALES_MANDATORY_GROUNDS,
  type WalesDocumentsFields,
  type WelshCompliance,
  type YesNo,
  fromNoticeServiceMethod,
  groundReasonsOf,
  groundsNeedingReasons,
  groundsOf,
  noNoticeReasonOf,
  noticeMethodsOf,
  noticeServedOf,
  noticeServiceDetailsOf,
  regulatedGroundsOf,
  tenancyTypeOf,
} from '@services/citizenPossessionClaim.interface';

type CitizenClaimant = NonNullable<CitizenPossessionClaim['claimant']>;

export interface SummaryRow {
  key: { text: string };
  value: { text?: string; html?: string };
  actions?: { items: { href: string; text: string; visuallyHiddenText: string }[] };
}

export interface SummaryCard {
  id: string;
  title: string;
  rows: SummaryRow[];
}

export function defendantDisplayName(defendant: DefendantDetails | undefined, req: Request): string {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  if (defendant?.nameKnown === 'YES' && (defendant.firstName || defendant.lastName)) {
    return [defendant.firstName, defendant.lastName].filter(Boolean).join(' ');
  }
  return t('makeAClaim:summary.personsUnknown');
}

function isStepShown(req: Request, stepName: string): boolean {
  const showCondition = flowConfig.steps[stepName]?.showCondition;
  return !showCondition || showCondition(req);
}

function linesHtml(lines: string[]): string {
  return lines.map(line => escapeHtml(line)).join('<br>');
}

class CardBuilder {
  private readonly rows: SummaryRow[] = [];

  constructor(
    private readonly req: Request,
    private readonly t: TFunction
  ) {}

  /** Adds a row for an answer given on `stepName`, unless the claimant was not asked that question. */
  add(stepName: string, labelKey: string, value: string | string[] | undefined, query = '', label?: string): this {
    if (!isStepShown(this.req, stepName) && !query) {
      return this;
    }
    const text = label ?? this.t(`makeAClaim:summary.labels.${labelKey}`);
    const empty = this.t('makeAClaim:summary.notAnswered');
    const href = `${getStepUrl(stepName, flowConfig, this.req.res?.locals.validatedCase?.id)}${query}`;
    this.rows.push({
      key: { text },
      value: Array.isArray(value) ? { html: value.length ? linesHtml(value) : empty } : { text: value || empty },
      actions: { items: [{ href, text: this.t('makeAClaim:summary.change'), visuallyHiddenText: text }] },
    });
    return this;
  }

  /** Adds rows already built, such as the rent statement's, which carry their own actions. */
  addRows(rows: SummaryRow[]): this {
    this.rows.push(...rows);
    return this;
  }

  /** Adds another action, such as Remove, to the row added last. */
  withAction(href: string, text: string, visuallyHiddenText: string): this {
    this.rows[this.rows.length - 1]?.actions?.items.push({ href, text, visuallyHiddenText });
    return this;
  }

  build(): SummaryRow[] {
    return this.rows;
  }
}

function yesNo(t: TFunction, value: YesNo | undefined): string | undefined {
  return value ? t(`makeAClaim:options.${value === 'YES' ? 'yes' : 'no'}`) : undefined;
}

function withDetail(answer: string | undefined, detail: string | undefined): string | string[] | undefined {
  return answer && detail ? [answer, detail] : answer;
}

function valueOf(t: TFunction, group: string, value: string | undefined): string | undefined {
  return value ? t(`makeAClaim:values.${group}.${value}`) : undefined;
}

function documents(value: ClaimDocuments | undefined): string[] {
  return (value ?? []).map(item => item.value.document_filename);
}

interface AgreementAnswers {
  available?: YesNo;
  reason?: string;
  files?: ClaimDocuments;
}

/** "Yes" with the names of the uploaded files, or "No" with the reason. */
function agreementValue(t: TFunction, agreement: AgreementAnswers, withFiles: boolean): string | string[] | undefined {
  if (withFiles && agreement.available === 'YES') {
    return [yesNo(t, 'YES') ?? '', ...documents(agreement.files)];
  }
  return withDetail(yesNo(t, agreement.available), agreement.reason);
}

function money(value: string | undefined): string | undefined {
  return value ? formatPence(value) : undefined;
}

/** The email question as the claimant saw it: the account email, or the plain question when it was too long to use. */
function emailLabel(t: TFunction, req: Request): string {
  const email = usableAccountEmailOf(req);
  return email
    ? t('makeAClaim:summary.labels.emailAddress', { accountEmail: email })
    : t('makeAClaim:summary.labels.emailAddressOther');
}

function emailValue(t: TFunction, claimant: CitizenClaimant, req: Request): string | string[] | undefined {
  if (claimant.contactByEmail === 'NO') {
    return accountEmailOf(req) && !usableAccountEmailOf(req)
      ? claimant.emailAddress
      : [yesNo(t, 'NO') ?? '', claimant.emailAddress ?? ''];
  }
  return yesNo(t, claimant.contactByEmail);
}

export function aboutYouCard(req: Request): SummaryCard {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const claimant = readClaim(req).claimant ?? {};
  const rows = new CardBuilder(req, t)
    .add(
      'individual-or-organisation',
      'individualOrOrganisation',
      valueOf(t, 'individualOrOrganisation', claimant.clientClaimantType)
    )
    .add('claimant-name', 'claimantName', [claimant.firstName, claimant.lastName].filter(Boolean).join(' '))
    .add('organisation-name', 'organisationName', claimant.organisationName)
    .add('claimant-address', 'claimantAddress', formatCcdAddressLines(claimant.address))
    .add('claimant-email', 'emailAddress', emailValue(t, claimant, req), '', emailLabel(t, req))
    .add(
      'claimant-phone',
      'contactByPhone',
      claimant.contactByPhone === 'YES'
        ? [yesNo(t, 'YES') ?? '', claimant.phoneNumber ?? '']
        : yesNo(t, claimant.contactByPhone)
    )
    .add(
      'claimant-text-message',
      'contactByText',
      claimant.textMessageNumber
        ? [yesNo(t, claimant.contactByText) ?? '', claimant.textMessageNumber]
        : yesNo(t, claimant.contactByText)
    )
    .build();
  return { id: 'aboutYou', title: t('makeAClaim:summary.cards.aboutYou'), rows };
}

/** The name of an additional claimant, or their place in the list when they have none yet. */
export function additionalClaimantDisplayName(
  claimant: AdditionalClaimantDetails | undefined,
  index: number,
  req: Request
): string {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const name =
    claimant?.claimantType === 'ORGANISATION'
      ? claimant.organisationName
      : [claimant?.firstName, claimant?.lastName].filter(Boolean).join(' ');
  return name || t('makeAClaim:summary.cards.additionalClaimant', { number: index + 1 });
}

/** One card for each claimant added after the first, with the answers asked for them. */
export function additionalClaimantCards(req: Request): SummaryCard[] {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  return (readClaim(req).additionalClaimants ?? []).map((item, index) => {
    const claimant = item.value;
    const query = `?index=${index}`;
    const builder = new CardBuilder(req, t).add(
      'additional-claimant-type',
      'additionalClaimantType',
      valueOf(t, 'individualOrOrganisation', claimant.claimantType),
      query
    );
    builder.withAction(
      `${getStepUrl('remove-claimant', flowConfig, req.res?.locals.validatedCase?.id)}?${item.id ? `id=${item.id}` : `index=${index}`}`,
      t('makeAClaim:summary.remove'),
      additionalClaimantDisplayName(claimant, index, req)
    );
    if (claimant.claimantType === 'INDIVIDUAL') {
      builder.add(
        'additional-claimant-name',
        'additionalClaimantName',
        [claimant.firstName, claimant.lastName].filter(Boolean).join(' '),
        query
      );
    } else if (claimant.claimantType === 'ORGANISATION') {
      builder.add(
        'additional-claimant-organisation-name',
        'additionalClaimantOrganisationName',
        claimant.organisationName,
        query
      );
    }
    const rows = builder
      .add('additional-claimant-address', 'additionalClaimantAddress', formatCcdAddressLines(claimant.address), query)
      .add(
        'additional-claimant-email',
        'additionalClaimantEmail',
        claimant.emailAddress === '' ? t('makeAClaim:summary.notProvided') : claimant.emailAddress,
        query
      )
      .add(
        'additional-claimant-phone',
        'additionalClaimantPhone',
        claimant.contactByPhone === 'YES'
          ? [yesNo(t, 'YES') ?? '', claimant.phoneNumber ?? '']
          : yesNo(t, claimant.contactByPhone),
        query
      )
      .add(
        'additional-claimant-text-message',
        'additionalClaimantTextMessage',
        claimant.contactByText === 'YES'
          ? [yesNo(t, 'YES') ?? '', claimant.textMessageNumber ?? '']
          : yesNo(t, claimant.contactByText),
        query
      )
      .build();
    return {
      id: `additionalClaimant${index + 1}`,
      title: t('makeAClaim:summary.cards.additionalClaimant', { number: index + 1 }),
      rows,
    };
  });
}

/** The defendants' card; the final check your answers page opens it with the statement about adults in possession. */
export function defendantsCard(req: Request, opensWithAdultsStatement = false): SummaryCard {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const claim = readClaim(req);
  const defendants = claim.defendants ?? [];
  const builder = new CardBuilder(req, t);
  if (opensWithAdultsStatement && defendants.length > 0) {
    builder.add('additional-defendants', 'moreThanOneAdult', yesNo(t, defendants.length > 1 ? 'YES' : 'NO'));
  }
  defendants.forEach((defendant, index) => {
    const query = index > 0 ? `?index=${index}` : '';
    const nameKnown = defendant.value.nameKnown === 'YES' && defendantDisplayName(defendant.value, req);
    const nameLabel = t(`makeAClaim:summary.labels.${index > 0 ? 'nextDefendantName' : 'defendantName'}`);
    const addressLabel = t('makeAClaim:summary.labels.defendantAddress', {
      name: nameKnown || t('makeAClaim:summary.theDefendant'),
      address: formatCcdAddress(propertyAddressOf(req)),
    });
    const { addressSameAsPossession, correspondenceAddress } = defendant.value;
    builder.add(
      'defendant-name',
      'defendantName',
      defendant.value.nameKnown === 'YES' && nameKnown
        ? `${yesNo(t, 'YES')}, ${nameKnown}`
        : yesNo(t, defendant.value.nameKnown),
      query,
      nameLabel
    );
    if (index > 0) {
      builder.withAction(
        `${getStepUrl('remove-defendant', flowConfig, req.res?.locals.validatedCase?.id)}?${defendant.id ? `id=${defendant.id}` : `index=${index}`}`,
        t('makeAClaim:summary.remove'),
        t('makeAClaim:summary.removeDefendantHidden', {
          number: index + 1,
          name: defendantDisplayName(defendant.value, req),
        })
      );
    }
    builder.add(
      'defendant-address',
      'defendantAddress',
      addressSameAsPossession === 'NO' && correspondenceAddress
        ? [yesNo(t, 'NO') ?? '', ...formatCcdAddressLines(correspondenceAddress)]
        : (yesNo(t, addressSameAsPossession) ?? t('makeAClaim:summary.addressNotAnswered')),
      query,
      addressLabel
    );
  });
  if (defendants.length > 0) {
    builder.add(
      'additional-defendants',
      'additionalDefendants',
      yesNo(t, claim.defendantsConfirmed === 'YES' ? 'NO' : undefined)
    );
  }
  return { id: 'defendants', title: t('makeAClaim:summary.cards.defendants'), rows: builder.build() };
}

/** The chosen values in the order their page lists them, whatever order pcs-api returned them in. */
function inListOrder<T extends string>(listed: readonly string[], chosen: readonly T[] | undefined): T[] {
  return [...(chosen ?? [])].sort((a, b) => listed.indexOf(a) - listed.indexOf(b));
}

/** The grounds the grounds page words on its own. */
const GROUNDS_ON_LIST: Record<string, true> = { GROUND_8: true, GROUND_10: true, GROUND_11: true, OTHER: true };

const LISTED_OTHER_GROUNDS: readonly string[] = [
  ...MANDATORY_GROUNDS_LISTED,
  ...DISCRETIONARY_GROUNDS_LISTED,
  OTHER_GROUND,
];

/**
 * The tenancy card. On the tenancy summary the uploaded agreement is listed under the question about it;
 * on the final check your answers page it has a row of its own.
 */
export function tenancyCard(req: Request, agreementFilesOnQuestion = false): SummaryCard {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const claim = readClaim(req);
  const { welshCompliance = {} } = claim;
  const grounds = groundsOf(claim);
  const occupation = claim.occupationLicenceDetailsWales ?? {};
  const tenancyType = tenancyTypeOf(claim);
  const builder = new CardBuilder(req, t)
    .add(
      'tenancy-type',
      'tenancyType',
      tenancyType === 'OTHER'
        ? [valueOf(t, 'tenancyType', 'OTHER') ?? '', claim.tenancy_DetailsOfOtherTypeOfTenancyLicence ?? '']
        : valueOf(t, 'tenancyType', tenancyType)
    )
    .add('tenancy-start-date', 'tenancyStartDate', formatClaimDate(claim.tenancy_TenancyLicenceDate, req))
    .add(
      'tenancy-agreement',
      'tenancyAgreementAvailable',
      agreementValue(
        t,
        {
          available: claim.tenancy_HasCopyOfTenancyLicence,
          reason: claim.tenancy_ReasonsForNoTenancyLicenceDocuments,
          files: claim.tenancy_TenancyLicenceDocuments,
        },
        agreementFilesOnQuestion
      )
    );
  if (!agreementFilesOnQuestion) {
    builder.add(
      'upload-tenancy-agreement',
      'tenancyAgreementDocuments',
      documents(claim.tenancy_TenancyLicenceDocuments)
    );
  }
  builder
    .add(
      'occupation-contract-type',
      'occupationContractType',
      occupation.occupationLicenceTypeWales === 'OTHER'
        ? [valueOf(t, 'occupationContractType', 'OTHER') ?? '', occupation.otherLicenceTypeDetails ?? '']
        : valueOf(t, 'occupationContractType', occupation.occupationLicenceTypeWales)
    )
    .add(
      'occupation-contract-start-date',
      'occupationContractStartDate',
      formatClaimDate(occupation.licenceStartDate, req)
    )
    .add(
      'occupation-contract-agreement',
      'occupationContractAgreementAvailable',
      agreementValue(
        t,
        {
          available: occupation.hasCopyOfLicence,
          reason: occupation.reasonsForNoLicenceDocuments,
          files: occupation.licenceDocuments,
        },
        agreementFilesOnQuestion
      )
    );
  if (!agreementFilesOnQuestion) {
    builder.add('upload-occupation-contract', 'occupationContractDocuments', documents(occupation.licenceDocuments));
  }
  addWrittenTermsAndLicence(builder, t, welshCompliance, req);
  builder
    .add('excluded-grounds-claim', 'hasExcludedGrounds', yesNo(t, grounds.hasExcludedGrounds))
    .add('excluded-grounds', 'excludedGrounds', [
      ...inListOrder(EXCLUDED_GROUNDS, grounds.excludedGrounds).map(g =>
        t(`makeAClaim:summary.values.excludedGround.${g}`)
      ),
      ...(grounds.excludedOtherGroundDetails ? [grounds.excludedOtherGroundDetails] : []),
    ])
    .add('excluded-reason', 'excludedReason', grounds.excludedReason)
    .add(
      'other-tenancy-grounds',
      'otherTenancyGrounds',
      EXCLUDED_GROUNDS.filter(g => grounds.otherTenancyGrounds?.includes(g)).map(g =>
        t(`makeAClaim:summary.values.excludedGround.${g}`)
      )
    )
    .add('regulated-grounds', 'regulatedGrounds', [
      ...regulatedGroundsOf(claim).map(g => t(`makeAClaim:grounds.${g}`)),
      ...(grounds.otherGrounds?.includes(OTHER_GROUND) ? [t('makeAClaim:groundsOnList.OTHER')] : []),
      ...(grounds.otherGroundsDetails ? [grounds.otherGroundsDetails] : []),
    ])
    .add('rent-arrears-claim', 'hasRentArrearsGrounds', yesNo(t, grounds.hasRentArrearsGrounds))
    .add(
      'rent-arrears-grounds',
      'rentArrearsGrounds',
      inListOrder(RENT_ARREARS_GROUNDS, grounds.rentArrearsGrounds).map(g => t(`makeAClaim:grounds.${g}`))
    )
    .add('other-grounds-claim', 'hasOtherGrounds', yesNo(t, grounds.hasOtherGrounds))
    // In the grounds page's order (discretionary, Others, mandatory): pcs-api keeps the chosen grounds as sets and
    // returns them in any order.
    .add('wales-grounds', 'walesGrounds', [
      ...WALES_DISCRETIONARY_GROUNDS.filter(g => grounds.walesDiscretionaryGrounds?.includes(g)).flatMap(g => [
        t(`makeAClaim:grounds.${g}`),
        ...(g === ESTATE_MANAGEMENT_GROUND
          ? WALES_ESTATE_MANAGEMENT_GROUNDS.filter(estate =>
              grounds.walesEstateManagementGrounds?.includes(estate)
            ).map(estate => t(`makeAClaim:grounds.${estate}`))
          : []),
      ]),
      ...(grounds.otherGrounds?.includes(OTHER_GROUND)
        ? [t('makeAClaim:grounds.WALES_OTHER'), grounds.otherGroundsDetails ?? '']
        : []),
      ...WALES_MANDATORY_GROUNDS.filter(g => grounds.walesMandatoryGrounds?.includes(g)).map(g =>
        t(`makeAClaim:grounds.${g}`)
      ),
    ])
    .add('other-grounds', 'otherGrounds', [
      ...inListOrder(LISTED_OTHER_GROUNDS, grounds.otherGrounds).map(g =>
        t(`makeAClaim:${g in GROUNDS_ON_LIST ? 'groundsOnList' : 'grounds'}.${g}`)
      ),
      ...(grounds.otherGroundsDetails ? [grounds.otherGroundsDetails] : []),
    ]);
  if (isStepShown(req, 'ground-reason')) {
    for (const ground of groundsNeedingReasons(claim)) {
      const label = t('makeAClaim:summary.labels.groundReason', { ground: t(reasonGroundLabelKey(claim, ground)) });
      const reason = groundReasonsOf(claim).find(item => item.value.ground === ground)?.value.reason;
      builder.add('ground-reason', 'groundReason', reason, `?ground=${ground}`, label);
    }
  }
  return { id: 'tenancy', title: t('makeAClaim:summary.cards.tenancy'), rows: builder.build() };
}

/**
 * The ways a document or notice was served, with the date and details of each. A Wales document's rows use
 * `labelPrefix` 'documentService.', so they say "the document" rather than read as questions about the notice.
 */
function addServiceRows(
  builder: CardBuilder,
  t: TFunction,
  req: Request,
  stepName: string,
  labelKey: string,
  methods: readonly string[] | undefined,
  details: Record<string, unknown>,
  labelPrefix = ''
): void {
  builder.add(
    stepName,
    labelKey,
    (methods ?? []).map(method => valueOf(t, 'noticeMethod', method) ?? '')
  );
  for (const method of NOTICE_METHODS) {
    if (!methods?.includes(method)) {
      continue;
    }
    const { date, details: detail } = NOTICE_METHOD_DETAILS[method];
    if (detail) {
      builder.add(stepName, `${labelPrefix}${detail}`, details[detail] as string | undefined);
    }
    builder.add(stepName, `${labelPrefix}${date}`, formatClaimDate(details[date] as string | undefined, req));
  }
}

/** Wales: the written terms of the occupation contract and the Rent Smart Wales licence. */
function addWrittenTermsAndLicence(
  builder: CardBuilder,
  t: TFunction,
  compliance: WelshCompliance,
  req: Request
): void {
  builder.add('written-terms-served', 'writtenTermsServed', yesNo(t, compliance.writtenTermsServed));
  addServiceRows(
    builder,
    t,
    req,
    'written-terms-method',
    'writtenTermsMethods',
    compliance.writtenTermsService?.methods?.map(fromNoticeServiceMethod),
    { ...compliance.writtenTermsService },
    'documentService.'
  );
  builder
    .add(
      'written-terms-available',
      'writtenTermsAvailable',
      withDetail(yesNo(t, compliance.writtenTermsAvailable), compliance.noWrittenTermsReason)
    )
    .add('upload-written-terms', 'writtenTermsDocuments', documents(compliance.writtenTermsDocuments))
    .add(
      'rent-smart-wales',
      'rentSmartWalesLicensed',
      withDetail(yesNo(t, compliance.rentSmartWalesLicensed), compliance.landlordRegistrationNumber)
    )
    .add(
      'licensed-agent',
      'licensedAgentAppointed',
      compliance.licensedAgentAppointed === 'YES'
        ? [yesNo(t, 'YES') ?? '', compliance.licensedAgentName ?? '', compliance.licensedAgentRegistrationNumber ?? '']
        : yesNo(t, compliance.licensedAgentAppointed)
    );
}

type WalesDocument = {
  available: string;
  upload: string;
  served: string;
  method: string;
  key: 'energyPerformance' | 'gasSafetyReport' | 'electricalInstallation';
  has: string;
  noReason: string;
  files: string;
  stored: {
    has: keyof WalesDocumentsFields;
    noReason: keyof WalesDocumentsFields;
    files: keyof WalesDocumentsFields;
  };
};

const WALES_DOCUMENTS: WalesDocument[] = [
  {
    available: 'epc-available',
    upload: 'upload-epc',
    served: 'epc-served',
    method: 'epc-method',
    key: 'energyPerformance',
    has: 'hasEnergyPerformanceCertificate',
    noReason: 'noEnergyPerformanceCertificateReason',
    files: 'energyPerformanceDocuments',
    stored: {
      has: 'walesDocs_HasEnergyPerformanceCertificate',
      noReason: 'walesDocs_NoEpcReason',
      files: 'walesDocs_EnergyPerformance',
    },
  },
  {
    available: 'gas-safety-available',
    upload: 'upload-gas-safety',
    served: 'gas-safety-served',
    method: 'gas-safety-method',
    key: 'gasSafetyReport',
    has: 'hasGasSafetyReport',
    noReason: 'noGasSafetyReportReason',
    files: 'gasSafetyReportDocuments',
    stored: {
      has: 'walesDocs_HasGasSafetyReport',
      noReason: 'walesDocs_NoGasReportReason',
      files: 'walesDocs_GasSafetyReport',
    },
  },
  {
    available: 'eicr-available',
    upload: 'upload-eicr',
    served: 'eicr-served',
    method: 'eicr-method',
    key: 'electricalInstallation',
    has: 'hasElectricalInstallationConditionReport',
    noReason: 'noElectricalInstallationConditionReason',
    files: 'electricalInstallationDocuments',
    stored: {
      has: 'walesDocs_HasElectricalInstallationConditionReport',
      noReason: 'walesDocs_NoEicrReason',
      files: 'walesDocs_ElectricalInstallation',
    },
  },
];

/** Wales: the deposit, a House in Multiple Occupation and the three documents a landlord must provide and serve. */
export function walesDocumentsCard(req: Request): SummaryCard {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const claim = readClaim(req);
  const compliance: WelshCompliance = claim.welshCompliance ?? {};
  const builder = new CardBuilder(req, t)
    .add('deposit-received', 'depositReceived', yesNo(t, compliance.depositReceived))
    .add(
      'deposit-protected',
      'depositProtected',
      withDetail(
        yesNo(t, compliance.depositProtected),
        compliance.depositSchemeNumber ?? compliance.depositNotProtectedReason
      )
    )
    .add('hmo', 'houseInMultipleOccupation', yesNo(t, compliance.houseInMultipleOccupation))
    .add(
      'hmo-licence-available',
      'hmoLicenceAvailable',
      withDetail(yesNo(t, compliance.hmoLicenceAvailable), compliance.noHmoLicenceReason)
    )
    .add('upload-hmo-licence', 'hmoLicenceDocuments', documents(compliance.hmoLicenceDocuments));
  for (const document of WALES_DOCUMENTS) {
    const record = compliance as Record<string, unknown>;
    const service = record[`${document.key}Service`] as ServiceDetails | undefined;
    builder
      .add(
        document.available,
        document.has,
        withDetail(
          yesNo(t, claim[document.stored.has] as YesNo | undefined),
          claim[document.stored.noReason] as string | undefined
        )
      )
      .add(document.upload, document.files, documents(claim[document.stored.files] as ClaimDocuments | undefined));
    const servedField = `${document.key}Served`;
    const notServedReason = {
      energyPerformance: 'noEnergyPerformanceServedReason',
      gasSafetyReport: 'noGasSafetyReportServedReason',
      electricalInstallation: 'noElectricalInstallationServedReason',
    }[document.key];
    builder.add(
      document.served,
      servedField,
      withDetail(yesNo(t, record[servedField] as YesNo | undefined), record[notServedReason] as string | undefined)
    );
    addServiceRows(
      builder,
      t,
      req,
      document.method,
      `${document.key}Methods`,
      service?.methods?.map(fromNoticeServiceMethod),
      { ...service },
      'documentService.'
    );
  }
  return { id: 'walesDocuments', title: t('makeAClaim:summary.cards.walesDocuments'), rows: builder.build() };
}

export function noticeCard(req: Request): SummaryCard {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const claim = readClaim(req);
  const builder = new CardBuilder(req, t)
    .add('notice-served', 'noticeServed', withDetail(yesNo(t, noticeServedOf(claim)), noNoticeReasonOf(claim)))
    .add(
      'notice-type',
      'noticeType',
      claim.notice_NoticeType === 'OTHER'
        ? [valueOf(t, 'noticeType', 'OTHER') ?? '', claim.notice_OtherNoticeTypeDetails ?? '']
        : valueOf(t, 'noticeType', claim.notice_NoticeType)
    )
    .add('wales-notice-type', 'walesNoticeType', claim.walesTypeOfNoticeServed);
  addServiceRows(
    builder,
    t,
    req,
    'notice-method',
    'noticeMethods',
    noticeMethodsOf(claim),
    noticeServiceDetailsOf(claim)
  );
  const rows = builder
    .add('arrears-at-notice', 'arrearsAtNoticeDate', money(claim.rentArrears_ArrearsAtNoticeDate))
    .add(
      'notice-available',
      'noticeAvailable',
      withDetail(yesNo(t, claim.notice_PrivateLandlordAbleToUploadDocument), claim.notice_UnableToUploadReason)
    )
    .add('upload-notice', 'noticeDocuments', documents(claim.notice_Documents))
    .build();
  return { id: 'notice', title: t('makeAClaim:summary.cards.notice'), rows };
}

/** The day of the month in words, as in 1st, for English; the number alone otherwise. */
function dayOfMonth(day: number | undefined, req: Request): string | undefined {
  if (day === undefined) {
    return undefined;
  }
  if (getRequestLanguage(req) === 'cy') {
    return String(day);
  }
  const suffix =
    day % 100 >= 11 && day % 100 <= 13
      ? 'th'
      : (({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[day % 10] ?? 'th');
  return `${day}${suffix}`;
}

/** "Rent is due every 3 months", or undefined until the interval is given. */
function rentIntervalValue(t: TFunction, statement: RentStatementDetails) {
  const { rentIntervalCount: count, rentIntervalUnit: unit } = statement;
  if (!count || !unit) {
    return undefined;
  }
  const units = count === 1 ? 'rentIntervalUnitSingular' : 'rentIntervalUnit';
  return t('makeAClaim:values.rentInterval', { number: count, unit: t(`makeAClaim:values.${units}.${unit}`) });
}

/** What is asked about the rent and the arrears before the rent statement. */
export function rentSummaryCard(req: Request): SummaryCard {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const claim = readClaim(req);
  const rows = new CardBuilder(req, t)
    .add('rent-amount', 'rentAmount', money(claim.rentDetails_CurrentRent))
    .add('rent-frequency', 'rentFrequency', valueOf(t, 'rentFrequency', claim.rentDetails_Frequency))
    .add(
      'rent-payment-pattern',
      'rentPaymentPattern',
      valueOf(t, 'rentPaymentPattern', claim.rentStatement?.rentPaymentPattern)
    )
    .add('current-arrears', 'currentArrears', money(claim.rentArrears_Total))
    .add('money-judgment', 'moneyJudgmentWanted', yesNo(t, claim.arrearsJudgmentWanted))
    .add('recovery-steps', 'recoverySteps', claim.rentArrears_RecoveryAttemptDetails)
    .build();
  return { id: 'rentSummary', title: t('makeAClaim:summary.cards.rentSummary'), rows };
}

/** The proof of the arrears: the rent statement as created, or the files uploaded, and what is asked after it. */
export function rentStatementCard(req: Request): SummaryCard {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const claim = readClaim(req);
  const statement = claim.rentStatement ?? {};
  const creates = usesTable(req);
  const range = rentStatementRange(claim, req);
  const rows = new CardBuilder(req, t)
    .add('arrears-proof', 'proofType', valueOf(t, 'proofType', claim.rentArrears_ProofType))
    .add('rent-due-day', 'rentDueDay', dayOfMonth(statement.rentDueDay, req))
    .add('rent-due-weekday', 'rentDueWeekday', valueOf(t, 'rentDueWeekday', statement.rentDueWeekday))
    .add('rent-interval', 'rentInterval', rentIntervalValue(t, statement))
    .add('statement-period', 'statementStart', formatClaimDate(range?.statementStart, req))
    .addRows(creates ? rentStatementRows(req) : [])
    .add('upload-rent-statement', 'rentStatementDocuments', documents(claim.rentArrears_StatementDocuments))
    .build();
  const title = t(`makeAClaim:summary.cards.${creates ? 'rentStatement' : 'proofOfRentArrears'}`);
  return { id: 'rentStatement', title, rows };
}

export function circumstancesCard(req: Request): SummaryCard {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const claim = readClaim(req);
  // A blank answer says "Not answered", as on every other summary, though the page still counts as answered.
  const answerOf = (answer: string | undefined) => answer || undefined;
  const rows = new CardBuilder(req, t)
    .add('defendant-circumstances', 'defendantCircumstances', answerOf(claim.defendantCircumstancesInfo))
    .add(
      'claimant-circumstances',
      'claimantCircumstances',
      answerOf(claim.claimantCircumstances?.claimantCircumstancesDetails)
    )
    .build();
  return { id: 'circumstances', title: t('makeAClaim:summary.cards.circumstances'), rows };
}

export function uploadDocumentsCard(req: Request): SummaryCard {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const claim = readClaim(req);
  const rows = new CardBuilder(req, t)
    .add('upload-other-documents', 'otherDocuments', documents(claim.otherDocuments))
    .add(
      'uploaded-documents',
      'uploadedDocumentChecklist',
      (claim.documentsYouveUploaded ?? []).map(item => valueOf(t, 'uploadedDocument', item) ?? '')
    )
    .build();
  return { id: 'uploadDocuments', title: t('makeAClaim:summary.cards.uploadDocuments'), rows };
}

/** Whether the claimant needs help paying the claim fee, and the Help with Fees reference they gave. */
function helpWithFeesCard(req: Request): SummaryCard {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const helpWithFees = readClaim(req).helpWithFees ?? {};
  const builder = new CardBuilder(req, t)
    .add('do-you-need-help-paying-the-fee', 'needHwf', valueOf(t, 'needHwf', helpWithFees.needHwf))
    .add('have-you-already-applied-for-help-with-fees', 'appliedForHwf', yesNo(t, helpWithFees.appliedForHwf));
  if (helpWithFees.appliedForHwf === 'YES') {
    builder.add('have-you-already-applied-for-help-with-fees', 'hwfReference', helpWithFees.hwfReference);
  }
  const rows = builder.build();
  return { id: 'helpWithFees', title: t('makeAClaim:summary.cards.helpWithFees'), rows };
}

export function otherInformationCard(req: Request): SummaryCard {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const claim = readClaim(req);
  const reasons = claim.additionalReasonsForPossession ?? {};
  const rows = new CardBuilder(req, t)
    .add(
      'other-reasons',
      'hasOtherReasons',
      reasons.hasReasons === 'YES' ? [yesNo(t, 'YES') ?? '', reasons.reasons ?? ''] : yesNo(t, reasons.hasReasons)
    )
    .add('general-application', 'generalApplicationIntent', yesNo(t, claim.applicationWithClaim))
    .build();
  return { id: 'otherInformation', title: t('makeAClaim:summary.cards.otherInformation'), rows };
}

/** The support the claimant asked for through Your Support, one line for each request. */
export function supportCard(req: Request): SummaryCard {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const requests = (readClaim(req).supportFlags?.details ?? [])
    .map(detail => detail.value)
    .filter(flag => flag.status?.toLowerCase() !== 'inactive')
    .map(flag => flag.subTypeValue || flag.name);
  const rows = new CardBuilder(req, t)
    .add('your-support', 'supportRequests', requests.length ? requests : [t('makeAClaim:summary.noSupportRequested')])
    .build();
  return { id: 'yourSupport', title: t('makeAClaim:summary.cards.yourSupport'), rows };
}

/**
 * Whether the claimant answered the equality and diversity questions, which pcs-api never shows them back. Without a
 * recorded choice the card is left out while PCQ cannot take them (the questions are skipped); the Change link is only
 * there while the questions are still open.
 */
export async function equalityCard(req: Request, ctx: CardContext): Promise<SummaryCard[]> {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const claim = readClaim(req);
  const choice = claim.equalityQuestionsChoice;
  const open = await ctx.equalityOpen(claim);
  if (!choice && !open) {
    return [];
  }
  const rows = new CardBuilder(req, t)
    .add(
      'equality-and-diversity',
      'equalityQuestions',
      t(`makeAClaim:summary.${choice === 'CONTINUE' ? 'provided' : 'notProvided'}`)
    )
    .build();
  if (!open) {
    rows.forEach(row => delete row.actions);
  }
  return [{ id: 'equality', title: t('makeAClaim:summary.cards.equality'), rows }];
}

export function languageUsedCard(req: Request): SummaryCard {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  const rows = new CardBuilder(req, t)
    .add('language-used', 'languageUsed', valueOf(t, 'languageUsed', readClaim(req).languageUsed))
    .build();
  return { id: 'languageUsed', title: t('makeAClaim:summary.cards.languageUsed'), rows };
}

/** The property, which cannot be changed once the claim exists. */
function propertyCard(req: Request): SummaryCard {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);

  return {
    id: 'property',
    title: t('makeAClaim:summary.cards.property'),
    rows: [
      {
        key: { text: t('makeAClaim:summary.labels.propertyAddress') },
        value: {
          html: `${linesHtml(formatCcdAddressLines(propertyAddressOf(req)))}<p class="govuk-hint govuk-!-margin-top-2 govuk-!-margin-bottom-0">${escapeHtml(
            t('makeAClaim:summary.propertyCannotChange')
          )}</p>`,
        },
      },
    ],
  };
}

/** Answers that cost a call to work out, asked for at most once while the cards are built. */
interface CardContext {
  /** Whether the equality questions are still open to the claimant; no health check once PCQ is completed (CONTINUE). */
  equalityOpen: (claim: CitizenPossessionClaim) => Promise<boolean>;
}

type CardFactory = (
  req: Request,
  ctx: CardContext
) => SummaryCard | SummaryCard[] | Promise<SummaryCard | SummaryCard[]>;

/** The cards each task list section adds to the final check your answers page, in order. */
const SECTION_CARDS: Record<string, readonly CardFactory[]> = {
  aboutYou: [aboutYouCard, additionalClaimantCards],
  defendants: [req => defendantsCard(req, true)],
  tenancyAndGrounds: [req => tenancyCard(req)],
  notice: [noticeCard],
  rentArrears: [rentSummaryCard, rentStatementCard],
  circumstances: [circumstancesCard],
  walesDocuments: [walesDocumentsCard],
  uploadDocuments: [uploadDocumentsCard],
  checkAndSubmit: [otherInformationCard, supportCard, equalityCard, languageUsedCard],
};

/**
 * Every card the final check your answers page shows: the property and Help with Fees, answered before the claim
 * existed, then a card for each task list section.
 */
export async function allCards(req: Request): Promise<SummaryCard[]> {
  const cards = [propertyCard(req), helpWithFeesCard(req)];
  let equalityOpen: Promise<boolean> | undefined;
  const ctx: CardContext = {
    equalityOpen: claim => (equalityOpen ??= equalityQuestionsOpen(req, claim)),
  };
  for (const section of makeAClaimSections) {
    if (section.isApplicable && !(await section.isApplicable(req))) {
      continue;
    }
    for (const card of SECTION_CARDS[section.id] ?? []) {
      cards.push(...[await card(req, ctx)].flat());
    }
  }
  return cards;
}
