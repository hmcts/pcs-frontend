import type { AddressInfo } from 'net';

import config from 'config';
import express from 'express';
import session from 'express-session';

import activeRoute from '@routes/active';

const COOKIE_NAME = 'pcs-session';
const MAX_AGE = config.get<number>('session.timeout.sessionTimeoutMinutes') * 60 * 1000;

/** The session middleware as the app configures it, over an in-memory store, with routes that start a session. */
async function startApp() {
  const store = new session.MemoryStore();
  const app = express();
  app.use(
    session({
      name: COOKIE_NAME,
      secret: 'test-secret',
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: { maxAge: MAX_AGE },
      store,
    })
  );
  // As /login does before redirecting to IDAM.
  app.get('/login', (req, res) => {
    Object.assign(req.session, { codeVerifier: 'verifier' });
    req.session.save(() => res.sendStatus(302));
  });
  app.get('/signed-in', (req, res) => {
    Object.assign(req.session, { user: { accessToken: 'token' } });
    req.session.save(() => res.sendStatus(200));
  });
  activeRoute(app);

  const server = await new Promise<ReturnType<typeof app.listen>>(resolve => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const storedExpiry = (): Promise<string | undefined> =>
    new Promise((resolve, reject) =>
      store.all((err, sessions) => {
        if (err) {
          return reject(err);
        }
        const [stored] = Object.values(sessions ?? {});
        resolve(stored?.cookie.expires ? new Date(stored.cookie.expires).toISOString() : undefined);
      })
    );

  return {
    get: (path: string, cookie?: string) =>
      fetch(base + path, { redirect: 'manual', headers: cookie ? { cookie } : {} }),
    storedExpiry,
    close: () => new Promise(resolve => server.close(resolve)),
  };
}

function sessionCookie(response: Response): string {
  return response.headers.get('set-cookie')!.split(';')[0];
}

describe('/active', () => {
  let app: Awaited<ReturnType<typeof startApp>>;
  let now: number;

  beforeEach(async () => {
    now = Date.parse('2026-12-01T10:00:00Z');
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    app = await startApp();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('starts no session for a request without one', async () => {
    const response = await app.get('/active');

    expect(response.status).toBe(401);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(await app.storedExpiry()).toBeUndefined();
  });

  it('leaves a session that has not completed sign-in to expire', async () => {
    const cookie = sessionCookie(await app.get('/login'));
    const expiry = await app.storedExpiry();
    now += 60 * 1000;

    const response = await app.get('/active', cookie);

    expect(response.status).toBe(401);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(await app.storedExpiry()).toBe(expiry);
  });

  it('extends a signed-in session', async () => {
    const cookie = sessionCookie(await app.get('/signed-in'));
    now += 60 * 1000;

    const response = await app.get('/active', cookie);

    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toContain(COOKIE_NAME);
    expect(await app.storedExpiry()).toBe(new Date(now + MAX_AGE).toISOString());
  });
});
