/**
 * @jest-environment jsdom
 */

import fs from 'fs';
import path from 'path';

import nunjucks from 'nunjucks';

import { jsonScript } from '../../../main/modules/nunjucks/filters/jsonScript';
import start from '../../fixtures/paperClaimReviewStart.json';

import { formFromAnswers } from '@utils/paperClaimReview/form';
import type { PaperClaimReviewStart } from '@utils/paperClaimReview/types';
import { reviewViewModel } from '@utils/paperClaimReview/view';

const viewsRoot = path.resolve(__dirname, '../../../main/views');
const govukRoot = path.resolve(path.dirname(require.resolve('govuk-frontend/package.json')), 'dist');

const source = fs
  .readFileSync(path.join(viewsRoot, 'paper-claim-review/review.njk'), 'utf8')
  .replace(/\{% extends [^%]*%\}/, '')
  .replace(/\{% block page %\}/, '')
  .replace(/\{% endblock %\}\s*$/, '');

const env = new nunjucks.Environment(new nunjucks.FileSystemLoader([viewsRoot, govukRoot]), { autoescape: true });
env.addFilter('jsonScript', jsonScript);

const fixture = start as unknown as PaperClaimReviewStart;

const render = (change: (form: ReturnType<typeof formFromAnswers>) => void = () => undefined): Document => {
  const form = formFromAnswers(fixture.answers);
  change(form);
  const html = env.renderString(source, {
    ...reviewViewModel(fixture, form, []),
    formAction: '/review',
    cancelUrl: '/cancel',
    validationErrors: {},
  });
  return new DOMParser().parseFromString(html, 'text/html');
};

const values = (doc: Document, name: string): string[] =>
  Array.from(doc.querySelectorAll<HTMLInputElement>(`[name="${name}"]`)).map(input => input.value);

describe('the court fee on the review page', () => {
  const doc = render();

  it('asks how the court fee is being paid, with the two branches', () => {
    expect(doc.querySelector('[data-row="fees"]')!.getAttribute('data-pages')).toBe('6');
    expect(values(doc, 'fees')).toEqual(['NOT_INCLUDED', 'PAID']);
    expect(doc.body.textContent).toContain('How is the court fee being paid?');
    expect(doc.body.textContent).toContain('Payment is not included with the claim form');
    expect(doc.body.textContent).toContain('Payment is made');
  });

  it('reveals the reason, with the Help with Fees reference and the explanation, under not included', () => {
    expect(values(doc, 'fees-notIncludedReason')).toEqual(['HWF_ONLINE', 'HWF_EX160', 'OTHER']);
    expect(doc.querySelector('[name="fees-helpWithFeesReference"]')).not.toBeNull();
    expect(doc.querySelector('label[for="fees-helpWithFeesReference"]')!.textContent).toContain(
      'Help with Fees reference number'
    );
    expect(doc.querySelector('label[for="fees-otherReason"]')!.textContent).toContain('Explain why');
    expect(doc.body.textContent).toContain('I am applying for Help with Fees (form EX160)');
  });

  it('reveals the payment methods, with the fee account number and reference under PBA', () => {
    expect(values(doc, 'fees-paymentMethod')).toEqual(['CARD', 'PHONE', 'EMAIL', 'CHEQUE', 'IN_PERSON', 'PBA']);
    expect(doc.querySelector('.govuk-input__prefix')).not.toBeNull();
    expect(doc.querySelector('[name="fees-accountNumber"]')).not.toBeNull();
    expect(doc.querySelector('[name="fees-reference"]')).not.toBeNull();
  });

  it('shows what was read from the page, outlining the boxes, even when nothing was ticked', () => {
    const statuses = Array.from(doc.querySelectorAll('[data-row="fees"] [data-field]')).map(node =>
      node.getAttribute('data-field')
    );

    expect(statuses).toEqual(['FEE_NOT_INCLUDED', 'FEE_PAYMENT_METHOD', 'FEE_ACCOUNT']);
    expect(doc.querySelector('[data-row="fees"]')!.textContent).toContain('Not filled in');
  });

  it('has each control once, so nothing posts twice', () => {
    for (const name of ['fees-helpWithFeesReference', 'fees-otherReason', 'fees-accountNumber', 'fees-reference']) {
      expect(doc.querySelectorAll(`[name="${name}"]`)).toHaveLength(1);
    }
  });

  it('marks what was read', () => {
    const read = render(form => {
      form.feesBranch = 'PAID';
      form.feesPaymentMethod = 'PBA';
      form.feesAccountNumber = '1234567';
    });

    expect(read.querySelector<HTMLInputElement>('input[name="fees"][value="PAID"]')!.checked).toBe(true);
    expect(read.querySelector<HTMLInputElement>('input[name="fees-paymentMethod"][value="PBA"]')!.checked).toBe(true);
    expect(read.querySelector<HTMLInputElement>('[name="fees-accountNumber"]')!.value).toBe('1234567');
  });
});

describe('the statement of truth on the review page', () => {
  const doc = render();

  it('is on the page it is printed on', () => {
    expect(doc.querySelector('[data-row="statementOfTruth"]')!.getAttribute('data-pages')).toBe('7');
  });

  it('asks who signed, and shows the one statement for each signer, from the options', () => {
    expect(values(doc, 'statementOfTruth-completedBy')).toEqual(['CLAIMANT', 'LEGAL_REPRESENTATIVE']);
    expect(values(doc, 'statementOfTruth-agreement')).toEqual(['BELIEVE_TRUE', 'AGREED']);
    expect(doc.querySelector('[data-show-when="statementOfTruth-completedBy=CLAIMANT"]')!.textContent).toContain(
      'I believe that the facts stated in this claim form are true.'
    );
    expect(
      doc.querySelector('[data-show-when="statementOfTruth-completedBy=LEGAL_REPRESENTATIVE"] label')!.textContent
    ).toContain('I am authorised by the claimant to sign this statement.');
  });

  it('asks for the full name, position, firm for a legal representative only, and the date as a date input', () => {
    expect(doc.querySelectorAll('[name="statementOfTruth-fullName"]')).toHaveLength(1);
    expect(doc.querySelectorAll('[name="statementOfTruth-position"]')).toHaveLength(1);
    expect(
      doc.querySelector(
        '[data-show-when="statementOfTruth-completedBy=LEGAL_REPRESENTATIVE"] [name="statementOfTruth-firmName"]'
      )
    ).not.toBeNull();
    expect(['day', 'month', 'year'].map(part => values(doc, `statementOfTruth-dateSigned-${part}`).length)).toEqual([
      1, 1, 1,
    ]);
    expect(doc.querySelector('.govuk-date-input')).not.toBeNull();
  });

  it('shows what was read from the page', () => {
    expect(
      Array.from(doc.querySelectorAll('[data-row="statementOfTruth"] [data-field]')).map(n =>
        n.getAttribute('data-field')
      )
    ).toEqual(['STATEMENT_OF_TRUTH']);
  });
});
