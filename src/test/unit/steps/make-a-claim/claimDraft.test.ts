import type { Request } from 'express';

import { CallbackRejectedError } from '../../../../main/HttpError';
import { CcdCaseModel } from '../../../../main/services/ccdCaseData.model';
import { ccdCaseService } from '../../../../main/services/ccdCaseService';
import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
import { groundsOf, withGrounds } from '../../../../main/services/citizenPossessionClaim.interface';
import {
  answeredClaim,
  answersChanged,
  normaliseClaim,
  restoreUnreadable,
  saveClaimDraft,
  submitClaim,
} from '../../../../main/steps/make-a-claim/claimDraft';
import { UNREADABLE } from '../../../../main/steps/make-a-claim/formValues';

jest.mock('../../../../main/services/ccdCaseService', () => ({
  ccdCaseService: {
    updateDraft: jest.fn(),
    startCaseEvent: jest.fn(),
    submitCaseEvent: jest.fn(),
    getCaseByIdForEvent: jest.fn(),
  },
}));

const service = ccdCaseService as jest.Mocked<typeof ccdCaseService>;
const CASE = '1777027600017761';

function request(claim: CitizenPossessionClaim = {}): Request {
  const req = { session: { user: { accessToken: 'token' } } } as unknown as Request;
  req.res = {
    locals: {
      validatedCase: new CcdCaseModel({
        id: CASE,
        data: { propertyAddress: { AddressLine1: '1' }, citizenPossessionClaim: claim },
      }),
    },
  } as unknown as Request['res'];
  return req;
}

