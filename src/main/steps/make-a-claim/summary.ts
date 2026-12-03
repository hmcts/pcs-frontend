import type { Request } from 'express';
import type { TFunction } from 'i18next';

import { readClaim } from './claimDraft';
import { flowConfig } from './flow.config';

import { getTranslationFunction } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';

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

function isStepShown(req: Request, stepName: string): boolean {
  const showCondition = flowConfig.steps[stepName]?.showCondition;
  return !showCondition || showCondition(req);
}

class CardBuilder {
  private readonly rows: SummaryRow[] = [];

  constructor(
    private readonly req: Request,
    private readonly t: TFunction
  ) {}

  /** Adds a row for an answer given on `stepName`, unless the claimant was not asked that question. */
  add(stepName: string, labelKey: string, value: string | undefined): this {
    if (!isStepShown(this.req, stepName)) {
      return this;
    }
    const text = this.t(`makeAClaim:summary.labels.${labelKey}`);
    const href = getStepUrl(stepName, flowConfig, this.req.res?.locals.validatedCase?.id);
    this.rows.push({
      key: { text },
      value: { text: value || this.t('makeAClaim:summary.notAnswered') },
      actions: { items: [{ href, text: this.t('makeAClaim:summary.change'), visuallyHiddenText: text }] },
    });
    return this;
  }

  build(): SummaryRow[] {
    return this.rows;
  }
}

function valueOf(t: TFunction, group: string, value: string | undefined): string | undefined {
  return value ? t(`makeAClaim:values.${group}.${value}`) : undefined;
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
    .build();
  return { id: 'aboutYou', title: t('makeAClaim:summary.cards.aboutYou'), rows };
}
