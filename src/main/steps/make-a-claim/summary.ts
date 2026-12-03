import escapeHtml from 'escape-html';
import type { Request } from 'express';
import type { TFunction } from 'i18next';

import { formatCcdAddressLines } from '../utils/ccdAddress';

import { readClaim } from './claimDraft';
import { accountEmailOf, usableAccountEmailOf } from './claimMapping';
import { flowConfig } from './flow.config';

import { getTranslationFunction } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import type { CitizenDefendant, CitizenPossessionClaim, YesNo } from '@services/citizenPossessionClaim.interface';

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

export function defendantDisplayName(defendant: CitizenDefendant | undefined, req: Request): string {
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
  add(stepName: string, labelKey: string, value: string | string[] | undefined, label?: string): this {
    if (!isStepShown(this.req, stepName)) {
      return this;
    }
    const text = label ?? this.t(`makeAClaim:summary.labels.${labelKey}`);
    const empty = this.t('makeAClaim:summary.notAnswered');
    const href = getStepUrl(stepName, flowConfig, this.req.res?.locals.validatedCase?.id);
    this.rows.push({
      key: { text },
      value: Array.isArray(value) ? { html: value.length ? linesHtml(value) : empty } : { text: value || empty },
      actions: { items: [{ href, text: this.t('makeAClaim:summary.change'), visuallyHiddenText: text }] },
    });
    return this;
  }

  build(): SummaryRow[] {
    return this.rows;
  }
}

function yesNo(t: TFunction, value: YesNo | undefined): string | undefined {
  return value ? t(`makeAClaim:options.${value === 'YES' ? 'yes' : 'no'}`) : undefined;
}

function valueOf(t: TFunction, group: string, value: string | undefined): string | undefined {
  return value ? t(`makeAClaim:values.${group}.${value}`) : undefined;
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
      valueOf(t, 'individualOrOrganisation', claimant.individualOrOrganisation)
    )
    .add('claimant-name', 'claimantName', [claimant.firstName, claimant.lastName].filter(Boolean).join(' '))
    .add('organisation-name', 'organisationName', claimant.organisationName)
    .add('claimant-address', 'claimantAddress', formatCcdAddressLines(claimant.address))
    .add('claimant-email', 'emailAddress', emailValue(t, claimant, req), emailLabel(t, req))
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
