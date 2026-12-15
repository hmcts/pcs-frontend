import { buildFooterModel, buildHeaderModel } from '@hmcts-cft/cft-ui-component-lib';
import { type DocWeaveSnapshot, InvalidSnapshotError, parseSnapshot } from '@hmcts-cft/docweave';
import config from 'config';
import type { NextFunction, Request, Response } from 'express';

import { CallbackRejectedError, HTTPError } from '../HttpError';
import { linkSignOutToLogout } from '../middleware';
import { getUserRoles } from '../steps/utils';

import { formatCaseReferenceForDisplay } from './caseReference';

import { formatAddress } from '@utils/makeOrderFormat';
import type { MakeOrderType } from '@utils/makeOrderValidation';
import { buildManageCaseDetailsRedirect } from '@utils/manageCaseRedirect';

export type FormData = Record<string, unknown>;

export interface OrderParty {
  id: string;
  name: string;
}

/** The case an order is made on, as pcs-api sends it to the judge making it and the caseworker reviewing it. */
/**
 * An order made at one of the case's hearings: sent for review, returned to its judge or issued, as its latest step
 * left it, with its document's id once issued.
 */
export interface MadeOrder {
  id: string;
  orderType?: string | null;
  state: 'SUBMITTED_FOR_REVIEW' | 'RETURNED_TO_JUDGE' | 'ISSUED';
  on: string;
  documentId?: string | null;
}

export interface OrderCaseContext {
  caseReference: number;
  propertyAddress?: Record<string, string | undefined>;
  /** The case name as pcs-api gives it, such as "Example Housing vs Alex Example and Others". */
  caseName: string;
  claimants: OrderParty[];
  defendants: OrderParty[];
  /** The parties, by id, whose counterclaims are open; none when the case has none. */
  counterclaimants: string[];
  /** The case's open applications, any of which the order can decide, oldest first. */
  applications: OrderApplication[];
  /** The draft orders the parties have filed, newest first; none from a pcs-api that does not send them. */
  drafts?: OrderDraft[];
  /** The case bundle, every document on the case in one PDF, for a judge once one has been made. */
  caseBundle?: OrderCaseBundle | null;
  /**
   * The case's hearings that have not been cancelled, earliest first, which a judge can make the order at, each with
   * the orders already made at it, earliest first.
   */
  hearings: { id: number; date: string; orders?: MadeOrder[] }[];
  /** The court managing the case, as an order names where the judge sits. */
  court: string;
  /**
   * Whether an order issued now goes to the Welsh Language Unit to be translated, not to the parties, because the case
   * needs Welsh; absent from a pcs-api that does not say.
   */
  referToWelshLanguageUnit?: boolean;
}

export interface OrderCaseBundle {
  id: string;
  fileName: string;
  updatedAt?: string | null;
}

/** A general application as the judge deciding it reads it, with what court staff said when they referred it. */
export interface OrderApplication {
  id: string;
  /** An application to suspend enforcement, which an order can suspend on conditions. */
  enforcementSuspension: boolean;
  /** An application to adjourn a hearing, which an order can adjourn. */
  adjournment: boolean;
  /** Whether an issued order has listed it for a hearing, where it is still to be decided. */
  listed: boolean;
  reference: string;
  type: string;
  somethingElseDetails?: string | null;
  /** The party who made it, one of the claimants or defendants, by id, and their name. */
  applicantPartyId: string;
  applicant: string;
  submittedOn: string;
  within14Days?: 'YES' | 'NO' | null;
  otherPartiesAgreed?: 'YES' | 'NO' | null;
  withoutNotice?: 'YES' | 'NO' | null;
  withoutNoticeReason?: string | null;
  whatOrderWanted?: string | null;
  /** The applicant's draft order as rich text (HTML), cleaned by pcs-api when stored. */
  draftOrderWording?: string | null;
  documents: { id: string; fileName: string }[];
}

/** A draft order a party filed: the order they propose, as rich text (HTML) cleaned by pcs-api when stored. */
export interface OrderDraft {
  id: string;
  /** Who filed it, one of the claimants or defendants, by id, and their name. */
  partyId: string;
  party: string;
  /** When it was filed (ISO instant). */
  submittedAt: string;
  wording: string;
}

/** A judicial note on the case, with the hearing it was made at, if any. */
export interface JudicialNote {
  by: string;
  createdOn: string;
  hearingDate?: string | null;
  note: string;
}

/**
 * The hearing an order is made for. Its facts are this hearing's if they were recorded, otherwise the latest
 * earlier hearing's, otherwise the claim's, which no judge recorded. The version goes back with the judge's
 * facts, so pcs-api can refuse them if another judge has since recorded this hearing's.
 */
export interface OrderHearing {
  id: number;
  date: string;
  inWales?: boolean;
  version?: number | null;
  caseFacts?: Record<string, unknown>;
  recorded?: { by: string; on: string } | null;
  note?: string | null;
  earlierNotes: JudicialNote[];
}

/**
 * What an order event sends when it starts: the order, and the case it is made on. The make order event
 * sends the judge their one draft on the case, if they have one, or the order a caseworker returned to them with its
 * query; the confirm order review event sends the caseworker the order awaiting review.
 */
