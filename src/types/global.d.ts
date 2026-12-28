import { type Session, type SessionData } from 'express-session';
import { type UserInfoResponse } from 'openid-client';
import { type Redis } from 'ioredis';
import { type Environment } from 'nunjucks';
import { type CcdCase } from '@services/ccdCase.interface';
import { S2S } from '../main/modules/s2s';
import { OIDCModule } from '../main/modules/oidc';
import { type TFunction } from 'i18next';
import { type CcdCaseModel } from '@services/ccdCaseData.model';
import { type PaymentSessionState } from '@services/paymentSessionService';
import { type StepContext } from '../main/modules/steps/stepContext';
import { WarrantReturn } from '@utils/warrantReturn';

export interface UserInfoResponseWithToken extends UserInfoResponse {
  accessToken: string;
  idToken: string;
  refreshToken: string;
}

export interface ClientContextHeaders {
  selectedPartyId?: string;
  /** The order a caseworker chose to review, from the case's draft orders tab. */
  orderId?: string;
  /** The general application a judge's task asks them to decide. */
  genAppId?: string;
  /** The hearing a judge is making an order for, from the link they followed. */
  hearingId?: string;
}

interface CustomSessionData extends SessionData {
  codeVerifier?: string;
  nonce?: string;
  user?: UserInfoResponseWithToken;
  returnTo?: string;
  // Step form data keyed by journey name, then case reference (or 'default'), then step name.
  formData?: Record<string, Record<string, Record<string, any>>>;
  uploadedDocs?: Record<string, Record<string, unknown[]>>;
  returnToCya?: string;
  respondToClaimPostSubmitRedirect?: string;
  respondToClaimSubmitRejection?: string;
  // Where the citizen launched Your Support from, keyed by case reference (see yourSupportSection.ts).
  yourSupportReturnTo?: Record<string, 'dashboard' | 'task-list'>;
  ccdCase?: CcdCase;
  // Generated application ID for the make-an-application journey, keyed by case reference.
  applicationIds?: Record<string, string>;
  // The case an order was last sent for review on, keyed by case reference, for its confirmation page.
  ordersSentForReview?: Record<string, { caseReference: string; propertyAddress: string; caseName: string }>;
  orderReviews?: Record<string, import('../main/utils/orderReview').OrderReviewSession>;
  warrantReturn?: Record<string, WarrantReturn>;
  warrantReturnCaseDetails?: Record<string, { propertyAddressDisplay?: string; caseName?: string }>;
  // A scanned paper claim being reviewed, keyed by scan id: the form and the fields ticked as checked.
  paperClaimReview?: Record<
    string,
    { form: import('../main/utils/paperClaimReview/form').FormAnswers; checked: string[]; savedAt: number }
  >;
  // When each scan's reading page was first shown, to say when it is taking longer than usual.
  paperClaimReadingStartedAt?: Record<string, number>;
  warrantReturnConfirmation?: Record<string, Pick<WarrantReturn, 'returnType' | 'evictionOutcome' | 'returnName'>>;
  payment?: PaymentSessionState;
  // The date each private landlord claim's rent statement starts, which the claim has no field for, keyed by case reference.
  rentStatementPeriods?: Record<string, { statementStart: string }>;
  // Every card payment started for each private landlord claim's fee, oldest first, keyed by case reference, each with
  // the key its return URL names it by, when it was started, and the GOV.UK Pay internal reference it came back with,
  // which is what its status is looked up by.
  claimFeePayments?: Record<
    string,
    { paymentReference: string; returnKey?: string; startedAt?: number; internalReference?: string }[]
  >;
  // The private landlord claims pcs-api asked to be paid for when they were submitted, keyed by case reference.
  claimFeesRequired?: Record<string, boolean>;
  // The last card payment started for an application fee on each case, keyed by case reference.
  applicationFeePayments?: Record<string, string>;
  // The groups of the other grounds page "Others" was last ticked in, keyed by case reference.
  otherGroundsGroups?: Record<string, string[]>;
  destroy(callback: (err?: Error) => void): void;
  clientContext?: ClientContextHeaders;
}

declare module 'express-session' {
  interface SessionData extends CustomSessionData {}
}

declare module 'express' {
  interface Request {
    session: Session & CustomSessionData;
    language: string;
    res?: Response;
  }

  interface Response {
    locals: {
      validatedCase?: CcdCaseModel;
      t?: TFunction;
      lang?: string;
      step?: StepContext;
    } & Record<string, unknown>;
    csrfToken?: () => string;
  }

  interface Application {
    locals: {
      nunjucksEnv?: Environment;
      redisClient?: Redis;
      shutdown?: boolean;
      ENV?: string;
      s2s?: S2S;
      oidc?: OIDCModule;
    };
  }
}

export {};
