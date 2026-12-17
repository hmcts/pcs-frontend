import { buildHeaderModel } from '@hmcts-cft/cft-ui-component-lib';
import config from 'config';
import type { NextFunction, Request, Response } from 'express';
import { DateTime } from 'luxon';

import { CallbackRejectedError, HTTPError } from '../HttpError';
import { linkSignOutToLogout } from '../middleware/xuiUserHeaders';
import { getUserRoles } from '../steps/utils';

import { Logger } from '@modules/logger';
import { CcdCaseAddress } from '@services/ccdCase.interface';
import { buildManageCaseDetailsRedirect } from '@utils/manageCaseRedirect';

const logger = Logger.getLogger('xuiUtils');

export interface ValidationIssue {
  id: string;
  message: string;
}

export interface ErrorSummary {
  titleText: string;
  errorList: {
    text: string;
    href: string;
  }[];
}

export function mapXuiValidation(issues: ValidationIssue[]): Record<string, { text: string }> {
  return Object.fromEntries(issues.map(issue => [issue.id, { text: issue.message }]));
}

export function errorSummary(issues: ValidationIssue[]): ErrorSummary | undefined {
  return issues.length
    ? {
        titleText: 'There is a problem',
        errorList: issues.map(issue => ({ text: issue.message, href: `#${issue.id}` })),
      }
    : undefined;
}

/**
 * Answers an event that was refused. pcs-api refuses one with its reasons, which the page answers
 * if it can; otherwise the error handler logs them and shows a generic error. CCD decides who may use
 * an event from their role assignments: anyone else is not given the event's payload or allowed
 * to submit it, and is shown the page does not exist.
 */
export function refusedXuiEvent(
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

export function manageCaseDetailsUrl(caseReference: string): string {
  const url = buildManageCaseDetailsRedirect(config.get('redirects.manageCaseReturnURL'), caseReference);
  if (!url) {
    throw new HTTPError('The Manage Case return URL is not configured', 500);
  }
  return url;
}

/**
 * Formats date time in XUI format
 * @param dateTime user input in UK time
 */
export function formatDateTime(dateTime: string | undefined): string {
  const parsed = dateTime ? DateTime.fromISO(dateTime, { zone: 'Europe/London' }) : undefined;
  return parsed?.isValid ? parsed.setLocale('en-US').toFormat('d MMM yyyy, h:mm a') : '';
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

/**
 * The property address as the case title at the top of a decentralised event shows it. Matches the
 * case title pcs-api builds for Manage Case: every address line, town, county and postcode, without the country.
 */
export function formatCaseTitleAddress(addr: CcdCaseAddress | undefined): string | undefined {
  if (!addr) {
    return undefined;
  }
  return [addr.AddressLine1, addr.AddressLine2, addr.AddressLine3, addr.PostTown, addr.County, addr.PostCode]
    .filter(Boolean)
    .join(', ');
}

export function formatConfirmationPanelAddress(addr: CcdCaseAddress | undefined): string | undefined {
  if (!addr) {
    return undefined;
  }
  return [addr.AddressLine1, addr.PostTown, addr.PostCode].filter(Boolean).join(', ');
}

/**
 * Builds the URL to be used in the Cancel link for decentralised events that
 * are using the step based journeys.
 * The request URL has a `cancel` query parameter appended to it, which
 * will be detected and handled in the xuiEventCancelMiddleware
 * @param req The current request
 */
export function getStepCancelUrl(req: Request): string | null {
  const fullUrl = `${req.protocol}://${req.host}${req.originalUrl}`;
  const url = URL.parse(fullUrl);

  if (!url) {
    logger.warn(`Unable to parse request URL ${fullUrl}`);
    return null;
  }

  url.searchParams.set('cancel', 'true');
  return `${url.pathname}${url.search}`;
}
