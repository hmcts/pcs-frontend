import { Application, Request, Response } from 'express';

import { Logger } from '@modules/logger';

const logger = Logger.getLogger('clientError');

const JOURNEYS = ['make-order', 'confirm-order-review'];
// A page of a journey, as its path names it: review, record, check-your-answers.
const PAGE = /^[a-z-]{1,40}$/;
// Built-in error names and others such as ChunkLoadError or AbortError; never free text.
const ERROR_NAME = /^[A-Za-z]{1,40}$/;
const MAX_STACK_LENGTH = 10_000;
const MAX_FRAMES = 20;
// A stack frame line: `    at fn (url:1:2)` in Chrome and Edge, `fn@url:1:2` or `global code@url:1:2` in Firefox and
// Safari. Chrome starts the stack with the error's message, which is never a frame line, so it is never read.
const FRAME_LINE = /^\s*at |^[^\s:'"]*@|^(?:global|module|eval) code@/;
// A frame in one of our webpack bundles: main.1a2b3c.js:1:2345 in production, main-dev.js:10:5 locally.
const BUNDLE_FRAME = /([\w-]+(?:\.[0-9a-f]+|-dev)\.js):(\d+):(\d+)/;

export function bundleFrames(stack: unknown): string[] {
  if (typeof stack !== 'string') {
    return [];
  }
  return stack
    .slice(0, MAX_STACK_LENGTH)
    .split('\n')
    .filter(line => FRAME_LINE.test(line))
    .map(line => BUNDLE_FRAME.exec(line))
    .filter(match => match !== null)
    .slice(0, MAX_FRAMES)
    .map(([, file, line, column]) => `${file}:${line}:${column}`);
}

function allowed(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === 'string' && pattern.test(value) ? value : undefined;
}

/**
 * Logs browser errors from the make order and order review pages. Only the error type, the page and our bundles'
 * file:line:col frames are kept, never the message, so nothing the user typed reaches App Insights.
 *
 * Production bundles are minified. To read a frame, check out the commit deployed at the time, run
 * `yarn build:prod` and resolve it with the source map written to src/main/sourcemaps. The content hash in the
 * frame's file name proves the rebuilt bundle is the one that ran: if no rebuilt file has that name, it is not.
 */
export default function (app: Application): void {
  app.post('/client-error', (req: Request, res: Response) => {
    if (!req.session?.user) {
      res.sendStatus(401);
      return;
    }
    const frames = bundleFrames(req.body?.stack);
    if (frames.length > 0) {
      const errorName = allowed(req.body?.name, ERROR_NAME) ?? 'Error';
      const journey = JOURNEYS.includes(req.body?.journey) ? req.body.journey : 'unknown';
      const page = allowed(req.body?.page, PAGE) ?? 'start';
      // A warning, not an error: an error-level log marks this request failed in App Insights.
      logger.warn(`Browser ${errorName} on ${journey}`, {
        source: 'browser',
        journey,
        page,
        errorName,
        frames,
        userId: req.session.user.uid,
      });
    }
    res.sendStatus(204);
  });
}
