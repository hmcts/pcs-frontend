import i18next from 'i18next';

import cyViewTheClaim from '../../../main/assets/locales/cy/viewTheClaim.json';
import enViewTheClaim from '../../../main/assets/locales/en/viewTheClaim.json';

import { toDateLocale } from '@utils/formatLocalisedDate';
import { buildNoticeDetailsSection } from '@utils/viewTheClaim/viewTheClaimSections';
import type { ViewTheClaimCopy } from '@utils/viewTheClaim/viewTheClaimUtils';

async function copyFor(language: 'en' | 'cy'): Promise<ViewTheClaimCopy> {
  const i18n = i18next.createInstance();
  await i18n.init({
    lng: language,
    fallbackLng: 'en',
    resources: { en: { viewTheClaim: enViewTheClaim }, cy: { viewTheClaim: cyViewTheClaim } },
  });
  const t = i18n.getFixedT(language);
  return {
    section: key => t(`viewTheClaim:sections.${key}`),
    label: key => t(`viewTheClaim:labels.${key}`),
    text: key => t(`viewTheClaim:${key}`),
    value: (key, english) => (language === 'cy' ? t(`viewTheClaim:values.${key}`, { defaultValue: english }) : english),
    personsUnknown: '',
    addressUnknown: '',
    locale: toDateLocale(language),
    rankedDefendantNumbering: false,
  };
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
    noticeDate: '3 March 2026',
    noticeMethod: 'By email',
    noticeEmailAddress: 'tenant@example.com',
    noticeServiceMethods: serviceMethods,
  },
};

const rows = (section: ReturnType<typeof buildNoticeDetailsSection>) =>
  section?.rows.map(row => [row.key.text, 'text' in row.value ? row.value.text : row.value.html]);

describe('View the claim notice service methods', () => {
  it('shows every method with its date and details, and a missing date is left out', async () => {
    const section = buildNoticeDetailsSection(privateLandlordData, [], '1234567890123456', await copyFor('en'));

    expect(rows(section)).toEqual([
      ['Has notice been served?', 'Yes'],
      [
        'Method of service',
        'By email<br>Date notice was served: 3 March 2026<br>Email address the notice was served to: tenant@example.com',
      ],
      [
        'Method of service',
        'By personally handing it to or leaving it with someone<br>Name of person the notice was left with: Jane Doe',
      ],
      [
        'Method of service',
        'By first class post or other service which provides for delivery on the next business day<br>Date notice was served: 1 March 2026',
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
        'By email<br>Date notice was served: 3 March 2026<br>Email address the notice was served to: tenant@example.com',
      ],
    ]);
  });

  it.each([[[]], [undefined]])('falls back to the single-method fields when the list is %j', async list => {
    const data = {
      detailsTab_NoticeDetails: { ...privateLandlordData.detailsTab_NoticeDetails, noticeServiceMethods: list },
    };
    const section = buildNoticeDetailsSection(data, [], '1234567890123456', await copyFor('en'));

    expect(rows(section)).toEqual([
      ['Has notice been served?', 'Yes'],
      ['Method of service', 'By email'],
      ['Email address the notice was served to', 'tenant@example.com'],
    ]);
  });

  it('shows the methods, dates and labels in Welsh', async () => {
    const section = buildNoticeDetailsSection(privateLandlordData, [], '1234567890123456', await copyFor('cy'));

    expect(rows(section)).toEqual([
      ['A gyflwynwyd hysbysiad?', 'Do'],
      [
        'Dull cyflwyno',
        'Drwy e-bost<br>Dyddiad y cafodd hysbysiad ei gyflwyno: 3 Mawrth 2026<br>Cyfeiriad e-bost y cyflwynwyd yr hysbysiad iddo: tenant@example.com',
      ],
      [
        'Dull cyflwyno',
        'Drwy ei drosglwyddo’n bersonol i neu ei adael gyda rhywun<br>Enw’r unigolyn y gadawyd yr hysbysiad gyda nhw: Jane Doe',
      ],
      [
        'Dull cyflwyno',
        'Drwy bost dosbarth cyntaf neu wasanaeth arall sy’n danfon erbyn y diwrnod busnes nesaf<br>Dyddiad y cafodd hysbysiad ei gyflwyno: 1 Mawrth 2026',
      ],
    ]);
  });

  it('escapes details', async () => {
    const data = {
      detailsTab_NoticeDetails: {
        noticeServiceMethods: [item('OTHER', 'Other', ' ', '<b>left</b>')],
      },
    };
    const section = buildNoticeDetailsSection(data, [], '1234567890123456', await copyFor('en'));

    expect(rows(section)).toEqual([
      ['Method of service', 'Other<br>Details of how the notice was served by other means: &lt;b&gt;left&lt;/b&gt;'],
    ]);
  });
});
