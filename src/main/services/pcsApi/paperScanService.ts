import config from 'config';

import { HTTPError } from '../../HttpError';

import { http } from '@modules/http';
import type {
  PaperClaimReviewRequest,
  PaperClaimReviewStart,
  PaperScanDocument,
  PaperScanState,
} from '@utils/paperClaimReview/types';
import { sanitiseUUID } from '@utils/uuid';

/** pcs-api refused a scan request, with the sentences it gave to show the caseworker. */
export class PaperScanRefusedError extends HTTPError {
  readonly errors: string[];

  constructor(errors: string[], status: number) {
    super(`pcs-api refused the paper scan request: ${errors.join('; ')}`, status);
    this.errors = errors;
  }
}

export type SaveAnswersResult = { valid: true } | { valid: false; errors: string[] };

/**
 * Lets every status but 401 through to be read. A 401 is left to the http module, which, as these calls carry the
 * caseworker's own Authorization header, rejects it as an expired sign-in so they sign in again; it only retries a
 * rotated S2S token for calls without one.
 */
const notUnauthorised = (status: number): boolean => status !== 401;

function paperScansUrl(scanId?: string): string {
  const base = `${config.get<string>('api.url')}/paper-scans`;
  if (scanId === undefined) {
    return base;
  }
  const safeScanId = sanitiseUUID(scanId);
  if (!safeScanId) {
    throw new HTTPError('Invalid scan id', 404);
  }
  return `${base}/${safeScanId}`;
}

function headers(accessToken: string): Record<string, string> {
  return { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
}

function errorsOf(data: unknown): string[] {
  const errors = (data as { errors?: unknown } | undefined)?.errors;
  return Array.isArray(errors) ? errors.filter((error): error is string => typeof error === 'string') : [];
}

function failure(status: number, data: unknown, context: string): HTTPError {
  if (status === 404) {
    return new HTTPError('Paper scan not found', 404);
  }
  const errors = errorsOf(data);
  return errors.length > 0
    ? new PaperScanRefusedError(errors, status)
    : new HTTPError(`pcs-api ${context} failed with status ${status}`, status >= 500 ? 502 : status);
}

export async function createPaperScan(accessToken: string, document: PaperScanDocument): Promise<string> {
  const response = await http.post<{ scanId: string }>(
    paperScansUrl(),
    { document },
    { headers: headers(accessToken), validateStatus: notUnauthorised }
  );
  if ((response.status !== 201 && response.status !== 200) || !response.data?.scanId) {
    throw failure(response.status, response.data, 'create paper scan');
  }
  return response.data.scanId;
}

export async function getPaperScan(accessToken: string, scanId: string): Promise<PaperScanState> {
  const response = await http.get<PaperScanState>(paperScansUrl(scanId), {
    headers: headers(accessToken),
    validateStatus: notUnauthorised,
  });
  if (response.status !== 200) {
    throw failure(response.status, response.data, 'get paper scan');
  }
  return response.data;
}

export async function getPaperScanReview(accessToken: string, scanId: string): Promise<PaperClaimReviewStart> {
  const response = await http.get<PaperClaimReviewStart>(`${paperScansUrl(scanId)}/review`, {
    headers: headers(accessToken),
    validateStatus: notUnauthorised,
  });
  if (response.status !== 200) {
    throw failure(response.status, response.data, 'get paper scan review');
  }
  return response.data;
}

export async function savePaperScanAnswers(
  accessToken: string,
  scanId: string,
  answers: PaperClaimReviewRequest
): Promise<SaveAnswersResult> {
  const response = await http.put(`${paperScansUrl(scanId)}/answers`, answers, {
    headers: headers(accessToken),
    validateStatus: notUnauthorised,
  });
  if (response.status === 200) {
    return { valid: true };
  }
  const errors = errorsOf(response.data);
  if (response.status === 400 && errors.length > 0) {
    return { valid: false, errors };
  }
  throw failure(response.status, response.data, 'save paper scan answers');
}

export async function getPaperScanDocument(
  accessToken: string,
  scanId: string
): Promise<{ stream: NodeJS.ReadableStream; contentType: string; contentLength?: string }> {
  const response = await http.get(`${paperScansUrl(scanId)}/document`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    responseType: 'stream',
    validateStatus: notUnauthorised,
  });
  if (response.status !== 200) {
    (response.data as NodeJS.ReadableStream | undefined)?.resume?.();
    throw failure(response.status, undefined, 'get paper scan document');
  }
  return {
    stream: response.data as NodeJS.ReadableStream,
    contentType: String(response.headers['content-type'] ?? 'application/pdf'),
    contentLength: response.headers['content-length'] ? String(response.headers['content-length']) : undefined,
  };
}
