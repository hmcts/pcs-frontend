import type { Server } from 'http';
import type { AddressInfo } from 'net';

const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
jest.mock('@modules/logger', () => ({
  Logger: { getLogger: () => mockLogger },
}));

let mockConfig: Record<string, unknown> = {};
jest.mock('config', () => ({
  get: (key: string) => mockConfig[key],
}));

import express, { type NextFunction, type Request, type Response } from 'express';

import { HTTPError } from '../../../main/HttpError';
import { accessCodeRateLimit, markAccessCodeRejected } from '../../../main/middleware/accessCodeRateLimit';

type Outcome = 'rejected' | 'linked' | 'formError';

describe('accessCodeRateLimit', () => {
  let server: Server | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    mockConfig = {
      'accessCodeRateLimit.enabled': true,
      'accessCodeRateLimit.maxFailures': 5,
      'accessCodeRateLimit.windowMinutes': 15,
    };
  });

  afterEach(async () => {
    await new Promise<void>(resolve => (server ? server.close(() => resolve()) : resolve()));
    server = undefined;
  });

  /** An access-your-case route whose outcome each request picks, behind the limiter, as citizenCaseLink wires it. */
  async function startApp(locals: Record<string, unknown> = {}): Promise<string> {
    const app = express();
    Object.assign(app.locals, locals);
    app.use((req: Request, _res: Response, next: NextFunction) => {
      (req as unknown as { session: unknown }).session = { user: { uid: req.header('x-user') ?? 'user-1' } };
      next();
    });
    app.post('/access-your-case', accessCodeRateLimit(app), (req: Request, res: Response) => {
      const outcome = req.query.outcome as Outcome;
      if (outcome === 'linked') {
        return res.redirect(303, '/case/1234567890123456/dashboard');
      }
      if (outcome === 'rejected') {
        markAccessCodeRejected(res);
      }
      return res.status(200).send('form');
    });
    app.use((err: HTTPError, _req: Request, res: Response, _next: NextFunction) => {
      res.status(err.status).json({ retryAfter: err.retryAfter });
    });

    server = app.listen(0);
    await new Promise(resolve => server!.once('listening', resolve));
    return `http://127.0.0.1:${(server!.address() as AddressInfo).port}/access-your-case`;
  }

  const attempt = (url: string, outcome: Outcome, user = 'user-1') =>
    fetch(`${url}?outcome=${outcome}`, { method: 'POST', headers: { 'x-user': user }, redirect: 'manual' });

  const attemptTimes = async (url: string, outcome: Outcome, times: number, user = 'user-1') => {
    const statuses: number[] = [];
    for (let i = 0; i < times; i++) {
      statuses.push((await attempt(url, outcome, user)).status);
    }
    return statuses;
  };

  it('lets a user have five rejected attempts and refuses the sixth with a 429', async () => {
    const url = await startApp();

    expect(await attemptTimes(url, 'rejected', 5)).toEqual([200, 200, 200, 200, 200]);

    const blocked = await attempt(url, 'rejected');
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    const { retryAfter } = (await blocked.json()) as { retryAfter: string };
    expect(Number(retryAfter)).toBeGreaterThan(14 * 60);
    expect(Number(retryAfter)).toBeLessThanOrEqual(15 * 60);
    expect(mockLogger.warn).toHaveBeenCalledWith(expect.stringContaining('Access code attempts limit reached'));
    expect(mockLogger.warn).not.toHaveBeenCalledWith(expect.stringContaining('user-1'));
  });

  it('refuses even a correct access code once the limit is reached', async () => {
    const url = await startApp();
    await attemptTimes(url, 'rejected', 5);

    expect((await attempt(url, 'linked')).status).toBe(429);
  });

  it('does not count successful links or form errors', async () => {
    const url = await startApp();

    expect(await attemptTimes(url, 'linked', 6)).toEqual([303, 303, 303, 303, 303, 303]);
    expect(await attemptTimes(url, 'formError', 6)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(await attemptTimes(url, 'rejected', 5)).toEqual([200, 200, 200, 200, 200]);
    expect((await attempt(url, 'rejected')).status).toBe(429);
  });

  it('counts each IDAM user separately', async () => {
    const url = await startApp();
    await attemptTimes(url, 'rejected', 5, 'user-1');

    expect((await attempt(url, 'rejected', 'user-1')).status).toBe(429);
    expect((await attempt(url, 'rejected', 'user-2')).status).toBe(200);
  });

  it('lets the user try again once the window has passed', async () => {
    mockConfig['accessCodeRateLimit.windowMinutes'] = 0.002; // 120ms
    const url = await startApp();
    await attemptTimes(url, 'rejected', 5);
    expect((await attempt(url, 'rejected')).status).toBe(429);

    await new Promise(resolve => setTimeout(resolve, 200));

    expect((await attempt(url, 'rejected')).status).toBe(200);
  });

  it('does nothing when switched off', async () => {
    mockConfig['accessCodeRateLimit.enabled'] = false;
    const url = await startApp();

    expect(await attemptTimes(url, 'rejected', 8)).toEqual([200, 200, 200, 200, 200, 200, 200, 200]);
  });

  it('keeps the count in the Redis client the session module shares', async () => {
    const call = jest.fn().mockRejectedValue(new Error('not a real Redis'));
    await startApp({ redisClient: { call } });

    expect(call).toHaveBeenCalledWith('SCRIPT', 'LOAD', expect.any(String));
  });

  it('lets attempts through when Redis cannot be reached', async () => {
    const call = jest.fn().mockRejectedValue(new Error('Redis unreachable'));
    const url = await startApp({ redisClient: { call } });

    expect(await attemptTimes(url, 'rejected', 7)).toEqual([200, 200, 200, 200, 200, 200, 200]);
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.stringContaining('allowing request without rate-limiting'),
      expect.any(Error)
    );
  });
});