export interface OrderStart {
  order: {
    id?: string;
    version: number;
    /** Where the order is; none until it is first saved. Only a draft can be discarded. */
    state?: 'DRAFT' | 'SUBMITTED_FOR_REVIEW' | 'RETURNED_TO_JUDGE' | 'ISSUED' | 'DISCARDED' | null;
    orderType?: MakeOrderType;
    formData: FormData;
    docweaveSnapshot?: DocWeaveSnapshot | null;
    queryFromCaseworker?: string | null;
    /** The day an order sent for review is made (ISO), which its wording names; none while the judge makes it. */
    madeOn?: string | null;
  };
  caseContext: OrderCaseContext;
  /**
   * The hearing the order is made for, if it is made for one. The caseworker's review is sent only which hearing it
   * is, without its facts and notes, which are the judge's to record.
   */
  hearing?: OrderHearing | null;
  /**
   * The case's other hearings a judge can choose to make the order at instead, each with its facts and notes as they
   * would start an order for it. Court staff reviewing an order choose no hearing, so are sent none.
   */
  otherHearings: OrderHearing[];
  /** The application the judge's task asked them to decide, which the order must decide. */
  taskGenAppId?: string | null;
  /**
   * The judge the order is made by, as it names them: the judge making it, or the one who made the order under review.
   */
  judge: string;
  /** The coming year's England and Wales bank holidays, as ISO days, which a date to apply by moves off. */
  bankHolidays: string[];
}

export interface OrderConfirmationHeader {
  caseReference: string;
  propertyAddress: string;
  caseName: string;
}

/** The case as a confirmation panel shows it: its number, property, and case name. */
export function confirmationHeader(caseReference: string, caseContext: OrderCaseContext): OrderConfirmationHeader {
  return {
    caseReference: formatCaseReferenceForDisplay(caseReference),
    propertyAddress: formatAddress(caseContext.propertyAddress),
    caseName: caseContext.caseName,
  };
}

/** The case as the top of an order page shows it. */
export function caseHeader(caseContext: OrderCaseContext): Record<string, string> {
  return {
    caseReferenceDisplay: formatCaseReferenceForDisplay(String(caseContext.caseReference)),
    propertyAddressDisplay: formatAddress(caseContext.propertyAddress),
    caseName: caseContext.caseName,
  };
}

/**
 * XUI's header as it shows it to the user. XUI adds a user's role assignments, such as judge, to their
 * IDAM roles to choose the header; pass the role assignment the page's CCD event is limited to.
 */
export function xuiHeaderModel(req: Request, roleAssignments: string[] = []): ReturnType<typeof buildHeaderModel> {
  const roles = [...getUserRoles(req), ...roleAssignments];
  const headerModel = buildHeaderModel({ xuiBaseUrl: config.get('xui.uri'), user: { roles } });
  headerModel.assetsPath = '/assets/ui-component-lib';
  linkSignOutToLogout(headerModel);
  return headerModel;
}

export function manageCaseDetailsUrl(caseReference: string): string {
  const url = buildManageCaseDetailsRedirect(config.get('redirects.manageCaseReturnURL'), caseReference);
  if (!url) {
    throw new HTTPError('The Manage Case return URL is not configured', 500);
  }
  return url;
}

/**
 * Answers an order event that was refused. pcs-api refuses one with its reasons, which the page answers
 * if it can; otherwise the error handler logs them and shows a generic error. CCD decides who may use
 * an order event from their role assignments: anyone else is not given the event's payload or allowed
 * to submit it, and is shown the page does not exist.
 */
export function refusedOrderEvent(
  res: Response,
  next: NextFunction,
  error: unknown,
  rejected: (error: CallbackRejectedError) => void = next
): void {
  if (error instanceof CallbackRejectedError) {
    return rejected(error);
  }
  if (error instanceof HTTPError && (error.status === 403 || error.status === 404)) {
    return void res.status(404).send('Not Found');
  }
  next(error);
}

/** Shows the user why pcs-api would not start an order event, in XUI's page, with the way back to the case. */
export function refusalPage(req: Request, res: Response, roleAssignments: string[] = []) {
  return (error: CallbackRejectedError): void =>
    res.status(error.status).render('order-refused', {
      headerModel: xuiHeaderModel(req, roleAssignments),
      footerModel: buildFooterModel(),
      reasons: error.reasons,
      closeUrl: manageCaseDetailsUrl(req.params.caseReference as string),
    });
}

/** The order's document as a page posted it: none, or a snapshot Docweave accepts. Anything else is a bad request. */
export function postedSnapshot(json: string | undefined): DocWeaveSnapshot | null {
  try {
    return json ? parseSnapshot(json) : null;
  } catch (error) {
    throw error instanceof InvalidSnapshotError ? new HTTPError(error.message, 400) : error;
  }
}

/** Decode the form's base64url document before the existing snapshot validation. */
export function decodeOrderDocument(value: unknown): string {
  if (value === undefined || value === '') {
    return '';
  }
  try {
    if (typeof value !== 'string') {
      throw new Error('Expected a single document');
    }
    const bytes = Buffer.from(value, 'base64url');
    if (bytes.toString('base64url') !== value) {
      throw new Error('Invalid base64url');
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new HTTPError('Invalid order document encoding', 400);
  }
}
