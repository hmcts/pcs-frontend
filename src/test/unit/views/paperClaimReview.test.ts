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

describe('the addresses on the review page', () => {
  const doc = render();

  it('asks for the address of each claimant, as the first line, second line, town or city, county and postcode', () => {
    for (const prefix of ['claimant', 'additionalClaimants-0']) {
      for (const line of ['addressLine1', 'addressLine2', 'postTown', 'county', 'postCode']) {
        expect(doc.querySelectorAll(`[name="${prefix}-address-${line}"]`)).toHaveLength(1);
      }
    }
    expect(doc.querySelector<HTMLInputElement>('[name="claimant-address-postCode"]')!.value).toBe('M5 3AA');
    expect(doc.querySelector('[data-row="claimant"]')!.textContent).toContain('Address');
  });

  it('has the same address group in the template for another claimant', () => {
    const template = doc.querySelector('#claimant-template') as HTMLTemplateElement;

    expect(template.innerHTML).toContain('name="additionalClaimants-__INDEX__-address-addressLine1"');
  });

  it("asks about the address for service of each defendant in the online claim's words", () => {
    const text = doc.querySelector('[data-row="defendants"]')!.textContent!;

    expect(text).toContain('Do you know the defendant’s address for service?');
    expect(text).toContain('Is the defendant’s address for service the property address?');
    expect(text).toContain('What is their address for service?');
  });

  it("puts a claimant's address, and the defendants, on the pages their addresses are on", () => {
    expect(doc.querySelector('[data-row="claimant"]')!.getAttribute('data-pages')).toBe('2 3 9');
    expect(doc.querySelector('[data-row="defendants"]')!.getAttribute('data-pages')).toBe('3 9');
  });
});

describe('the details for documents and the case note answers on the review page', () => {
  const doc = render();

  it('asks for an address for documents, an email address and a phone number, on page 8', () => {
    const row = doc.querySelector('[data-row="contact"]')!;

    expect(row.getAttribute('data-pages')).toBe('8');
    expect(row.querySelectorAll('[name^="contact-address-"]').length).toBeGreaterThanOrEqual(5);
    expect(row.querySelector<HTMLInputElement>('[name="contact-email"]')!.value).toBe('priya.raman@example.com');
    expect(row.querySelector<HTMLInputElement>('[name="contact-phoneNumber"]')!.value).toBe('0161 496 0734');
    expect(row.textContent).toContain('UK phone number');
  });

  it('asks for the reference and DX numbers with the contact details, saying they go in a case note', () => {
    const row = doc.querySelector('[data-row="contact"]')!;

    expect(row.querySelector<HTMLInputElement>('[name="paperOnly-reference"]')!.value).toBe('RL/BW/2291');
    expect(row.querySelector<HTMLInputElement>('[name="paperOnly-dxNumber"]')!.value).toBe('DX 700999 Fictionford 3');
    expect(row.textContent).toContain('Recorded in a case note');
  });

  it('asks for the other answers only the paper forms ask, each on its own page, under a heading saying they are in a case note', () => {
    expect(doc.body.textContent).toContain('Recorded in a case note');
    expect(doc.body.textContent).toContain('They are added to the case as a case note.');
    const pages = (row: string): string | null => doc.querySelector(`[data-row="${row}"]`)!.getAttribute('data-pages');

    expect(pages('residentialProperty')).toBe('1');
    expect(pages('legalCosts')).toBe('1');
    expect(pages('totalAmount')).toBe('1');
    expect(pages('humanRightsAct')).toBe('5');
    expect(pages('personsInPossession')).toBe('10');
    expect(
      doc.querySelector<HTMLInputElement>('[name="paperOnly-includesResidentialProperty"][value="YES"]')!.checked
    ).toBe(true);
    expect(doc.querySelector<HTMLInputElement>('[name="paperOnly-humanRightsAct"][value="NO"]')!.checked).toBe(true);
    expect(doc.querySelector<HTMLInputElement>('[name="paperOnly-legalRepresentativeCosts"]')!.value).toBe('79.50');
    expect(doc.querySelector<HTMLTextAreaElement>('[name="paperOnly-personsInPossession"]')!.value).toContain(
      'children'
    );
    expect(doc.body.textContent).toContain(
      'Does, or will, the claim include any issues under the Human Rights Act 1998?'
    );
  });

  it('has each control once', () => {
    for (const name of ['contact-email', 'contact-phoneNumber', 'paperOnly-reference', 'paperOnly-totalAmount']) {
      expect(doc.querySelectorAll(`[name="${name}"]`)).toHaveLength(1);
    }
  });
});

