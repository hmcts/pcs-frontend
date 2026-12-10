import { Application, Request, Response } from 'express';

import { Logger } from '@modules/logger';

const logger = Logger.getLogger('clientError');

const JOURNEYS = ['make-order', 'confirm-order-review'];
const ERROR_NAMES = ['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'URIError', 'EvalError'];
const MAX_STACK_LENGTH = 10_000;
const MAX_FRAMES = 20;
// A frame in one of our webpack bundles: main.1a2b3c.js:1:2345 in production, main-dev.js:10:5 locally.
const BUNDLE_FRAME = /([\w-]+(?:\.[0-9a-f]+|-dev)\.js):(\d+):(\d+)/g;

export function bundleFrames(stack: unknown): string[] {
  if (typeof stack !== 'string') {
    return [];
  }
  return [...stack.slice(0, MAX_STACK_LENGTH).matchAll(BUNDLE_FRAME)]
    .slice(0, MAX_FRAMES)
    .map(([, file, line, column]) => `${file}:${line}:${column}`);
}

/**
 * Logs browser errors from the make order and order review pages. Only the error type and our bundles' file:line:col frames
 * are kept, never the message, so no user data reaches App Insights. Production bundles are minified: rebuild
 * the commit with `yarn build:prod` to get the source maps (written to src/main/sourcemaps) and resolve frames.
 */
export default function (app: Application): void {
  app.post('/client-error', (req: Request, res: Response) => {
    if (!req.session?.user) {
      res.sendStatus(401);
      return;
    }
    const frames = bundleFrames(req.body?.stack);
    if (frames.length > 0) {
      const name = ERROR_NAMES.includes(req.body?.name) ? req.body.name : 'Error';
      const journey = JOURNEYS.includes(req.body?.journey) ? req.body.journey : 'unknown';
      logger.error(`Browser ${name} on ${journey}`, {
        source: 'browser',
        journey,
        errorName: name,
        frames,
        userId: req.session.user.uid,
      });
    }
    res.sendStatus(204);
  });
}
