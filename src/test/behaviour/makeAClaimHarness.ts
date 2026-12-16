/**
 * Runs the private landlord make a claim journey as the application does: real routes, middleware, templates and
 * translations. Only the boundary is faked: CCD and pcs-api are tiny HTTP servers, LaunchDarkly answers as the Test
 * environment is configured to, and the signed-in citizen is placed on the session.
 */
import * as http from 'node:http';
import { type AddressInfo } from 'node:net';

import express, { type Express, type Request, type Response } from 'express';

import {
  type CitizenGrounds,
  type CitizenPossessionClaim,
  groundsOf as claimGroundsOf,
  withGrounds as claimWithGrounds,
} from '../../main/services/citizenPossessionClaim.interface';

export const CASE_REFERENCE = '1777027600017761';
export const CARD_PAYMENT_INTERNAL_REFERENCE = 'internal-1';

export interface StoredCase {
  state?: string;
  propertyAddress?: Record<string, string>;
  citizenPossessionClaim?: Record<string, unknown>;
  claimFee?: Record<string, unknown>;
}

/** What CCD holds and what it was asked, for a test to set up and inspect. */
export const ccd = {
  stored: undefined as StoredCase | undefined,
  createRequests: [] as Record<string, unknown>[],
  /** The draft saves sent to CCD's validate, each with its page id. */
  draftSaves: [] as Record<string, unknown>[],
  submissions: [] as Record<string, unknown>[],
  cardPayments: [] as Record<string, unknown>[],
  refuseCreate: undefined as string | undefined,
  refuseSubmit: undefined as string[] | undefined,
  /** Whether the submit asks for the fee without saying what it is, in its answer or on the case. */
  submitWithoutFee: false,
  /** An HTTP status CCD fails starting an event with, in place of the event token. */
  eventStartFails: undefined as number | undefined,
  /** Whether another tab saves the claim just before the next draft save arrives. */
  changeDraftBeforeNextSave: false,
  cardPaymentStatus: 'Success',
  /** The status of each card payment other than the first, by GOV.UK Pay's internal reference. */
  cardPaymentStatuses: {} as Record<string, string>,
  /** The payment reference Payments gives the next card payment, in place of its own. */
  cardPaymentReference: undefined as string | undefined,
  /** Whether Payments fails to say how a card payment went. */
  cardPaymentStatusFails: false,
  /** pcs-api's answer to the property eligibility check, or an HTTP error code it fails with. */
  propertyEligibility: { status: 'ELIGIBLE', legislativeCountry: 'England' } as
    Record<string, string | string[]> | number,
  eligibilityChecks: [] as Record<string, unknown>[],
  /** pcs-api's answer to the claim issue fee lookup, or an HTTP error code it fails with. */
  claimIssueFee: { amount: '404.00', code: 'FEE0412', version: 4 } as Record<string, unknown> | number,
  /** The service tokens the claim issue fee was asked with. */
  claimIssueFeeRequests: [] as (string | undefined)[],
  searches: [] as Record<string, unknown>[],
  /** Whether CCD's case search fails rather than answering. */
  searchFails: false,
  /** The claims made against the signed-in citizen, as pcs-api lists them. */
  claimsAgainst: [] as Record<string, unknown>[],
  /** The bodies CCD was sent when asked which case roles the citizen holds. */
  roleSearches: [] as Record<string, unknown>[],
  /** Whether CCD fails reporting the citizen's case roles. */
  caseRolesFail: false,
  /** Whether the stored case is one the signed-in citizen created as claimant, rather than defends. */
  storedCaseIsTheirs: true,
  /** What Your Support (cui-ra) was asked, and what it returns for a payload id. */
  cuiRaRequests: [] as Record<string, unknown>[],
  cuiRaPayload: undefined as Record<string, unknown> | undefined,
  /** Whether Your Support fails answering for a payload id. */
  cuiRaPayloadFails: false,
  /** How many times a payload was fetched from Your Support. */
  cuiRaPayloadFetches: 0,
  /** The status PCQ's health check answers with. */
  pcqStatus: 'UP',
  /** How many times PCQ's health check was called. */
  pcqHealthChecks: 0,
  /** Files CDAM was asked to store. */
  cdamUploads: 0,
  /**
   * How CDAM fails the next uploads, in place of storing them: 'refused' is the real answer when dm-store refuses
   * the file (CDAM turns dm-store's 422 into a 500 naming it); a number is that plain HTTP status.
   */
  cdamUploadFails: undefined as 'refused' | number | undefined,
};