describe('the type of tenancy that could not be matched', () => {
  it('shows what was written in the status of the field, beside the choice that is still empty', () => {
    const fields = fixture.fields.map(field =>
      field.key === 'TENANCY_TYPE' ? { ...field, outcome: 'LOW_CONFIDENCE' as const, text: 'Regulated tenancy' } : field
    );
    const answers = { ...fixture.answers, tenancy: { ...fixture.answers.tenancy, type: undefined } };
    const form = formFromAnswers(answers);
    const html = env.renderString(source, {
      ...reviewViewModel({ ...fixture, fields, answers }, form, []),
      formAction: '/review',
      cancelUrl: '/cancel',
      validationErrors: {},
    });
    const page = new DOMParser().parseFromString(html, 'text/html');

    expect(page.querySelector<HTMLSelectElement>('#tenancy-type')!.value).toBe('');
    expect(page.querySelector('[data-row="tenancyType"] [data-field="TENANCY_TYPE"]')!.textContent).toContain(
      'Regulated tenancy'
    );
    expect(page.querySelector('[data-row="tenancyType"] .govuk-tag')!.textContent).toContain('Check this');
  });
});

describe('a claim that cannot be created from paper', () => {
  const refused = fs
    .readFileSync(path.join(viewsRoot, 'paper-claim-review/refused.njk'), 'utf8')
    .replace(/\{% extends [^%]*%\}/, '')
    .replace(/\{% set pageHeading[^%]*%\}/, '')
    .replace(/\{% block page %\}/, '')
    .replace(/\{% endblock %\}\s*$/, '');

  const html = env.renderString(refused, {
    message: 'This claim cannot be created from paper yet. Process it as you do now.',
    reasons: ['Mortgage arrears is ticked in section 3.1 of the N5.', 'Trespass is ticked in section 3.1 of the N5.'],
    cancelUrl: '/paper-claim/x/cancel',
  });
  const page = new DOMParser().parseFromString(html, 'text/html');

  it('lists the reasons and links back to Manage Case, with no form to fill in or continue', () => {
    expect(Array.from(page.querySelectorAll('li')).map(item => item.textContent)).toEqual([
      'Mortgage arrears is ticked in section 3.1 of the N5.',
      'Trespass is ticked in section 3.1 of the N5.',
    ]);
    expect(page.querySelector('a.govuk-button')!.getAttribute('href')).toBe('/paper-claim/x/cancel');
    expect(page.querySelector('a.govuk-button')!.textContent).toContain('Return to Manage Case');
    expect(page.querySelector('form')).toBeNull();
    expect(page.querySelector('input, button')).toBeNull();
  });

  it('has the message as its heading', () => {
    const layout = fs.readFileSync(path.join(viewsRoot, 'paper-claim-review/refused.njk'), 'utf8');

    expect(layout).toContain('{% set pageHeading = message %}');
  });
});

