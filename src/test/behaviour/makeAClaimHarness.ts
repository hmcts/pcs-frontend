/**
 * Runs the private landlord make a claim journey as the application does: real routes, middleware, templates and
 * translations. Only the boundary is faked: pcs-api is a tiny HTTP server, LaunchDarkly answers as the Test
 * environment is configured to, and the signed-in citizen is placed on the session.
 */
import * as http from 'node:http';
import { type AddressInfo } from 'node:net';

import express, { type Express, type Request, type Response } from 'express';

/** What pcs-api answers and what it was asked, for a test to set up and inspect. */
export const ccd = {
  /** pcs-api's answer to the property eligibility check, or an HTTP error code it fails with. */
  propertyEligibility: { status: 'ELIGIBLE', legislativeCountry: 'England' } as
    Record<string, string | string[]> | number,
  eligibilityChecks: [] as Record<string, unknown>[],
  /** pcs-api's answer to the claim issue fee lookup, or an HTTP error code it fails with. */
  claimIssueFee: { amount: '404.00', code: 'FEE0412', version: 4 } as Record<string, unknown> | number,
  /** The service tokens the claim issue fee was asked with. */
  claimIssueFeeRequests: [] as (string | undefined)[],
};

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
  return stub;
}

function listen(app: Express): Promise<http.Server> {
  return new Promise(resolve => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

export interface HttpResponse {
  status: number;
  location?: string;
  text: string;
}

export interface TestApp {
  get(path: string): Promise<HttpResponse>;
  post(path: string, body: Record<string, string | string[]>): Promise<HttpResponse>;
  close(): Promise<void>;
}

let backend: http.Server | undefined;
afterAll(() => backend?.close());

export async function bootMakeAClaim(options: { enabled?: boolean; signedIn?: boolean } = {}): Promise<TestApp> {
  ccd.propertyEligibility = { status: 'ELIGIBLE', legislativeCountry: 'England' };
  ccd.eligibilityChecks = [];
  ccd.claimIssueFee = { amount: '404.00', code: 'FEE0412', version: 4 };
  ccd.claimIssueFeeRequests = [];
  backend ??= await listen(ccdStub());
  const backendUrl = `http://127.0.0.1:${(backend.address() as AddressInfo).port}`;
  process.env.CCD_URL = backendUrl;
  process.env.PCS_API_URL = backendUrl;

  const [
    { Nunjucks },
    { I18n },
    { http: httpService },
    { setupErrorHandlers },
    { default: makeAClaimRoutes },
    middleware,
  ] = await Promise.all([
    import('../../main/modules/nunjucks'),
    import('../../main/modules/i18n'),
    import('../../main/modules/http'),
    import('../../main/modules/error-handler'),
    import('../../main/routes/makeAClaim'),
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
  // LaunchDarkly as the Test environment is set up: the journey on.
  app.locals.launchDarklyClient = {
    variation: async (flag: string, _context: unknown, fallback: unknown) =>
      flag === 'private-landlord-make-a-claim-enabled' ? (options.enabled ?? true) : fallback,
  };

  const user = {
    uid: 'landlord-uid',
    sub: 'landlord-uid',
    email: 'pl-0001@example.test',
    roles: ['citizen'],
  };
  const session: Record<string, unknown> = {
    save: (callback?: () => void) => callback?.(),
    ...(options.signedIn === false
      ? {}
      : { user: { ...user, accessToken: jwt({ ...user, exp: Math.floor(Date.now() / 1000) + 3600 }) } }),
  };
  app.use((req: Request, res: Response, next) => {
    Object.assign(req, { session });
    res.locals.csrfToken = 'csrf-test';
    next();
  });
  app.get('/login', (_req, res) => res.status(200).send('IDAM sign in'));
  app.use(middleware.makeAClaimPathsFeatureMiddleware);
  makeAClaimRoutes(app);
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
    close: () => {
      server.closeAllConnections();
      return new Promise<void>(resolve => server.close(() => resolve()));
    },
  };
}
