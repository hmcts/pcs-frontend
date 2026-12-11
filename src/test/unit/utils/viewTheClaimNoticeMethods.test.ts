import i18next from 'i18next';

import cyViewTheClaim from '../../../main/assets/locales/cy/viewTheClaim.json';
import enViewTheClaim from '../../../main/assets/locales/en/viewTheClaim.json';

import { toDateLocale } from '@utils/formatLocalisedDate';
import { buildNoticeDetailsSection } from '@utils/viewTheClaim/viewTheClaimSections';
import { type ViewTheClaimCopy, createViewTheClaimCopy } from '@utils/viewTheClaim/viewTheClaimUtils';

async function copyFor(language: 'en' | 'cy'): Promise<ViewTheClaimCopy> {
  const i18n = i18next.createInstance();
  await i18n.init({
    lng: language,
    fallbackLng: 'en',
    resources: { en: { viewTheClaim: enViewTheClaim }, cy: { viewTheClaim: cyViewTheClaim } },
  });
  return createViewTheClaimCopy(i18n.getFixedT(language), toDateLocale(language), false);
}

const item = (id: string, method: string, dateServed: string, details = '') => ({
  id,
  value: { method, dateServed, details },
});

const serviceMethods = [
  item('EMAIL', 'By email', '3 March 2026', 'tenant@example.com'),
  item('PERSONALLY_HANDED', 'By personally handing it to or leaving it with someone', ' ', 'Jane Doe'),
  item(
    'FIRST_CLASS_POST',
    'By first class post or other service which provides for delivery on the next business day',
    '1 March 2026'
  ),
];

const privateLandlordData = {
  detailsTab_NoticeDetails: {
    noticeServed: 'Yes',
    noticeMethod: 'By email',
    noticeEmailAddress: 'tenant@example.com',
    noticeServiceMethods: serviceMethods,
  },
};

const block = (...lines: string[]) => `<p class="govuk-body">${lines.join('<br>')}</p>`;

const rows = (section: ReturnType<typeof buildNoticeDetailsSection>) =>
  section?.rows.map(row => [row.key.text, 'text' in row.value ? row.value.text : row.value.html]);