describe('errors on the details for documents', () => {
  const rendered = (errors: Record<string, string>): Document => {
    const html = env.renderString(source, {
      ...reviewViewModel(fixture, formFromAnswers(fixture.answers), []),
      formAction: '/review',
      cancelUrl: '/cancel',
      validationErrors: Object.fromEntries(Object.entries(errors).map(([id, text]) => [id, { text }])),
    });
    return new DOMParser().parseFromString(html, 'text/html');
  };

  it.each([
    ['contact-address-addressLine1', 'Enter the first line of the address for documents.'],
    ['contact-address-addressLine2', 'Each line of the address for documents must be 100 characters or fewer.'],
    ['contact-address-county', 'Each line of the address for documents must be 100 characters or fewer.'],
    ['contact-address-postCode', 'Enter a valid postcode for the address for documents.'],
    ['paperOnly-reference', 'The reference number must be 250 characters or fewer.'],
    ['paperOnly-dxNumber', 'The DX number must be 250 characters or fewer.'],
    ['paperOnly-personsInPossession', 'The persons in possession of the property must be 500 characters or fewer.'],
  ])('shows the error for %s by its field, which the error summary links to', (id, message) => {
    const page = rendered({ [id]: message });

    expect(page.getElementById(id)).not.toBeNull();
    expect(page.getElementById(`${id}-error`)!.textContent).toContain(message);
  });
});

describe('the particulars on the review page', () => {
  const doc = render();
  const text = (): string => doc.body.textContent ?? '';
  const pagesOf = (row: string): string | null => doc.querySelector(`[data-row="${row}"]`)!.getAttribute('data-pages');

  it('puts each question on the pages its regions are on', () => {
    expect(pagesOf('groundReasons')).toBe('11');
    expect(pagesOf('arrearsRecovery')).toBe('12');
    expect(pagesOf('notice')).toBe('12');
    expect(pagesOf('defendantCircumstances')).toBe('13');
    expect(pagesOf('underlessee')).toBe('14');
    expect(pagesOf('expressTerms')).toBe('15');
    expect(pagesOf('arrearsSchedule')).toBe('17');
  });

  it('fills the answers read from the form', () => {
    expect(values(doc, 'particulars-arrearsRecovery-provided')).toEqual(['YES', 'NO']);
    expect(doc.querySelector<HTMLInputElement>('[name="particulars-notice-served"][value="YES"]')!.checked).toBe(true);
    expect(
      doc.querySelector<HTMLInputElement>('[name="particulars-notice-type"][value="NOTICE_SEEKING_POSSESSION"]')!
        .checked
    ).toBe(true);
    expect(doc.querySelector<HTMLInputElement>('[name="particulars-notice-dateServed-day"]')!.value).toBe('3');
    expect(doc.querySelector<HTMLTextAreaElement>('[name="particulars-defendantCircumstances-details"]')!.value).toBe(
      'The defendant works nights.'
    );
    expect(doc.querySelector<HTMLInputElement>('[name="particulars-arrears-atNotice"]')!.value).toBe('875.00');
  });

  it('shows the schedule that was read, which is kept in a case note', () => {
    expect(doc.querySelector('[data-schedule]')).not.toBeNull();
    expect(text()).toContain('This summary is recorded in a case note.');
  });

  it('shows no reason box until a ground is ticked, and the reason read for a ticked ground', () => {
    expect(doc.querySelector('[data-ground-reasons] textarea')).toBeNull();
    const ticked = render(form => {
      form.claimantType = 'PRIVATE_LANDLORD';
      form.groundsChosen = true;
      form.grounds = ['ASSURED_GROUND_8'];
    });
    const box = ticked.querySelector<HTMLTextAreaElement>('[name="particulars-groundReasons-ASSURED_GROUND_8"]');
    expect(box?.value).toBe('The tenant owes more than two months rent.');
  });

  it('lists the reasons for no chosen ground as recorded in a case note', () => {
    const ticked = render(form => {
      form.claimantType = 'PRIVATE_LANDLORD';
      form.groundsChosen = true;
      form.grounds = ['ASSURED_GROUND_8'];
    });
    expect(ticked.querySelector('[data-ground-reason-leftover]')!.hasAttribute('hidden')).toBe(false);
    expect(ticked.querySelector('[data-ground-reason-leftover-list]')!.textContent).toContain(
      'The tenant has also let the garden fall into disrepair.'
    );
  });
});

