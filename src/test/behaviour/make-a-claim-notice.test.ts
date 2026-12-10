/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import { type TestApp, bootMakeAClaim, claimPath, givenClaim, storedClaim } from './makeAClaimHarness';

const ALL_SECTION_CYAS = ['claimant-cya', 'defendant-cya', 'tenancy-cya', 'notice-cya', 'arrears-cya', 'situation-cya'];

/** Every question answered up to the notice, and every section summary but the notice's continued from. */
const BEFORE_NOTICE = {
  confirmedSections: ALL_SECTION_CYAS.filter(section => section !== 'notice-cya'),
  eligibility: { isTrespass: 'NO', whoIsClaiming: 'MYSELF' },
  claimant: {
    individualOrOrganisation: 'INDIVIDUAL',
    firstName: 'Billy',
    lastName: 'Wright',
    address: { AddressLine1: '12 High Street', PostTown: 'London', PostCode: 'NW1 1AA' },
    emailAddress: 'pl-0001@example.test',
    contactByPhone: 'NO',
    contactByText: 'NO',
    multipleClaimants: 'NO',
  },
  defendants: [
    {
      value: {
        nameKnown: 'YES',
        firstName: 'Brian',
        lastName: 'Springford',
        addressKnown: 'YES',
        addressSameAsProperty: 'YES',
      },
    },
  ],
  additionalDefendants: 'NO',
  defendantsConfirmed: 'YES',
  tenancy: { tenancyType: 'ASSURED', tenancyStartDate: '2018-01-15', tenancyAgreementAvailable: 'NO' },
  grounds: { hasRentArrearsGrounds: 'NO', hasOtherGrounds: 'YES', otherGrounds: ['GROUND_7A'] },
};

const WALES_BEFORE_NOTICE = {
  ...BEFORE_NOTICE,
  eligibility: { ...BEFORE_NOTICE.eligibility, legislativeCountry: 'Wales' },
};

const SERVED_NOTICE = {
  noticeServed: 'YES',
  noticeType: 'NOTICE_SEEKING_POSSESSION',
  noticeMethods: ['FIRST_CLASS_POST'],
  postedDate: '2026-05-12',
  noticeAvailable: 'YES',
  noticeDocuments: [
    { id: 'n1', value: { document_filename: 'notice.pdf', document_url: 'u', document_binary_url: 'b' } },
  ],
};

function text(html: string): string {
  return new JSDOM(html).window.document.body.textContent?.replace(/\s+/g, ' ') ?? '';
}

const next = (step: string) => `${claimPath(step)}?nav=1`;

let app: TestApp;
afterEach(() => app?.close());

/** The rows of a summary page, by their question. */
async function rowsOf(path: string): Promise<Map<string, string>> {
  const document = new JSDOM((await app.get(path)).text).window.document;
  return new Map(
    [...document.querySelectorAll('.govuk-summary-list__row')].map(row => [
      row.querySelector('dt')?.textContent?.trim() ?? '',
      row.querySelector('dd')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    ])
  );
}

