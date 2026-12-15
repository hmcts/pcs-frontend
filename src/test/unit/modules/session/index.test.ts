import config from 'config';

import { isSecureSession, sessionCookieName } from '@modules/session';

jest.mock('config', () => ({
  get: jest.fn(),
}));

jest.mock('connect-redis', () => ({ RedisStore: jest.fn() }));
jest.mock('ioredis', () => ({ Redis: jest.fn() }));

const givenNodeEnv = (nodeEnv: string) =>
  (config.get as jest.Mock).mockImplementation(
    (key: string) => ({ 'node-env': nodeEnv, 'session.cookieName': 'pcs_session' })[key]
  );

describe('session cookie', () => {
  it.each(['production', 'PRODUCTION'])('is secure and prefixed with __Host- when node-env is %s', nodeEnv => {
    givenNodeEnv(nodeEnv);

    expect(isSecureSession()).toBe(true);
    expect(sessionCookieName()).toBe('__Host-pcs_session');
  });

  it('keeps the plain name over HTTP in local development, where browsers reject __Host- cookies', () => {
    givenNodeEnv('development');

    expect(isSecureSession()).toBe(false);
    expect(sessionCookieName()).toBe('pcs_session');
  });
});