describe('what was read, on the review page', () => {
  it('opens the rows read from the schedule as a table in details, with the money as pounds', () => {
    const doc = render();
    const details = doc.querySelector('[data-field="ARREARS_SCHEDULE"] details')!;

    expect(details.querySelector('summary')!.textContent).toContain('Show the 2 rows read');
    expect(details.querySelectorAll('[data-read-table] tbody tr')).toHaveLength(2);
    expect(details.textContent).toContain('£875.00');
  });

  it('shows the amounts of the summary with commas', () => {
    const doc = render();
    expect(doc.querySelector('[data-schedule]')!.textContent).toContain('£1,750.00');
  });
});

describe('the reasons for possession once the grounds are known', () => {
  const choose = (form: ReturnType<typeof formFromAnswers>): void => {
    form.claimantType = 'PRIVATE_LANDLORD';
    form.groundsChosen = true;
    form.grounds = ['ASSURED_GROUND_8', 'ASSURED_GROUND_10'];
  };

  it('offers each reason that is for no chosen ground the chosen grounds, or the case note', () => {
    const doc = render(choose);
    const select = doc.querySelector<HTMLSelectElement>('[data-leftover-for]')!;

    expect(Array.from(select.options).map(option => option.value)).toEqual([
      '',
      'ASSURED_GROUND_8',
      'ASSURED_GROUND_10',
    ]);
    expect(doc.querySelector('[data-leftover-text]')!.textContent).toBe(
      'The tenant has also let the garden fall into disrepair.'
    );
    expect(doc.querySelector<HTMLInputElement>('[data-reasons-keyed]')!.disabled).toBe(false);
  });

  it('shows no reason boxes and does not key the reasons while the grounds are not known', () => {
    const doc = render();

    expect(doc.querySelector('[data-ground-reasons] textarea')).toBeNull();
    expect(doc.querySelector<HTMLInputElement>('[data-reasons-keyed]')!.disabled).toBe(true);
  });

  it('shows the reasons of answers already keyed by ground, from either shape', () => {
    const keyed = {
      ...fixture,
      answers: {
        ...fixture.answers,
        particulars: {
          ...fixture.answers.particulars,
          groundReasons: [{ ground: 'ASSURED_GROUND_10', reason: 'Some arrears.' }],
          unassignedReasons: ['Kept.'],
        },
      },
    } as unknown as PaperClaimReviewStart;
    const form = formFromAnswers(keyed.answers);
    choose(form);
    const html = env.renderString(source, {
      ...reviewViewModel(keyed, form, []),
      formAction: '/review',
      cancelUrl: '/cancel',
      validationErrors: {},
    });
    const doc = new DOMParser().parseFromString(html, 'text/html');

    expect(doc.querySelector<HTMLTextAreaElement>('[name="particulars-groundReasons-ASSURED_GROUND_10"]')!.value).toBe(
      'Some arrears.'
    );
    expect(doc.querySelector<HTMLTextAreaElement>('[name="particulars-groundReasons-ASSURED_GROUND_8"]')!.value).toBe(
      ''
    );
    expect(doc.querySelector('[data-leftover-text]')!.textContent).toBe('Kept.');
  });

  it('ticks the grounds the reasons name when the scan ticked none, once the set shows', () => {
    const named = {
      ...fixture,
      options: {
        ...fixture.options,
        groundSets: {
          ...fixture.options.groundSets,
          ASSURED_PRIVATE_LANDLORD: fixture.options.groundSets.ASSURED_PRIVATE_LANDLORD.map(ground => ({
            ...ground,
            preselected: false,
          })),
        },
      },
    } as unknown as PaperClaimReviewStart;
    const form = formFromAnswers(named.answers);
    form.claimantType = 'PRIVATE_LANDLORD';
    const html = env.renderString(source, {
      ...reviewViewModel(named, form, []),
      formAction: '/review',
      cancelUrl: '/cancel',
      validationErrors: {},
    });
    const doc = new DOMParser().parseFromString(html, 'text/html');

    expect(
      Array.from(doc.querySelectorAll<HTMLInputElement>('input[name="grounds"]:checked')).map(box => box.value)
    ).toEqual(['ASSURED_GROUND_8']);
  });
});