describe('the notice you served', () => {
  it('asks an England claim the type, how it was served and for a copy, in that order', async () => {
    app = await bootMakeAClaim();
    givenClaim(BEFORE_NOTICE);

    expect((await app.post(claimPath('notice-details'), {})).location).toBe(next('notice-served'));
    expect(text((await app.get(claimPath('notice-served'))).text)).toContain('like form 3A');
    expect((await app.post(claimPath('notice-served'), { noticeServed: 'yes' })).location).toBe(next('notice-type'));
    expect(
      (await app.post(claimPath('notice-type'), { noticeType: 'OTHER', 'noticeType.noticeTypeOther': 'Section 21' }))
        .location
    ).toBe(next('notice-method'));
    expect(
      (
        await app.post(claimPath('notice-method'), {
          noticeMethods: ['EMAIL'],
          'noticeMethods.emailedTo': 'tenant@example.com',
          'noticeMethods.emailedDate-day': '2',
          'noticeMethods.emailedDate-month': '10',
          'noticeMethods.emailedDate-year': '2026',
        })
      ).location
    ).toBe(next('notice-available'));
    expect((await app.post(claimPath('notice-available'), { noticeAvailable: 'yes' })).location).toBe(
      next('upload-notice')
    );

    const notice = storedClaim().notice;
    expect(notice).toMatchObject({
      noticeServed: 'YES',
      noticeType: 'OTHER',
      noticeTypeOther: 'Section 21',
      noticeMethods: ['EMAIL'],
      emailedTo: 'tenant@example.com',
      emailedDate: '2026-10-02',
      noticeAvailable: 'YES',
    });
    expect(notice.postedDate).toBeUndefined();
  });

  it('goes straight to the summary when notice was not served, keeping the reason', async () => {
    app = await bootMakeAClaim();
    givenClaim(BEFORE_NOTICE);

    expect(
      (await app.post(claimPath('notice-served'), { noticeServed: 'no', 'noticeServed.noNoticeReason': 'Not needed' }))
        .location
    ).toBe(next('notice-cya'));
    expect(storedClaim().notice).toMatchObject({ noticeServed: 'NO', noNoticeReason: 'Not needed' });
  });

  it('checks the format of the email address the notice was sent to, and names each method in its date errors', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...BEFORE_NOTICE, notice: { noticeServed: 'YES', noticeType: 'NOTICE_TO_QUIT' } });

    const refused = text(
      (
        await app.post(claimPath('notice-method'), {
          noticeMethods: ['FIRST_CLASS_POST', 'EMAIL'],
          'noticeMethods.emailedTo': 'not-an-email',
        })
      ).text
    );
    expect(refused).toContain('Enter an email address in the correct format, like name@example.com');
    expect(refused).toContain('Enter the date the notice was posted');
    expect(refused).toContain('Enter the date the email was sent');
  });

  it('asks a Wales claim to type the notice served, with Wales wording and no form 3A', async () => {
    app = await bootMakeAClaim();
    givenClaim(WALES_BEFORE_NOTICE);

    const served = text((await app.get(claimPath('notice-served'))).text);
    expect(served).toContain('A notice is a formal communication informing the defendant');
    expect(served).not.toContain('form 3A');
    expect(served).toContain('I am a landlord under a tenancy or licence which is not an occupation contract because:');
    expect(text((await app.post(claimPath('notice-served'), { noticeServed: 'no' })).text)).toContain(
      'Explain why you are a landlord under a tenancy or licence which is not an occupation contract'
    );

    expect((await app.post(claimPath('notice-served'), { noticeServed: 'yes' })).location).toBe(
      next('wales-notice-type')
    );
    expect(text((await app.get(claimPath('wales-notice-type'))).text)).toContain('For example, Form RHW20');
    expect((await app.post(claimPath('wales-notice-type'), { walesNoticeType: 'Form RHW20' })).location).toBe(
      next('notice-method')
    );
    expect(storedClaim().notice.walesNoticeType).toBe('Form RHW20');
  });

  it('shows the answers on the summary as the design labels them', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...BEFORE_NOTICE, notice: SERVED_NOTICE });

    const rows = await rowsOf(claimPath('notice-cya'));
    expect(rows.get('Have you served notice?')).toBe('Yes');
    expect(rows.get('Which type of notice did you serve?')).toBe('Notice seeking possession');
    expect(rows.get('When was the document posted?')).toBe('12 May 2026');
    expect(rows.get('Upload notice of service')).toBe('notice.pdf');
  });

  it('marks the notice task done once its summary is continued from', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...BEFORE_NOTICE, notice: SERVED_NOTICE });
    const taskList = async () => text((await app.get(claimPath('task-list'))).text);

    expect(await taskList()).toContain('About the notice you served In progress');
    await app.post(claimPath('notice-cya'), {});
    expect(await taskList()).toContain('About the notice you served Done');
  });
});