/** pcs-api's draft version: every save that names the stored version moves it on; a stale one is refused. */
function draftVersion(): number {
  return Number(ccd.stored?.citizenPossessionClaim?.draftVersion ?? 0);
}

function jwt(claims: Record<string, unknown>): string {
  const encode = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none' })}.${encode(claims)}.`;
}

function ccdStub(): Express {
  const stub = express();
  stub.use(express.json({ limit: '10mb' }));
  stub.get('/cases/citizen-claims/property-eligibility', (req: Request, res: Response) => {
    ccd.eligibilityChecks.push(req.query);
    return typeof ccd.propertyEligibility === 'number'
      ? res.status(ccd.propertyEligibility).json({ message: 'Unavailable' })
      : res.json(ccd.propertyEligibility);
  });
  stub.get('/fees/claim-issue', (req: Request, res: Response) => {
    ccd.claimIssueFeeRequests.push(req.header('ServiceAuthorization'));
    return typeof ccd.claimIssueFee === 'number'
      ? res.status(ccd.claimIssueFee).json({ message: 'Unavailable' })
      : res.json(ccd.claimIssueFee);
  });
  stub.get('/cases/citizen-claims', (_req: Request, res: Response) => {
    res.json(ccd.claimsAgainst);
  });
  stub.post('/case-users/search', (req: Request, res: Response) => {
    ccd.roleSearches.push(req.body);
    if (ccd.caseRolesFail) {
      return res.status(500).json({ message: 'Unavailable' });
    }
    const userId = req.body.user_ids?.[0];
    const caseRole = ccd.storedCaseIsTheirs ? '[CREATOR]' : '[DEFENDANT]';
    res.json({
      case_users: ccd.stored
        ? (req.body.case_ids as string[])
            .filter(id => id === CASE_REFERENCE)
            .map(id => ({ case_id: id, user_id: userId, case_role: caseRole }))
        : [],
    });
  });
  stub.get('/case-types/:caseType/event-triggers/citizenCreatePossessionClaim', (_req, res) => {
    res.json({ token: 'create-token' });
  });
  stub.post('/searchCases', (req: Request, res: Response) => {
    ccd.searches.push({ ctid: req.query.ctid, ...req.body });
    if (ccd.searchFails) {
      return res.status(500).json({ message: 'Search unavailable' });
    }
    const state = req.body?.query?.bool?.filter?.[0]?.match?.state;
    const inQuery = !state || ccd.stored?.state === state;
    const cases = ccd.stored && inQuery ? [{ id: Number(CASE_REFERENCE), state: ccd.stored.state }] : [];
    res.json({ total: cases.length, cases });
  });
  stub.post('/case-types/:caseType/cases', (req: Request, res: Response) => {
    ccd.createRequests.push(req.body);
    const countryGiven = Boolean(req.body.data.citizenPossessionClaim.eligibility?.legislativeCountry);
    if (ccd.refuseCreate && !(ccd.refuseCreate === 'LEGISLATIVE_COUNTRY_REQUIRED' && countryGiven)) {
      return res.status(422).json({ callbackErrors: [ccd.refuseCreate] });
    }
    const sent = req.body.data.citizenPossessionClaim;
    // As pcs-api does, the claim keeps the country the property is in: the one chosen, or the one its postcode is in
    const legislativeCountry =
      sent.eligibility?.legislativeCountry ??
      (typeof ccd.propertyEligibility === 'number' ? undefined : ccd.propertyEligibility.legislativeCountry) ??
      'England';
    ccd.stored = {
      state: 'AWAITING_SUBMISSION_TO_HMCTS',
      citizenPossessionClaim: { ...sent, eligibility: { ...sent.eligibility, legislativeCountry }, draftVersion: 1 },
    };
    res.status(201).json({ id: Number(CASE_REFERENCE), data: {} });
  });
  stub.post('/case-types/:caseType/validate', (req: Request, res: Response) => {
    ccd.draftSaves.push({ pageId: req.query.pageId, ...req.body });
    if (!ccd.stored) {
      return res.status(404).json({ message: 'No case' });
    }
    // As pcs-api does, the Save for later flag is never stored.
    const { saveForLater: _saveForLater, ...sent } = req.body.event_data.citizenPossessionClaim;
    if (ccd.changeDraftBeforeNextSave) {
      ccd.changeDraftBeforeNextSave = false;
      const saved = ccd.stored.citizenPossessionClaim ?? {};
      ccd.stored.citizenPossessionClaim = {
        ...saved,
        claimant: { ...(saved.claimant as object), lastName: 'Changed in another tab' },
        draftVersion: draftVersion() + 1,
      };
    }
    if (sent.draftVersion !== undefined && sent.draftVersion !== draftVersion()) {
      return res.status(422).json({ callbackErrors: ['DRAFT_CHANGED'] });
    }
    ccd.stored.citizenPossessionClaim = {
      ...sent,
      propertyAddress: ccd.stored.citizenPossessionClaim?.propertyAddress,
      draftVersion: draftVersion() + 1,
    };
    res.json({ data: { citizenPossessionClaim: ccd.stored.citizenPossessionClaim } });
  });
  stub.get('/cases/:id/event-triggers/:event', (req: Request, res: Response) => {
    if (!ccd.stored || req.params.id !== CASE_REFERENCE) {
      return res.status(404).json({ message: 'Case not found' });
    }
    if (ccd.eventStartFails) {
      return res.status(ccd.eventStartFails).json({ message: 'Unavailable' });
    }
    if (req.params.event === 'citizenMakePossessionClaim' && ccd.stored.state !== 'AWAITING_SUBMISSION_TO_HMCTS') {
      return res.status(422).json({ message: 'The case status did not qualify for the event' });
    }
    // The claim fee is on no event's pages, so an event start does not return it.
    const { claimFee: _claimFee, ...caseData } = ccd.stored;
    res.json({ token: `${req.params.event}-token`, case_details: { case_data: caseData } });
  });
  stub.post('/cases/documents', (req: Request, res: Response) => {
    req.on('data', () => undefined);
    req.on('end', () => {
      if (ccd.cdamUploadFails === 'refused') {
        return res.status(500).json({
          status: 500,
          error: '422 UNPROCESSABLE_ENTITY: "Your upload contains a disallowed file type"',
          exception: 'uk.gov.hmcts.reform.ccd.documentam.controller.advice.HttpClientExceptionWrapper',
          path: '/cases/documents',
        });
      }
      if (ccd.cdamUploadFails) {
        return res.status(ccd.cdamUploadFails).json({ message: 'refused' });
      }
      ccd.cdamUploads += 1;
      const href = `http://cdam.test/documents/doc-${ccd.cdamUploads}`;
      res.json({
        documents: [
          {
            originalDocumentName: 'statement.pdf',
            hashToken: 'hash',
            mimeType: 'application/pdf',
            size: 1,
            _links: { self: { href }, binary: { href: `${href}/binary` } },
          },
        ],
      });
    });
  });
  stub.get('/cases/:id', (req: Request, res: Response) => {
    if (!ccd.stored || req.params.id !== CASE_REFERENCE) {
      return res.status(404).json({ message: 'Case not found' });
    }
    res.json({ id: CASE_REFERENCE, state: ccd.stored.state, data: caseReadView(ccd.stored) });
  });
  stub.post('/cases/:id/events', (req: Request, res: Response) => {
    ccd.submissions.push(req.body);
    if (ccd.refuseSubmit) {
      return res.status(422).json({ callbackErrors: ccd.refuseSubmit });
    }
    if (req.body.data?.citizenPossessionClaim?.draftVersion !== draftVersion()) {
      return res.status(422).json({ callbackErrors: ['DRAFT_CHANGED'] });
    }
    const draft = ccd.stored?.citizenPossessionClaim ?? {};
    const helpWithFees = draft.helpWithFees as
      { needHwf?: string; appliedForHwf?: string; hwfReference?: string } | undefined;
    if (helpWithFees?.needHwf === 'YES' && helpWithFees.appliedForHwf === 'YES' && helpWithFees.hwfReference) {
      // As pcs-api does for a Help with Fees reference: no service request, and the claim is issued
      ccd.stored = {
        ...ccd.stored,
        state: 'CASE_ISSUED',
        claimFee: { helpWithFeesReference: helpWithFees.hwfReference },
      };
      return res.json({
        id: CASE_REFERENCE,
        data: {},
        after_submit_callback_response: { confirmation_body: JSON.stringify({ paymentRequired: false }) },
      });
    }
    if (ccd.submitWithoutFee) {
      ccd.stored = { ...ccd.stored, state: 'PENDING_CASE_ISSUED' };
      return res.json({ id: CASE_REFERENCE, data: {}, after_submit_callback_response: { confirmation_body: '{}' } });
    }
    const fee = { serviceRequestReference: '2026-1777027600017', feeAmount: '40400' };
    ccd.stored = {
      ...ccd.stored,
      state: 'PENDING_CASE_ISSUED',
      claimFee: fee,
    };
    res.json({
      id: CASE_REFERENCE,
      data: {},
      after_submit_callback_response: { confirmation_body: JSON.stringify(fee) },
    });
  });
  stub.post('/api/payload', (req: Request, res: Response) => {
    ccd.cuiRaRequests.push(req.body);
    res.json({ url: 'https://cui-ra.test/start' });
  });
  stub.get('/api/payload/:id', (_req: Request, res: Response) => {
    ccd.cuiRaPayloadFetches += 1;
    if (ccd.cuiRaPayloadFails) {
      return res.status(500).json({ message: 'Unavailable' });
    }
    res.json(ccd.cuiRaPayload ?? { action: 'cancel', correlationId: CASE_REFERENCE });
  });
  stub.get('/pcq/health', (_req: Request, res: Response) => {
    ccd.pcqHealthChecks += 1;
    res.json({ status: ccd.pcqStatus });
  });
  // Payments finds a card payment by GOV.UK Pay's internal reference, the one in the return URL, not by its RC reference.
  stub.get('/payment/card-payment/:reference/status', (req: Request, res: Response) => {
    if (ccd.cardPaymentStatusFails) {
      res.status(503).json({ message: 'Unavailable' });
      return;
    }
    const status =
      req.params.reference === CARD_PAYMENT_INTERNAL_REFERENCE
        ? ccd.cardPaymentStatus
        : ccd.cardPaymentStatuses[req.params.reference];
    if (!status) {
      res.status(404).json({ message: 'The internal Reference is not found' });
      return;
    }
    res.json({ status });
  });
  stub.post('/payment/service-request/:reference/card-payment', (req: Request, res: Response) => {
    ccd.cardPayments.push({ reference: req.params.reference, ...req.body });
    const paymentReference = ccd.cardPaymentReference ?? `RC-${1110 + ccd.cardPayments.length}`;
    res.json({ paymentReference, status: 'Initiated', nextUrl: 'https://card.payments.test/pay/1' });
  });
  return stub;
}

