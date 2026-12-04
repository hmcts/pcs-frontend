import escapeHtml from 'escape-html';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

import { formatCcdAddressLines } from '../../../utils/ccdAddress';
import { addressFromBody } from '../../formValues';
import { createClaimFromStartAnswers, startAnswersRedirect } from '../createClaim';
import { MAKE_A_CLAIM_START_ROUTE } from '../flow.config';
import { isWelshProperty, offeredCountriesText } from '../propertyCountry';
import { createStartStep } from '../startStep';

import { getAllFormData, getTranslationFunction, loadStepNamespaces } from '@modules/steps';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

const STEP_NAME = 'check-your-answers';
const QUESTION_STEPS = [
  'claimant-type',
  'trespass',
  'property-address',
  'property-country',
  'wales-claimant-type',
  'who-is-claiming',
] as const;

interface SummaryRow {
  key: { text: string };
  value: { html: string };
  actions: { items: { href: string; text: string; visuallyHiddenText: string }[] };
}

/** Sends a claimant whose answers do not make them eligible back to where they can be corrected. */
const eligibleAnswersOnly: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
  const redirect = startAnswersRedirect(req);
  if (redirect) {
    return res.redirect(303, redirect);
  }
  next();
};

async function summaryRows(req: Request): Promise<SummaryRow[]> {
  await loadStepNamespaces(req, [...QUESTION_STEPS], 'makeAClaim');
  const answers = getAllFormData(req);
  const own = getTranslationFunction(req, ['makeAClaim']);
  const tOf = (stepName: string) => getTranslationFunction(req, stepName, ['common'], 'makeAClaim');
  const change = own('makeAClaim:summary.change');

  const row = (stepName: string, key: string, html: string): SummaryRow => ({
    key: { text: key },
    value: { html },
    actions: {
      items: [{ href: `${MAKE_A_CLAIM_START_ROUTE}/${stepName}`, text: change, visuallyHiddenText: key }],
    },
  });
  const option = (stepName: string, value: unknown): string => escapeHtml(tOf(stepName)(`options.${String(value)}`));
  const question = (stepName: string, values?: Record<string, string>): string => tOf(stepName)('question', values);

  const propertyAddress = addressFromBody(answers['property-address'] ?? {}, 'property');
  const country = answers['property-country']?.legislativeCountry;
  const rows = [
    row('claimant-type', question('claimant-type'), option('claimant-type', answers['claimant-type']?.claimantType)),
    row('trespass', question('trespass'), option('trespass', answers.trespass?.isTrespass)),
    row(
      'property-address',
      own('makeAClaim:startCheckYourAnswers.propertyAddress'),
      formatCcdAddressLines(propertyAddress).map(escapeHtml).join('<br>')
    ),
  ];
  if (country) {
    rows.push(
      row(
        'property-country',
        question('property-country', { countries: offeredCountriesText(req, tOf('property-country')) }),
        option('property-country', country)
      )
    );
  }
  if (isWelshProperty(req)) {
    rows.push(
      row(
        'wales-claimant-type',
        question('wales-claimant-type'),
        option('wales-claimant-type', answers['wales-claimant-type']?.walesClaimantType)
      )
    );
  }
  rows.push(
    row(
      'who-is-claiming',
      question('who-is-claiming'),
      option('who-is-claiming', answers['who-is-claiming']?.whoIsClaiming)
    )
  );
  return rows;
}

const startStep = createStartStep({
  stepName: STEP_NAME,
  stepDir: __dirname,
  fields: [],
  customTemplate: 'make-a-claim/templates/startSummary.njk',
  extendGetContent: async (req, formContent) => {
    const t = getTranslationFunction(req, ['makeAClaim']);
    const content = {
      pageTitle: t('makeAClaim:startCheckYourAnswers.pageTitle'),
      heading: t('makeAClaim:startCheckYourAnswers.heading'),
      warningText: t('makeAClaim:startCheckYourAnswers.warning'),
      warningFallback: t('makeAClaim:startCheckYourAnswers.warningFallback'),
    };
    return 'allFieldsHaveOwnFieldset' in formContent ? { ...content, rows: await summaryRows(req) } : content;
  },
  beforeRedirect: async req => {
    req.res?.redirect(303, await createClaimFromStartAnswers(req));
  },
});

const post = startStep.postController?.post;

export const step: StepDefinition = {
  ...startStep,
  middleware: [...(startStep.middleware ?? []), eligibleAnswersOnly],
  postController: post
    ? {
        post: (req: Request, res: Response, next: NextFunction) =>
          eligibleAnswersOnly(req, res, () => post(req, res, next)),
      }
    : undefined,
};