describe('normaliseClaim', () => {
  it.each([
    [{ needHwf: 'NO', appliedForHwf: 'YES', hwfReference: 'HWF-A1B-23C' }, { needHwf: 'NO' }],
    [
      { needHwf: 'YES', appliedForHwf: 'NO', hwfReference: 'HWF-A1B-23C' },
      { needHwf: 'YES', appliedForHwf: 'NO' },
    ],
    [
      { needHwf: 'YES', appliedForHwf: 'YES', hwfReference: 'HWF-A1B-23C' },
      { needHwf: 'YES', appliedForHwf: 'YES', hwfReference: 'HWF-A1B-23C' },
    ],
  ] as const)('keeps only the Help with Fees answers that still apply to %j', (helpWithFees, kept) => {
    expect(normaliseClaim({ helpWithFees: { ...helpWithFees } }).helpWithFees).toEqual(kept);
  });

  it('drops the name of an individual once the claimant says they are a registered company', () => {
    expect(normaliseClaim({ claimant: { clientClaimantType: 'ORGANISATION', firstName: 'A', lastName: 'B' } })).toEqual(
      { claimant: { clientClaimantType: 'ORGANISATION' } }
    );
  });

  it('drops the company name once the claimant says they are an individual', () => {
    expect(
      normaliseClaim({
        claimant: { clientClaimantType: 'INDIVIDUAL', firstName: 'A', lastName: 'B', organisationName: 'Lets Ltd' },
      })
    ).toEqual({ claimant: { clientClaimantType: 'INDIVIDUAL', firstName: 'A', lastName: 'B' } });
  });

  it('drops the phone and mobile numbers once the claimant says No to calls and texts', () => {
    expect(
      normaliseClaim({
        claimant: { contactByPhone: 'NO', phoneNumber: '1', contactByText: 'NO', textMessageNumber: '2' },
      })
    ).toEqual({ claimant: { contactByPhone: 'NO', contactByText: 'NO' } });
  });

  it('drops a defendant’s name they do not know, and their address when it is the property', () => {
    expect(
      normaliseClaim({
        defendants: [
          {
            id: 'a',
            value: {
              nameKnown: 'NO',
              firstName: 'Gone',
              lastName: 'Gone',
              addressSameAsPossession: 'YES',
              correspondenceAddress: { AddressLine1: '1' },
            },
          },
          {
            id: 'b',
            value: {
              nameKnown: 'YES',
              firstName: 'Sam',
              addressSameAsPossession: 'NO',
              correspondenceAddress: { AddressLine1: '2' },
            },
          },
        ],
      }).defendants
    ).toEqual([
      { id: 'a', value: { nameKnown: 'NO', addressSameAsPossession: 'YES' } },
      {
        id: 'b',
        value: {
          nameKnown: 'YES',
          firstName: 'Sam',
          addressSameAsPossession: 'NO',
          correspondenceAddress: { AddressLine1: '2' },
        },
      },
    ]);
  });

  it('says there are additional defendants exactly when there is more than one', () => {
    expect(normaliseClaim({ defendants: [{ value: {} }] }).additionalDefendants).toBe('NO');
    expect(
      normaliseClaim({ defendants: [{ value: {} }, { value: {} }], additionalDefendants: 'NO' }).additionalDefendants
    ).toBe('YES');
    expect(normaliseClaim({}).additionalDefendants).toBeUndefined();
  });

  it("drops each additional claimant's answers the claimant turned away from", () => {
    const { additionalClaimants } = normaliseClaim({
      claimant: {},
      hasAdditionalClaimants: 'YES',
      additionalClaimants: [
        {
          value: {
            claimantType: 'ORGANISATION',
            firstName: 'Jo',
            organisationName: 'Acme Ltd',
            contactByPhone: 'NO',
            phoneNumber: '0123',
            contactByText: 'NO',
            textMessageNumber: '0456',
          },
        },
        { value: { claimantType: 'INDIVIDUAL', firstName: 'Al', organisationName: 'Acme Ltd' } },
      ],
    });
    expect(additionalClaimants).toEqual([
      {
        value: {
          claimantType: 'ORGANISATION',
          organisationName: 'Acme Ltd',
          contactByPhone: 'NO',
          contactByText: 'NO',
        },
      },
      { value: { claimantType: 'INDIVIDUAL', firstName: 'Al' } },
    ]);
  });

  it('drops the additional claimants, and whether there are more, when no one else is claiming', () => {
    const normalised = normaliseClaim({
      claimant: {},
      hasAdditionalClaimants: 'NO',
      additionalClaimants: [{ value: {} }],
      additionalClaimantsConfirmed: 'YES',
    });
    expect(normalised.additionalClaimants).toBeUndefined();
    expect(normalised.additionalClaimantsConfirmed).toBeUndefined();
    expect(
      normaliseClaim({ claimant: {}, hasAdditionalClaimants: 'YES', additionalClaimantsConfirmed: 'YES' })
        .additionalClaimantsConfirmed
    ).toBe('YES');
  });

  it('keeps a registered company’s name', () => {
    const claim: CitizenPossessionClaim = {
      claimant: { clientClaimantType: 'ORGANISATION', organisationName: 'Lets Ltd' },
    };
    expect(normaliseClaim(claim)).toEqual(claim);
  });

  it('keeps an individual’s name, and leaves the claim it was given alone', () => {
    const claim: CitizenPossessionClaim = {
      claimant: { clientClaimantType: 'INDIVIDUAL', firstName: 'A', lastName: 'B' },
    };
    expect(normaliseClaim(claim)).toEqual(claim);
    expect(normaliseClaim(claim)).not.toBe(claim);
  });

  describe('the other information', () => {
    it('drops the other reasons details once the claimant says there are none', () => {
      expect(
        normaliseClaim({ additionalReasonsForPossession: { hasReasons: 'NO', reasons: 'The tenant sublet' } })
      ).toEqual({ additionalReasonsForPossession: { hasReasons: 'NO' } });
    });

    it('keeps the other reasons details when there are other reasons', () => {
      const claim = { additionalReasonsForPossession: { hasReasons: 'YES' as const, reasons: 'The tenant sublet' } };
      expect(normaliseClaim(claim)).toEqual(claim);
    });

    it('keeps the files, the general application answer and the Wales checklist', () => {
      const claim = {
        otherDocuments: [],
        applicationWithClaim: 'YES' as const,
        documentsYouveUploaded: ['DEPOSIT_SCHEME' as const],
      };
      expect(normaliseClaim(claim)).toEqual(claim);
    });
  });

  describe('the notice', () => {
    it('keeps only the reason once the claimant says no notice was served', () => {
      expect(
        normaliseClaim({
          noticeServed: 'No',
          noticeNotServedReason: 'Abandoned',
          notice_NoticeType: 'OTHER',
          notice_OtherNoticeTypeDetails: 'A letter',
          notice_ServiceMethods: ['FIRST_CLASS_POST'],
          notice_PostedDate: '2026-01-01',
          notice_PrivateLandlordAbleToUploadDocument: 'YES',
          notice_Documents: [
            {
              id: 'd',
              value: { document_url: '/d', document_binary_url: '/d/binary', document_filename: 'notice.pdf' },
            },
          ],
          rentArrears_ArrearsAtNoticeDate: '100',
        } as CitizenPossessionClaim)
      ).toEqual({ noticeServed: 'No', noticeNotServedReason: 'Abandoned' });
    });

    it('drops the date and details of each way it was served that is no longer ticked', () => {
      expect(
        normaliseClaim({
          noticeServed: 'Yes',
          notice_ServiceMethods: ['EMAIL'],
          notice_EmailSentDate: '2026-01-02',
          notice_EmailAddress: 'a@b.test',
          notice_PostedDate: '2026-01-01',
          notice_HandedOverDate: '2026-01-03',
          notice_PersonName: 'A Tenant',
        })
      ).toEqual({
        noticeServed: 'Yes',
        notice_ServiceMethods: ['EMAIL'],
        notice_EmailSentDate: '2026-01-02',
        notice_EmailAddress: 'a@b.test',
      });
    });

    it('drops the other notice type’s details unless Other is chosen', () => {
      expect(
        normaliseClaim({
          noticeServed: 'Yes',
          notice_NoticeType: 'NOTICE_TO_QUIT',
          notice_OtherNoticeTypeDetails: 'A letter',
        } as CitizenPossessionClaim)
      ).toEqual({ noticeServed: 'Yes', notice_NoticeType: 'NOTICE_TO_QUIT' });
    });

    it('keeps only the notice type asked in the property’s country', () => {
      const notice = { notice_NoticeType: 'NOTICE_TO_QUIT', walesTypeOfNoticeServed: 'Section 173' } as const;
      const wales = { legislativeCountry: 'Wales' } as const;
      const england = { legislativeCountry: 'England' } as const;
      expect(normaliseClaim({ eligibility: wales, walesNoticeServed: 'Yes', noticeServed: 'Yes', ...notice })).toEqual({
        eligibility: wales,
        walesNoticeServed: 'Yes',
        walesTypeOfNoticeServed: 'Section 173',
      });
      expect(
        normaliseClaim({ eligibility: england, noticeServed: 'Yes', walesNoticeServed: 'Yes', ...notice })
      ).toEqual({ eligibility: england, noticeServed: 'Yes', notice_NoticeType: 'NOTICE_TO_QUIT' });
    });

    it('drops the copies of the notice once the claimant says they do not have it, and the reason once they do', () => {
      const documents = [
        { id: 'd', value: { document_url: '/d', document_binary_url: '/d/binary', document_filename: 'notice.pdf' } },
      ];
      expect(
        normaliseClaim({
          noticeServed: 'Yes',
          notice_PrivateLandlordAbleToUploadDocument: 'NO',
          notice_UnableToUploadReason: 'Lost',
          notice_Documents: documents,
        } as CitizenPossessionClaim)
      ).toEqual({
        noticeServed: 'Yes',
        notice_PrivateLandlordAbleToUploadDocument: 'NO',
        notice_UnableToUploadReason: 'Lost',
      });
      expect(
        normaliseClaim({
          noticeServed: 'Yes',
          notice_PrivateLandlordAbleToUploadDocument: 'YES',
          notice_UnableToUploadReason: 'Lost',
          notice_Documents: documents,
        } as CitizenPossessionClaim)
      ).toEqual({
        noticeServed: 'Yes',
        notice_PrivateLandlordAbleToUploadDocument: 'YES',
        notice_Documents: documents,
      });
    });
  });

  describe('the tenancy and grounds', () => {
    const REASON = (ground: string) => ({ id: ground, value: { ground, reason: 'Because' } });

    it('drops the details of a tenancy type that is not Other, and of an agreement answer that is not asked', () => {
      expect(
        normaliseClaim({
          tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY',
          tenancy_DetailsOfOtherTypeOfTenancyLicence: 'Company let',
          tenancy_HasCopyOfTenancyLicence: 'YES',
        })
      ).toEqual({
        tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY',
        tenancy_HasCopyOfTenancyLicence: 'YES',
      });
      const cannotUpload = normaliseClaim({
        tenancy_HasCopyOfTenancyLicence: 'NO',
        tenancy_ReasonsForNoTenancyLicenceDocuments: 'Lost',
        tenancy_TenancyLicenceDocuments: [
          { id: 'a', value: { document_url: 'u', document_binary_url: 'b', document_filename: 'a.pdf' } },
        ],
      });
      expect(cannotUpload).toEqual({
        tenancy_HasCopyOfTenancyLicence: 'NO',
        tenancy_ReasonsForNoTenancyLicenceDocuments: 'Lost',
      });
      expect(
        normaliseClaim({
          tenancy_HasCopyOfTenancyLicence: 'YES',
          tenancy_ReasonsForNoTenancyLicenceDocuments: 'Lost',
        })
      ).toEqual({ tenancy_HasCopyOfTenancyLicence: 'YES' });
    });

    it('drops the rent arrears grounds and other grounds question, and the rent arrears answers, when rent is not owed', () => {
      const claim = normaliseClaim(
        withGrounds(
          { rentDetails_CurrentRent: '100000' },
          { hasRentArrearsGrounds: 'NO', rentArrearsGrounds: ['GROUND_8'], hasOtherGrounds: 'YES' }
        )
      );
      expect(groundsOf(claim)).toEqual({ hasRentArrearsGrounds: 'NO' });
      expect(claim.rentDetails_CurrentRent).toBeUndefined();
    });

    it('drops the rent arrears answers when rent is not owed, even with Ground 8 chosen on the grounds page', () => {
      const claim = normaliseClaim(
        withGrounds({ rentDetails_CurrentRent: '100000' }, { hasRentArrearsGrounds: 'NO', otherGrounds: ['GROUND_8'] })
      );
      expect(groundsOf(claim).otherGrounds).toEqual(['GROUND_8']);
      expect(claim.rentDetails_CurrentRent).toBeUndefined();
    });

    it('drops the other grounds, their details and their reasons when there are none, and the details when Others is not chosen', () => {
      expect(
        groundsOf(
          normaliseClaim(
            withGrounds(
              {},
              {
                hasOtherGrounds: 'NO',
                otherGrounds: ['GROUND_6', 'OTHER'],
                otherGroundsDetails: 'Subletting',
                groundReasons: [REASON('GROUND_6')],
              }
            )
          )
        )
      ).toEqual({ hasOtherGrounds: 'NO' });
      expect(
        groundsOf(normaliseClaim(withGrounds({}, { otherGrounds: ['GROUND_6'], otherGroundsDetails: 'Subletting' })))
      ).toEqual({ otherGrounds: ['GROUND_6'] });
    });

    it('keeps only the excluded grounds of an excluded tenancy, and drops the assured tenancy’s', () => {
      const claim = normaliseClaim(
        withGrounds(
          { tenancy_PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY', rentDetails_CurrentRent: '100000' },
          {
            hasRentArrearsGrounds: 'YES',
            rentArrearsGrounds: ['GROUND_8'],
            hasOtherGrounds: 'YES',
            otherGrounds: ['GROUND_6'],
            groundReasons: [REASON('GROUND_6')],
            hasExcludedGrounds: 'YES',
            excludedGrounds: ['ANTI_SOCIAL'],
            excludedOtherGroundDetails: 'Unlicensed',
            excludedReason: 'Lodger',
          }
        )
      );
      expect(groundsOf(claim)).toEqual({
        hasExcludedGrounds: 'YES',
        excludedGrounds: ['ANTI_SOCIAL'],
      });
      expect(claim.rentDetails_CurrentRent).toBeUndefined();
    });

    it('keeps an excluded tenancy’s reason for each ground still chosen, or its reason for having none', () => {
      const excluded = (grounds: Parameters<typeof withGrounds>[1]) =>
        groundsOf(
          normaliseClaim(withGrounds({ tenancy_PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY' }, grounds))
        );
      expect(
        excluded({
          hasExcludedGrounds: 'YES',
          excludedGrounds: ['RENT_ARREARS', 'ANTI_SOCIAL'],
          excludedGroundReasons: [REASON('ANTI_SOCIAL'), REASON('ABSOLUTE_GROUNDS')],
        })
      ).toEqual({
        hasExcludedGrounds: 'YES',
        excludedGrounds: ['RENT_ARREARS', 'ANTI_SOCIAL'],
        excludedGroundReasons: [REASON('ANTI_SOCIAL')],
      });
      expect(
        excluded({
          hasExcludedGrounds: 'NO',
          excludedGrounds: ['ANTI_SOCIAL'],
          excludedGroundReasons: [REASON('ANTI_SOCIAL')],
          excludedReason: 'Lodger',
        })
      ).toEqual({ hasExcludedGrounds: 'NO', excludedReason: 'Lodger' });
    });

    it('drops the excluded grounds on a No, and every excluded answer once the tenancy is not excluded', () => {
      expect(
        groundsOf(
          normaliseClaim(
            withGrounds(
              { tenancy_PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY' },
              { hasExcludedGrounds: 'NO', excludedGrounds: ['RENT_ARREARS'], excludedReason: 'Lodger' }
            )
          )
        )
      ).toEqual({ hasExcludedGrounds: 'NO', excludedReason: 'Lodger' });
      expect(
        groundsOf(
          normaliseClaim(
            withGrounds(
              { tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY' },
              { hasExcludedGrounds: 'YES', excludedGrounds: ['ANTI_SOCIAL'], excludedReason: 'Lodger' }
            )
          )
        )
      ).toEqual({});
    });

    it('keeps the rent arrears answers of an excluded tenancy only while Rent arrears is a ground', () => {
      const excluded = (excludedGrounds: ('RENT_ARREARS' | 'ANTI_SOCIAL')[]): CitizenPossessionClaim =>
        withGrounds(
          { tenancy_PrivateLandlordTypeOfTenancyLicence: 'EXCLUDED_TENANCY', rentDetails_CurrentRent: '100000' },
          { hasExcludedGrounds: 'YES', excludedGrounds }
        );
      expect(normaliseClaim(excluded(['RENT_ARREARS', 'ANTI_SOCIAL'])).rentDetails_CurrentRent).toBe('100000');
      expect(normaliseClaim(excluded(['ANTI_SOCIAL'])).rentDetails_CurrentRent).toBeUndefined();
    });

    it('drops the regulated grounds’ answers that are not asked, and whether rent is owed without Ground 1', () => {
      const regulated = (regulatedGrounds: ('REGULATED_GROUND_1' | 'REGULATED_GROUND_13')[]): CitizenPossessionClaim =>
        withGrounds(
          { tenancy_PrivateLandlordTypeOfTenancyLicence: 'REGULATED_TENANCY', rentDetails_CurrentRent: '100000' },
          {
            regulatedGrounds,
            hasRentArrearsGrounds: 'YES',
            rentArrearsGrounds: ['GROUND_8'],
            hasOtherGrounds: 'YES',
            otherGrounds: ['GROUND_6', 'OTHER'],
            groundReasons: [REASON('GROUND_6')],
          }
        );
      const withGround1 = normaliseClaim(regulated(['REGULATED_GROUND_1']));
      expect(groundsOf(withGround1)).toEqual({
        regulatedGrounds: ['REGULATED_GROUND_1'],
        hasRentArrearsGrounds: 'YES',
        otherGrounds: ['OTHER'],
      });
      expect(withGround1.rentDetails_CurrentRent).toBe('100000');
      const without = normaliseClaim(regulated(['REGULATED_GROUND_13']));
      expect(groundsOf(without)).toEqual({ regulatedGrounds: ['REGULATED_GROUND_13'], otherGrounds: ['OTHER'] });
      expect(without.rentDetails_CurrentRent).toBeUndefined();
    });

    it('keeps only the Other tenancy’s grounds, and the reasons of the grounds still asked one', () => {
      const claim = normaliseClaim(
        withGrounds(
          { tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER', rentDetails_CurrentRent: '100000' },
          {
            hasRentArrearsGrounds: 'YES',
            otherGrounds: ['GROUND_6'],
            groundReasons: [REASON('GROUND_6')],
            otherTenancyGrounds: ['RENT_ARREARS', 'ANTI_SOCIAL'],
            otherTenancyGroundReasons: [REASON('ANTI_SOCIAL'), REASON('ABSOLUTE_GROUNDS'), REASON('RENT_ARREARS')],
          }
        )
      );
      expect(groundsOf(claim)).toEqual({
        otherTenancyGrounds: ['RENT_ARREARS', 'ANTI_SOCIAL'],
        otherTenancyGroundReasons: [REASON('ANTI_SOCIAL')],
      });
      expect(claim.rentDetails_CurrentRent).toBe('100000');
      expect(
        normaliseClaim(
          withGrounds(
            { tenancy_PrivateLandlordTypeOfTenancyLicence: 'OTHER', rentDetails_CurrentRent: '100000' },
            { otherTenancyGrounds: ['ANTI_SOCIAL'] }
          )
        ).rentDetails_CurrentRent
      ).toBeUndefined();
    });

    it('drops the Other tenancy’s and the regulated tenancy’s grounds from any other tenancy', () => {
      expect(
        groundsOf(
          normaliseClaim(
            withGrounds(
              { tenancy_PrivateLandlordTypeOfTenancyLicence: 'ASSURED_TENANCY' },
              {
                hasRentArrearsGrounds: 'NO',
                otherTenancyGrounds: ['ANTI_SOCIAL'],
                otherTenancyGroundReasons: [REASON('ANTI_SOCIAL')],
                regulatedGrounds: ['REGULATED_GROUND_1'],
                regulatedGroundReasons: [REASON('REGULATED_GROUND_1')],
              }
            )
          )
        )
      ).toEqual({ hasRentArrearsGrounds: 'NO' });
    });
  });
});

describe('restoreUnreadable', () => {
  it('puts back a saved answer the page could not read, and takes every answer it could', () => {
    expect(
      restoreUnreadable(
        { rentDetails_CurrentRent: '100000', rentArrears_Total: '5000', claimant: { firstName: 'Billy' } },
        { rentDetails_CurrentRent: UNREADABLE, rentArrears_Total: '6000', claimant: { firstName: 'Bill' } }
      )
    ).toEqual({ rentDetails_CurrentRent: '100000', rentArrears_Total: '6000', claimant: { firstName: 'Bill' } });
  });

  it('leaves an answer the claimant cleared cleared', () => {
    expect(
      restoreUnreadable(
        { rentArrears_RecoveryAttemptDetails: 'Letters' },
        { rentArrears_RecoveryAttemptDetails: undefined }
      )
    ).toEqual({ rentArrears_RecoveryAttemptDetails: undefined });
  });

  it('drops an unreadable answer that had nothing saved', () => {
    expect(restoreUnreadable({}, { notice_PostedDate: UNREADABLE })).toEqual({
      notice_PostedDate: undefined,
    });
  });

  it('restores field by field inside the edited collection item, matched by id, by ground, or else by position', () => {
    const saved = withGrounds(
      {
        defendants: [
          { id: 'a', value: { firstName: 'Ann' } },
          { id: 'b', value: { firstName: 'Bob', lastName: 'Smith' } },
        ],
        rentStatement: { rentHistoryTable: [{ value: { datePaid: '2026-06-05', amountPaid: '100' } }] },
      },
      { groundReasons: [{ value: { ground: 'GROUND_2', reason: 'Mortgage' } }] }
    );
    const updated = withGrounds(
      {
        defendants: [
          { id: 'b', value: { firstName: 'Robert', lastName: UNREADABLE } },
          { id: 'a', value: { firstName: 'Ann' } },
        ],
        rentStatement: { rentHistoryTable: [{ value: { datePaid: UNREADABLE, amountPaid: '200' } }] },
      },
      {
        groundReasons: [{ value: { ground: 'GROUND_1' } }, { value: { ground: 'GROUND_2', reason: UNREADABLE } }],
      }
    );
    expect(restoreUnreadable(saved, updated)).toEqual(
      withGrounds(
        {
          defendants: [
            { id: 'b', value: { firstName: 'Robert', lastName: 'Smith' } },
            { id: 'a', value: { firstName: 'Ann' } },
          ],
          rentStatement: { rentHistoryTable: [{ value: { datePaid: '2026-06-05', amountPaid: '200' } }] },
        },
        {
          groundReasons: [{ value: { ground: 'GROUND_1' } }, { value: { ground: 'GROUND_2', reason: 'Mortgage' } }],
        }
      )
    );
  });

  it('takes a changed list of choices whole', () => {
    expect(
      restoreUnreadable(withGrounds({}, { otherGrounds: ['GROUND_1'] }), withGrounds({}, { otherGrounds: [] }))
    ).toEqual(withGrounds({}, { otherGrounds: [] }));
  });
});

describe('answeredClaim', () => {
  const answered = (body: Record<string, unknown>, apply: (claim: CitizenPossessionClaim) => void) => {
    const req = request();
    req.body = body;
    req.res!.locals.validatedCase = new CcdCaseModel({
      id: CASE,
      data: { citizenPossessionClaim: { draftVersion: 4, claimant: { firstName: 'Billy', lastName: 'Wright' } } },
    });
    return answeredClaim(req, apply);
  };

  it('keeps a saved answer when the one given cannot be read', () => {
    expect(
      answered({ action: 'saveForLater' }, claim => {
        claim.claimant = { firstName: UNREADABLE, lastName: 'Wrighte' };
      }).claimant
    ).toEqual({ firstName: 'Billy', lastName: 'Wrighte' });
  });

  it('takes the version the page was showing over the one the request loaded', () => {
    expect(answered({ draftVersion: '3' }, () => undefined).draftVersion).toBe(3);
    expect(answered({}, () => undefined).draftVersion).toBe(4);
    expect(answered({ draftVersion: 'x' }, () => undefined).draftVersion).toBe(4);
  });
});

describe('saveClaimDraft', () => {
  beforeEach(() => jest.resetAllMocks());

  it('saves the whole claim through the draft page and keeps the request’s case up to date', async () => {
    service.updateDraft.mockResolvedValue({
      id: CASE,
      data: { citizenPossessionClaim: { claimant: { firstName: 'Billy' }, draftVersion: 2 } },
    });
    const req = request();

    await saveClaimDraft(req, { claimant: { firstName: 'Billy' } });

    expect(service.updateDraft).toHaveBeenCalledWith(
      { id: 'citizenMakePossessionClaim', pageId: 'citizenMakePossessionClaimDraftSavePage' },
      'token',
      CASE,
      { citizenPossessionClaim: { claimant: { firstName: 'Billy' } } }
    );
    expect(req.res?.locals.validatedCase?.data).toEqual({
      propertyAddress: { AddressLine1: '1' },
      citizenPossessionClaim: { claimant: { firstName: 'Billy' }, draftVersion: 2 },
    });
  });

  it('tells pcs-api a save made with Save for later was one, without keeping it on the claim', async () => {
    service.updateDraft.mockResolvedValue({
      id: CASE,
      data: { citizenPossessionClaim: { claimant: { firstName: 'Billy' }, draftVersion: 2 } },
    });
    const req = request();
    req.body = { action: 'saveForLater' };

    await saveClaimDraft(req, { claimant: { firstName: 'Billy' } });

    expect(service.updateDraft).toHaveBeenCalledWith(expect.anything(), 'token', CASE, {
      citizenPossessionClaim: { claimant: { firstName: 'Billy' }, saveForLater: 'YES' },
    });
    expect(req.res?.locals.validatedCase?.data?.citizenPossessionClaim).toEqual({
      claimant: { firstName: 'Billy' },
      draftVersion: 2,
    });
  });

  it('does not say a Save and continue was a Save for later, even from a claim that says so', async () => {
    service.updateDraft.mockResolvedValue({ id: CASE, data: { citizenPossessionClaim: {} } });
    const req = request();
    req.body = { action: 'continue' };

    await saveClaimDraft(req, { claimant: { firstName: 'Billy' }, saveForLater: 'YES' });

    expect(service.updateDraft).toHaveBeenCalledWith(expect.anything(), 'token', CASE, {
      citizenPossessionClaim: { claimant: { firstName: 'Billy' } },
    });
  });

  it('takes a repeat of a Save for later that already went through as done', async () => {
    service.updateDraft.mockRejectedValue(new CallbackRejectedError(['DRAFT_CHANGED'], 422));
    service.getCaseByIdForEvent.mockResolvedValue({
      id: CASE,
      data: { citizenPossessionClaim: { draftVersion: 5, claimant: { firstName: 'Billy' } } },
    });
    const req = request();
    req.body = { action: 'saveForLater' };

    await expect(saveClaimDraft(req, { draftVersion: 4, claimant: { firstName: 'Billy' } })).resolves.toBeUndefined();
  });

  it('takes a repeat of a save that already went through as done', async () => {
    service.updateDraft.mockRejectedValue(new CallbackRejectedError(['DRAFT_CHANGED'], 422));
    service.getCaseByIdForEvent.mockResolvedValue({
      id: CASE,
      data: { citizenPossessionClaim: { draftVersion: 5, claimant: { firstName: 'Billy' } } },
    });
    const req = request();
    await saveClaimDraft(req, { draftVersion: 4, claimant: { firstName: 'Billy' } });
    expect(service.getCaseByIdForEvent).toHaveBeenCalledWith('token', CASE, 'citizenMakePossessionClaim');
    expect(req.res?.locals.validatedCase?.data?.citizenPossessionClaim?.draftVersion).toBe(5);
  });

  it('takes a double click on a page with a controlling answer as done, though normalising drops leftover answers', async () => {
    const before: CitizenPossessionClaim = {
      draftVersion: 4,
      claimant: { clientClaimantType: 'INDIVIDUAL', firstName: 'A', lastName: 'B' },
    };
    service.updateDraft.mockRejectedValue(new CallbackRejectedError(['DRAFT_CHANGED'], 422));
    service.getCaseByIdForEvent.mockResolvedValue({
      id: CASE,
      data: { citizenPossessionClaim: { draftVersion: 5, claimant: { clientClaimantType: 'ORGANISATION' } } },
    });
    await expect(
      saveClaimDraft(request(before), {
        ...before,
        claimant: { clientClaimantType: 'ORGANISATION', firstName: 'A', lastName: 'B' },
      } as never)
    ).resolves.toBeUndefined();
  });

  it('still refuses a name the page gave for an individual once another tab made the claimant a company', async () => {
    const stored: CitizenPossessionClaim = { draftVersion: 5, claimant: { clientClaimantType: 'ORGANISATION' } };
    service.updateDraft.mockRejectedValue(new CallbackRejectedError(['DRAFT_CHANGED'], 422));
    service.getCaseByIdForEvent.mockResolvedValue({ id: CASE, data: { citizenPossessionClaim: stored } });
    await expect(
      saveClaimDraft(request(stored), {
        ...stored,
        claimant: { clientClaimantType: 'ORGANISATION', firstName: 'Z', lastName: 'Y' },
      } as never)
    ).rejects.toMatchObject({ reasons: ['DRAFT_CHANGED'] });
  });

  it('takes the repeat as done when pcs-api returns the chosen grounds in another order', async () => {
    service.updateDraft.mockRejectedValue(new CallbackRejectedError(['DRAFT_CHANGED'], 422));
    service.getCaseByIdForEvent.mockResolvedValue({
      id: CASE,
      data: { citizenPossessionClaim: withGrounds({ draftVersion: 5 }, { otherGrounds: ['GROUND_14', 'GROUND_1A'] }) },
    });
    await expect(
      saveClaimDraft(request(), withGrounds({ draftVersion: 4 }, { otherGrounds: ['GROUND_1A', 'GROUND_14'] }))
    ).resolves.toBeUndefined();
  });

  it('refuses a save after another tab saved different answers', async () => {
    service.updateDraft.mockRejectedValue(new CallbackRejectedError(['DRAFT_CHANGED'], 422));
    service.getCaseByIdForEvent.mockResolvedValue({
      id: CASE,
      data: { citizenPossessionClaim: { draftVersion: 5, claimant: { firstName: 'Other tab' } } },
    });
    await expect(
      saveClaimDraft(request(), { draftVersion: 4, claimant: { firstName: 'This tab' } })
    ).rejects.toMatchObject({
      reasons: ['DRAFT_CHANGED'],
      storedClaim: { draftVersion: 5, claimant: { firstName: 'Other tab' } },
    });
  });

  it('passes on any other failure without reading the claim again', async () => {
    service.updateDraft.mockRejectedValue(new CallbackRejectedError(['CASE_ACCESS_DENIED'], 422));
    await expect(saveClaimDraft(request(), {})).rejects.toMatchObject({ reasons: ['CASE_ACCESS_DENIED'] });
    expect(service.getCaseByIdForEvent).not.toHaveBeenCalled();
  });

  it('refuses a save whose answers the claim saved by another tab drops, though what is left matches (HDPI-10424)', async () => {
    service.updateDraft.mockRejectedValue(new CallbackRejectedError(['DRAFT_CHANGED'], 422));
    const companyClaim = { claimant: { individualOrOrganisation: 'ORGANISATION', organisationName: 'Acme' } } as const;
    service.getCaseByIdForEvent.mockResolvedValue({
      id: CASE,
      data: { citizenPossessionClaim: { draftVersion: 5, ...companyClaim } },
    });
    await expect(
      saveClaimDraft(request(), {
        draftVersion: 4,
        claimant: { ...companyClaim.claimant, firstName: 'Joanna', lastName: 'Smith' },
      })
    ).rejects.toMatchObject({ reasons: ['DRAFT_CHANGED'] });
  });

  it('normalises the claim once', async () => {
    service.updateDraft.mockResolvedValue({ id: CASE, data: {} });
    await saveClaimDraft(request(), { claimant: { clientClaimantType: 'ORGANISATION', firstName: 'A' } });
    expect(service.updateDraft).toHaveBeenLastCalledWith(expect.anything(), 'token', CASE, {
      citizenPossessionClaim: { claimant: { clientClaimantType: 'ORGANISATION' } },
    });
  });

  it('refuses to save without a case', async () => {
    const req = request();
    delete req.res!.locals.validatedCase;
    await expect(saveClaimDraft(req, {})).rejects.toThrow('Cannot save the claim');
  });

  it('keeps the saved confirmations rather than the claim’s own', async () => {
    service.updateDraft.mockResolvedValue({ id: CASE, data: {} });
    const req = request();
    req.res!.locals.validatedCase!.data.citizenPossessionClaim = { confirmedSections: ['claimant-cya'] };
    await saveClaimDraft(req, { confirmedSections: ['claimant-cya', 'defendant-cya'] });
    expect(service.updateDraft).toHaveBeenLastCalledWith(expect.anything(), 'token', CASE, {
      citizenPossessionClaim: { confirmedSections: ['claimant-cya'] },
    });
  });

  it('saves the confirmations it is given once each, and none when there are none', async () => {
    service.updateDraft.mockResolvedValue({ id: CASE, data: {} });
    await saveClaimDraft(request(), {}, ['notice-cya', 'notice-cya']);
    expect(service.updateDraft.mock.lastCall?.[3]).toEqual({
      citizenPossessionClaim: { confirmedSections: ['notice-cya'] },
    });
    await saveClaimDraft(request(), { confirmedSections: ['notice-cya'] }, []);
    expect(service.updateDraft.mock.lastCall?.[3].citizenPossessionClaim).not.toHaveProperty(
      'confirmedSections',
      expect.anything()
    );
  });
});

describe('answersChanged', () => {
  it('ignores confirmations, draft versions, the property address and the order of choices', () => {
    expect(
      answersChanged(
        { draftVersion: 1, confirmedSections: ['claimant-cya'], propertyAddress: { AddressLine1: '1' } },
        { draftVersion: 2 }
      )
    ).toBe(false);
    expect(
      answersChanged(
        withGrounds({}, { otherGrounds: ['GROUND_14', 'GROUND_1A'] }),
        withGrounds({}, { otherGrounds: ['GROUND_1A', 'GROUND_14'] })
      )
    ).toBe(false);
  });

  it('compares the answers as they would be saved', () => {
    expect(
      answersChanged(
        { claimant: { clientClaimantType: 'ORGANISATION' } },
        { claimant: { clientClaimantType: 'ORGANISATION', firstName: 'Gone' } }
      )
    ).toBe(false);
    expect(
      answersChanged(
        { claimant: { clientClaimantType: 'INDIVIDUAL', firstName: 'A' } },
        { claimant: { clientClaimantType: 'INDIVIDUAL', firstName: 'A', organisationName: 'Gone Ltd' } }
      )
    ).toBe(false);
    expect(answersChanged({ claimant: { firstName: 'A' } }, { claimant: { firstName: 'B' } })).toBe(true);
  });
});

describe('submitClaim', () => {
  beforeEach(() => {
    service.updateDraft.mockResolvedValue({ id: CASE, data: { citizenPossessionClaim: { draftVersion: 8 } } });
    service.startCaseEvent.mockResolvedValue({ id: CASE, data: {}, eventToken: 'event-token' });
  });

  it('saves the last answers as the draft, then submits the event, which submits the saved draft', async () => {
    service.submitCaseEvent.mockResolvedValue({
      id: CASE,
      data: {},
      after_submit_callback_response: {
        confirmation_body: JSON.stringify({ serviceRequestReference: 'SR-1', feeAmount: '40400' }),
      },
    });

    await expect(
      submitClaim(request(), { draftVersion: 7, statementOfTruth: { agreementClaimant: ['BELIEVE_TRUE'] } })
    ).resolves.toEqual({
      paymentRequired: true,
      fee: { serviceRequestReference: 'SR-1', feeAmount: '40400' },
    });
    expect(service.updateDraft).toHaveBeenCalledWith(expect.anything(), 'token', CASE, {
      citizenPossessionClaim: { draftVersion: 7, statementOfTruth: { agreementClaimant: ['BELIEVE_TRUE'] } },
    });
    expect(service.updateDraft.mock.invocationCallOrder[0]).toBeLessThan(
      service.submitCaseEvent.mock.invocationCallOrder[0]
    );
    expect(service.submitCaseEvent).toHaveBeenCalledWith('token', CASE, 'citizenMakePossessionClaim', 'event-token', {
      citizenPossessionClaim: { draftVersion: 8 },
    });
  });

  it('passes on a refusal because the draft changed elsewhere', async () => {
    service.submitCaseEvent.mockRejectedValue(new CallbackRejectedError(['DRAFT_CHANGED'], 422));
    await expect(submitClaim(request(), {})).rejects.toMatchObject({ reasons: ['DRAFT_CHANGED'] });
  });

  it('still asks for payment, without a fee, when the confirmation cannot be read', async () => {
    service.submitCaseEvent.mockResolvedValue({
      id: CASE,
      data: {},
      after_submit_callback_response: { confirmation_body: 'not json' },
    });
    await expect(submitClaim(request(), {})).resolves.toEqual({ paymentRequired: true });
  });

  it('gives no fee when Help with Fees covers it', async () => {
    service.submitCaseEvent.mockResolvedValue({
      id: CASE,
      data: {},
      after_submit_callback_response: { confirmation_body: JSON.stringify({ paymentRequired: false }) },
    });
    await expect(submitClaim(request(), {})).resolves.toEqual({ paymentRequired: false });
  });

  it('still asks for payment when the answer shows no fee, without saying none is needed', async () => {
    service.submitCaseEvent.mockResolvedValue({ id: CASE, data: {} });
    await expect(submitClaim(request(), {})).resolves.toEqual({ paymentRequired: true });
  });

  it('refuses to submit without a signed-in user', async () => {
    const req = request();
    delete (req.session as { user?: unknown }).user;
    await expect(submitClaim(req, {})).rejects.toThrow('Cannot submit the claim');
  });
});
