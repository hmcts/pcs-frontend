import type { Server } from 'http';
import type { AddressInfo } from 'net';

import express from 'express';

import clientErrorRoutes from '../../../main/routes/clientError';

const mockError = jest.fn();
jest.mock('@modules/logger', () => ({
  Logger: { getLogger: () => ({ error: (...args: unknown[]) => mockError(...args) }) },
}));

const minifiedStack = [
  'TypeError: Cannot read properties of undefined (reading "postcode") jane@example.com SW1A 1AA',
  '    at a (https://pcs.aat.platform.hmcts.net/make-order.3f9a1c0b.js:1:48213)',
  '    at https://pcs.aat.platform.hmcts.net/main.77ab12cd.js:2:917',
  '    at chrome-extension://abcdef/content.js:4:2',
].join('\n');

describe('POST /client-error', () => {
  let server: Server;
  let url: string;
  let sessionUser: { uid: string } | undefined;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as unknown as { session: unknown }).session = { user: sessionUser };
      next();
    });
    clientErrorRoutes(app);
    server = await new Promise<Server>(resolve => {
      const listening = app.listen(0, () => resolve(listening));
    });
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/client-error`;
  });

  afterAll(async () => {
    await new Promise(resolve => server.close(resolve));
  });

  beforeEach(() => {
    mockError.mockClear();
    sessionUser = { uid: 'idam-user-id' };
  });

  const post = (body: unknown) =>
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  it('logs only our bundle frames, the error type and the IDAM id, never the message', async () => {
    const response = await post({ journey: 'make-order', name: 'TypeError', stack: minifiedStack });

    expect(response.status).toBe(204);
    expect(mockError).toHaveBeenCalledWith('Browser TypeError on make-order', {
      source: 'browser',
      journey: 'make-order',
      errorName: 'TypeError',
      frames: ['make-order.3f9a1c0b.js:1:48213', 'main.77ab12cd.js:2:917'],
      userId: 'idam-user-id',
    });
    expect(JSON.stringify(mockError.mock.calls)).not.toMatch(/postcode|jane@example.com|SW1A/);
  });

  it('records the caseworker order review journey', async () => {
    await post({ journey: 'confirm-order-review', name: 'Error', stack: minifiedStack });

    expect(mockError).toHaveBeenCalledWith(
      'Browser Error on confirm-order-review',
      expect.objectContaining({ journey: 'confirm-order-review' })
    );
  });

  it('logs an unrecognised error name or journey without echoing it', async () => {
    await post({ journey: 'jane@example.com', name: 'jane@example.com', stack: minifiedStack });

    expect(mockError).toHaveBeenCalledWith(
      'Browser Error on unknown',
      expect.objectContaining({ journey: 'unknown', errorName: 'Error' })
    );
  });

  it('logs nothing when no frame comes from our bundles', async () => {
    const response = await post({
      name: 'Error',
      stack: 'Error: boom\n    at chrome-extension://abcdef/content.js:4:2',
    });

    expect(response.status).toBe(204);
    expect(mockError).not.toHaveBeenCalled();
  });

  it('rejects reports without a signed-in user', async () => {
    sessionUser = undefined;

    const response = await post({ name: 'Error', stack: minifiedStack });

    expect(response.status).toBe(401);
    expect(mockError).not.toHaveBeenCalled();
  });
});