describe('View the claim notice service methods', () => {
  it('shows every method in one row with its date and details, and a missing date is left out', async () => {
    const section = buildNoticeDetailsSection(privateLandlordData, [], '1234567890123456', await copyFor('en'));

    expect(rows(section)).toEqual([
      ['Has notice been served?', 'Yes'],
      [
        'Method of service',
        block(
          'By email',
          'Date notice was served: 3 March 2026',
          'Email address the notice was served to: tenant@example.com'
        ) +
          block(
            'By personally handing it to or leaving it with someone',
            'Name of person the notice was left with: Jane Doe'
          ) +
          block(
            'By first class post or other service which provides for delivery on the next business day',
            'Date notice was served: 1 March 2026'
          ),
      ],
    ]);
  });

  it('shows a single method from the list once, without repeating the single-method fields', async () => {
    const data = {
      detailsTab_NoticeDetails: {
        ...privateLandlordData.detailsTab_NoticeDetails,
        noticeServiceMethods: [serviceMethods[0]],
      },
    };
    const section = buildNoticeDetailsSection(data, [], '1234567890123456', await copyFor('en'));

    expect(rows(section)).toEqual([
      ['Has notice been served?', 'Yes'],
      [
        'Method of service',
        block(
          'By email',
          'Date notice was served: 3 March 2026',
          'Email address the notice was served to: tenant@example.com'
        ),
      ],
    ]);
  });

  it('takes the method from the item id when the label is not one it knows', async () => {
    const data = {
      detailsTab_NoticeDetails: { noticeServiceMethods: [item('EMAIL', 'Email, reworded', '3 March 2026', 'a@b.com')] },
    };
    const section = buildNoticeDetailsSection(data, [], '1234567890123456', await copyFor('cy'));

    expect(rows(section)).toEqual([
      [
        'Dull cyflwyno',
        block(
          'Drwy e-bost',
          'Dyddiad y cafodd hysbysiad ei gyflwyno: 3 Mawrth 2026',
          'Cyfeiriad e-bost y cyflwynwyd yr hysbysiad iddo: a@b.com'
        ),
      ],
    ]);
  });

  it('falls back to the label when the item id is a UUID, in Welsh', async () => {
    const data = {
      detailsTab_NoticeDetails: {
        noticeServiceMethods: [item('3f2b8c1e-6d4a-4e9b-9a57-1c2d3e4f5a6b', 'By email', '3 March 2026', 'a@b.com')],
      },
    };
    const section = buildNoticeDetailsSection(data, [], '1234567890123456', await copyFor('cy'));

    expect(rows(section)).toEqual([
      [
        'Dull cyflwyno',
        block(
          'Drwy e-bost',
          'Dyddiad y cafodd hysbysiad ei gyflwyno: 3 Mawrth 2026',
          'Cyfeiriad e-bost y cyflwynwyd yr hysbysiad iddo: a@b.com'
        ),
      ],
    ]);
  });

  it('shows a method whose text is blank when the item id names it', async () => {
    const data = {
      detailsTab_NoticeDetails: { noticeServiceMethods: [{ id: 'EMAIL', value: { method: ' ', details: 'a@b.com' } }] },
    };
    const section = buildNoticeDetailsSection(data, [], '1234567890123456', await copyFor('en'));

    expect(rows(section)).toEqual([
      ['Method of service', block('By email', 'Email address the notice was served to: a@b.com')],
    ]);
  });

  it.each([
    [
      'en' as const,
      'Method of service',
      block(
        'By other electronic method',
        'Date notice was served: 2 March 2026',
        'Details of how the notice was served by other electronic method: WhatsApp'
      ) + block('By delivering it to or leaving it at a permitted place', 'Date notice was served: 4 March 2026'),
    ],
    [
      'cy' as const,
      'Dull cyflwyno',
      block(
        'Drwy ddull electronig arall',
        'Dyddiad y cafodd hysbysiad ei gyflwyno: 2 Mawrth 2026',
        'Manylion sut cafodd yr hysbysiad ei gyflwyno drwy ddull electronig arall: WhatsApp'
      ) +
        block(
          'Drwy ei ddanfon i neu ei adael mewn man a ganiateir',
          'Dyddiad y cafodd hysbysiad ei gyflwyno: 4 Mawrth 2026'
        ),
    ],
  ])('shows other electronic details and a delivered date without details in %s', async (language, key, html) => {
    const data = {
      detailsTab_NoticeDetails: {
        noticeServiceMethods: [
          item('OTHER_ELECTRONIC', 'By other electronic method', '2 March 2026', 'WhatsApp'),
          item('DELIVERED_PERMITTED_PLACE', 'By delivering it to or leaving it at a permitted place', '4 March 2026'),
        ],
      },
    };
    const section = buildNoticeDetailsSection(data, [], '1234567890123456', await copyFor(language));

    expect(rows(section)).toEqual([[key, html]]);
  });

  const socialLandlordData = {
    detailsTab_NoticeDetails: {
      noticeServed: 'Yes',
      noticeMethod: 'By email',
      noticeEmailAddress: 'tenant@example.com',
    },
    notice_EmailSentDateTime: '2024-07-15T13:45:00Z',
  };

  it.each([
    ['an empty list', []],
    ['no list', undefined],
    ['a list with no usable method', [item('X', ' ', '3 March 2026'), { id: 'Y', value: {} }]],
  ])('falls back to the single-method fields for %s', async (_name, list) => {
    const data = {
      ...socialLandlordData,
      detailsTab_NoticeDetails: { ...socialLandlordData.detailsTab_NoticeDetails, noticeServiceMethods: list },
    };
    const section = buildNoticeDetailsSection(data, [], '1234567890123456', await copyFor('en'));

    expect(rows(section)).toEqual([
      ['Has notice been served?', 'Yes'],
      ['Method of service', 'By email'],
      ['Date notice was served', '15 July 2024'],
      ['Time notice was served', '14:45'],
      ['Email address the notice was served to', 'tenant@example.com'],
    ]);
  });

  it('shows the methods, dates and labels in Welsh', async () => {
    const section = buildNoticeDetailsSection(privateLandlordData, [], '1234567890123456', await copyFor('cy'));

    expect(rows(section)).toEqual([
      ['A gyflwynwyd hysbysiad?', 'Do'],
      [
        'Dull cyflwyno',
        block(
          'Drwy e-bost',
          'Dyddiad y cafodd hysbysiad ei gyflwyno: 3 Mawrth 2026',
          'Cyfeiriad e-bost y cyflwynwyd yr hysbysiad iddo: tenant@example.com'
        ) +
          block(
            'Drwy ei drosglwyddo’n bersonol i neu ei adael gyda rhywun',
            'Enw’r unigolyn y gadawyd yr hysbysiad gyda nhw: Jane Doe'
          ) +
          block(
            'Drwy bost dosbarth cyntaf neu wasanaeth arall sy’n danfon erbyn y diwrnod busnes nesaf',
            'Dyddiad y cafodd hysbysiad ei gyflwyno: 1 Mawrth 2026'
          ),
      ],
    ]);
  });

  it('escapes details', async () => {
    const data = {
      detailsTab_NoticeDetails: { noticeServiceMethods: [item('OTHER', 'Other', ' ', '<b>left</b>')] },
    };
    const section = buildNoticeDetailsSection(data, [], '1234567890123456', await copyFor('en'));

    expect(rows(section)).toEqual([
      [
        'Method of service',
        block('Other', 'Details of how the notice was served by other means: &lt;b&gt;left&lt;/b&gt;'),
      ],
    ]);
  });
});
