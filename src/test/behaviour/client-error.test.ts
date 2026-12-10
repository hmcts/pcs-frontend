import { type TestApp, bootApp } from './harness';

import { Logger } from '@modules/logger';

const STACK = [
  'TypeError: Cannot read properties of undefined (reading "postcode") jane@example.com',
  '    at a (https://pcs.aat.platform.hmcts.net/make-order.3f9a1c0b.js:1:48213)',
  '    at chrome-extension://abcdef/content.js:4:2',
].join('\n');

describe('browser errors from the order pages', () => {
  let app: TestApp;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(Logger.getLogger('clientError'), 'warn');
  });

  afterEach(async () => {
    warn.mockRestore();
    await app.close();
  });

  it("logs a judge's error on the make order page without its message", async () => {
    app = await bootApp();

    const response = await app.postJson('/client-error', { journey: 'make-order', name: 'TypeError', stack: STACK });

    expect(response.status).toBe(204);
    expect(warn).toHaveBeenCalledWith('Browser TypeError on make-order', {
      source: 'browser',
      journey: 'make-order',
      page: 'start',
      errorName: 'TypeError',
      frames: ['make-order.3f9a1c0b.js:1:48213'],
      userId: expect.any(String),
    });
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/postcode|jane@example.com|chrome-extension/);
  });

  it("logs a caseworker's error on an order review page", async () => {
    app = await bootApp({ caseworker: true });

    const response = await app.postJson('/client-error', {
      journey: 'confirm-order-review',
      page: 'record',
      name: 'ChunkLoadError',
      stack: STACK,
    });

    expect(response.status).toBe(204);
    expect(warn).toHaveBeenCalledWith(
      'Browser ChunkLoadError on confirm-order-review',
      expect.objectContaining({ journey: 'confirm-order-review', page: 'record', errorName: 'ChunkLoadError' })
    );
  });

  it('never logs a name, journey or page that is not one of ours', async () => {
    app = await bootApp();

    await app.postJson('/client-error', {
      journey: 'jane@example.com',
      page: 'Jane Smith',
      name: 'jane@example.com',
      stack: STACK,
    });

    expect(warn).toHaveBeenCalledWith(
      'Browser Error on unknown',
      expect.objectContaining({ journey: 'unknown', page: 'start', errorName: 'Error' })
    );
  });

  it('logs nothing when no frame comes from our bundles', async () => {
    app = await bootApp();

    const response = await app.postJson('/client-error', {
      name: 'Error',
      stack: 'Error: boom\n    at chrome-extension://abcdef/content.js:4:2',
    });

    expect(response.status).toBe(204);
    expect(warn).not.toHaveBeenCalled();
  });
});
