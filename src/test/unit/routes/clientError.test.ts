import type { Server } from 'http';
import type { AddressInfo } from 'net';

import express from 'express';

import clientErrorRoutes, { bundleFrames } from '../../../main/routes/clientError';

// The route's logging, through the real middleware, is covered by src/test/behaviour/client-error.test.ts.
describe('bundleFrames', () => {
  it('reads our bundle frames from a Chrome stack, never the message', () => {
    const stack = [
      'TypeError: see notes-for-jane-smith.abc.js:12:30 jane@example.com',
      '    at a (https://pcs.aat.platform.hmcts.net/make-order.3f9a1c0b.js:1:48213)',
      '    at https://pcs.aat.platform.hmcts.net/218.8459dedabb.js:2:917',
      '    at chrome-extension://abcdef/content.js:4:2',
    ].join('\n');

    expect(bundleFrames(stack)).toEqual(['make-order.3f9a1c0b.js:1:48213', '218.8459dedabb.js:2:917']);
  });

  it('reads Firefox and Safari stacks', () => {
    const stack = [
      'a/<@https://pcs.aat.platform.hmcts.net/make-order.3f9a1c0b.js:1:48213',
      '@https://pcs.aat.platform.hmcts.net/main.77ab12cd.js:2:917',
      'global code@https://pcs.aat.platform.hmcts.net/main.77ab12cd.js:3:5',
    ].join('\n');

    expect(bundleFrames(stack)).toEqual([
      'make-order.3f9a1c0b.js:1:48213',
      'main.77ab12cd.js:2:917',
      'main.77ab12cd.js:3:5',
    ]);
  });

  it('reads nothing from a stack that is not a string', () => {
    expect(bundleFrames({ stack: 'main.77ab12cd.js:2:917' })).toEqual([]);
  });
});

describe('POST /client-error without a signed-in user', () => {
  it('is rejected', async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      Object.assign(req, { session: {} });
      next();
    });
    clientErrorRoutes(app);
    const server = await new Promise<Server>(resolve => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });

    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/client-error`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Error', stack: '    at main.77ab12cd.js:2:917' }),
    });
    await new Promise(resolve => server.close(resolve));

    expect(response.status).toBe(401);
  });
});