function listen(app: Express): Promise<http.Server> {
  return new Promise(resolve => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

/**
 * Where GOV.UK Pay sends the claimant back to from the card payment started `index` payments ago (the latest by
 * default): the return URL given to Payments, which Payments adds GOV.UK Pay's internal reference and
 * `/confirmation` to.
 */
export function payReturnPath(
  internalReference = CARD_PAYMENT_INTERNAL_REFERENCE,
  index = ccd.cardPayments.length - 1
): string {
  const { pathname } = new URL(String(ccd.cardPayments[index]?.returnUrl));
  return `${pathname}/${internalReference}/confirmation`;
}

export interface HttpResponse {
  status: number;
  location?: string;
  text: string;
}

export interface TestApp {
  get(path: string): Promise<HttpResponse>;
  post(path: string, body: Record<string, string | string[]>): Promise<HttpResponse>;
  /** Posts one file as the browser does from an upload page: multipart, in the `documents` field. */
  upload(path: string, file: { name: string; type: string; content: Buffer }): Promise<HttpResponse>;
  close(): Promise<void>;
}

let backend: http.Server | undefined;
afterAll(() => backend?.close());

export async function bootMakeAClaim(
  options: { enabled?: boolean; email?: string; signedIn?: boolean; flags?: Record<string, boolean> } = {}
): Promise<TestApp> {
  ccd.stored = undefined;
  ccd.createRequests = [];
  ccd.draftSaves = [];
  ccd.submissions = [];
  ccd.cardPayments = [];
  ccd.refuseCreate = undefined;
  ccd.refuseSubmit = undefined;
  ccd.submitWithoutFee = false;
  ccd.eventStartFails = undefined;
  ccd.changeDraftBeforeNextSave = false;
  ccd.cardPaymentStatus = 'Success';
  ccd.cardPaymentStatuses = {};
  ccd.cardPaymentStatusFails = false;
  ccd.cardPaymentReference = undefined;
  ccd.propertyEligibility = { status: 'ELIGIBLE', legislativeCountry: 'England' };
  ccd.eligibilityChecks = [];
  ccd.claimIssueFee = { amount: '404.00', code: 'FEE0412', version: 4 };
  ccd.claimIssueFeeRequests = [];
  ccd.searches = [];
  ccd.searchFails = false;
  ccd.claimsAgainst = [];
  ccd.storedCaseIsTheirs = true;
  ccd.caseRolesFail = false;
  ccd.roleSearches = [];
  ccd.cuiRaRequests = [];
  ccd.cuiRaPayload = undefined;
  ccd.cuiRaPayloadFails = false;
  ccd.cuiRaPayloadFetches = 0;
  ccd.pcqStatus = 'UP';
  ccd.pcqHealthChecks = 0;
  ccd.cdamUploads = 0;
  ccd.cdamUploadFails = undefined;
  backend ??= await listen(ccdStub());
  const backendUrl = `http://127.0.0.1:${(backend.address() as AddressInfo).port}`;
  process.env.CCD_URL = backendUrl;
  process.env.PCS_API_URL = backendUrl;
  process.env.CUI_RA_URL = backendUrl;
  process.env.CDAM_URL = backendUrl;
  process.env.PCQ_URL = `${backendUrl}/pcq`;
  process.env.PAYMENT_RETURN_URL = 'https://pcs.test/payment/return';

  const [
    { Nunjucks },
    { I18n },
    { http: httpService },
    { setupErrorHandlers },
    { registerAllJourneys },
    { default: makeAClaimRoutes },
    { default: documentProxyRoutes },
    { default: paymentReturnRoutes },
    { default: claimListRoutes },
    { default: claimantDashboardRoutes },
    { default: viewDocumentsRoutes },
    { default: reasonableAdjustmentsCallbackRoutes },
    { default: cancelUploadAdditionalDocumentsRoutes },
    middleware,
  ] = await Promise.all([
    import('../../main/modules/nunjucks'),
    import('../../main/modules/i18n'),
    import('../../main/modules/http'),
    import('../../main/modules/error-handler'),
    import('../../main/routes/registerSteps'),
    import('../../main/routes/makeAClaim'),
    import('../../main/routes/documentProxy'),
    import('../../main/routes/paymentReturn'),
    import('../../main/routes/claimList'),
    import('../../main/routes/claimantDashboard'),
    import('../../main/routes/viewDocuments'),
    import('../../main/routes/makeAClaimReasonableAdjustmentsCallback'),
    import('../../main/routes/cancelUploadAdditionalDocuments'),
    import('../../main/middleware'),
  ]);
  httpService.setToken('s2s-token', Date.now() + 60 * 60 * 1000);

  const app = express();
  app.use(middleware.formBodyMiddleware);
  new Nunjucks(false).enableFor(app);
  app.locals.nunjucksEnv.addGlobal('sessionTimeout', {});
  const i18n = new I18n();
  i18n.enableFor(app);
  await i18n.ready;
  // Document writes take a Redis lock on the case; one process needs only the two calls the lock makes.
  const locks = new Map<string, string>();
  app.locals.redisClient = {
    set: async (key: string, token: string, ..._options: unknown[]) => {
      if (locks.has(key)) {
        return null;
      }
      locks.set(key, token);
      return 'OK';
    },
    eval: async (script: string, _keys: number, key: string, token: string) => {
      if (locks.get(key) !== token) {
        return 0;
      }
      if (script.includes('"del"')) {
        locks.delete(key);
      }
      return 1;
    },
  };
  // LaunchDarkly as the Test environment is set up: the journey on.
  app.locals.launchDarklyClient = {
    variation: async (flag: string, _context: unknown, fallback: unknown) =>
      flag === 'private-landlord-make-a-claim-enabled'
        ? (options.enabled ?? true)
        : (options.flags?.[flag] ?? fallback),
  };

  const user = {
    uid: 'landlord-uid',
    sub: 'landlord-uid',
    email: options.email ?? 'pl-0001@example.test',
    roles: ['citizen'],
  };
  const session: Record<string, unknown> = {
    save: (callback?: () => void) => callback?.(),
    ...(options.signedIn === false
      ? {}
      : // Signed in for longer than GOV.UK Pay keeps a card payment open, which some tests wait out.
        { user: { ...user, accessToken: jwt({ ...user, exp: Math.floor(Date.now() / 1000) + 4 * 3600 }) } }),
  };
  app.use((req: Request, res: Response, next) => {
    Object.assign(req, { session });
    res.locals.csrfToken = 'csrf-test';
    next();
  });
  app.get('/login', (_req, res) => res.status(200).send('IDAM sign in'));
  app.use(middleware.makeAClaimPathsFeatureMiddleware);
  app.param('caseReference', middleware.caseReferenceParamMiddleware);
  registerAllJourneys(app);
  makeAClaimRoutes(app);
  documentProxyRoutes(app);
  paymentReturnRoutes(app);
  claimListRoutes(app);
  claimantDashboardRoutes(app);
  viewDocumentsRoutes(app);
  reasonableAdjustmentsCallbackRoutes(app);
  cancelUploadAdditionalDocumentsRoutes(app);
  setupErrorHandlers(app, 'test');
  const server = await listen(app);
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const request = (
    method: string,
    path: string,
    body?: string | Buffer,
    contentType = 'application/x-www-form-urlencoded'
  ): Promise<HttpResponse> =>
    new Promise((resolve, reject) => {
      const req = http.request(
        `${baseUrl}${path}`,
        { method, agent: false, headers: body ? { 'content-type': contentType } : {} },
        res => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', chunk => (text += chunk));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, location: res.headers.location, text }));
        }
      );
      req.on('error', reject);
      req.end(body);
    });

  const encode = (body: Record<string, string | string[]>): string => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(body)) {
      for (const item of Array.isArray(value) ? value : [value]) {
        params.append(key, item);
      }
    }
    return params.toString();
  };

  return {
    get: path => request('GET', path),
    post: (path, body) => request('POST', path, encode({ action: 'continue', ...body })),
    upload: (path, file) => {
      const boundary = '----pcs-test-boundary';
      const head = Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="documents"; filename="${file.name}"\r\n` +
          `Content-Type: ${file.type}\r\n\r\n`
      );
      const body = Buffer.concat([head, file.content, Buffer.from(`\r\n--${boundary}--\r\n`)]);
      return request('POST', path, body, `multipart/form-data; boundary=${boundary}`);
    },
    close: () => {
      server.closeAllConnections();
      return new Promise<void>(resolve => server.close(() => resolve()));
    },
  };
}

/** The journey's page for a case path, e.g. claimPath('task-list'). */
export function claimPath(step: string): string {
  return `/case/${CASE_REFERENCE}/make-a-claim/${step}`;
}

/** The claim as the last draft save or submission left it in CCD. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests read nested answers without restating the DTO
export function storedClaim(): Record<string, any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (ccd.stored?.citizenPossessionClaim ?? {}) as Record<string, any>;
}

/**
 * What CCD's case read gives a citizen: pcs-api's read views, not the claim's own answers. The claim fee comes as
 * pcs-api's claimFee case field, and the property address as the details tab address and the case list postcode, as
 * pcs-api's CaseDetailsTabView and CaseListView fill them.
 */
function caseReadView(stored: Record<string, unknown>): Record<string, unknown> {
  const { citizenPossessionClaim, ...rest } = stored as { citizenPossessionClaim?: Record<string, unknown> };
  const address = citizenPossessionClaim?.propertyAddress as Record<string, string> | undefined;
  return {
    ...rest,
    ...(address ? { detailsTab_PropertyAddress: address, postCode: address.PostCode } : {}),
  };
}

/** The claim with the grounds pages' answers held in its grounds fields, as the claim keeps them. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function withGrounds(claim: Record<string, unknown>, grounds: Record<string, unknown>): Record<string, any> {
  return claimWithGrounds(claim as CitizenPossessionClaim, grounds as CitizenGrounds);
}

/** The grounds as the grounds pages hold them, read from a stored claim's grounds fields. */
export function groundsOf(claim: Record<string, unknown>): CitizenGrounds {
  return claimGroundsOf(claim as CitizenPossessionClaim);
}

/** Puts a case with this claim in CCD, as if the claimant had already started it, with the claim fee pcs-api reads it with. */
export function givenClaim(
  claim: Record<string, unknown>,
  state = 'AWAITING_SUBMISSION_TO_HMCTS',
  claimFee?: Record<string, unknown>
): void {
  ccd.stored = {
    state,
    ...(claimFee ? { claimFee } : {}),
    citizenPossessionClaim: {
      propertyAddress: { AddressLine1: '15 Garden Drive', PostTown: 'Luton', PostCode: 'LU1 1AB' },
      draftVersion: 1,
      ...claim,
    },
  };
}
