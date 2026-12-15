import config from 'config';
import type { Application, NextFunction, Request, RequestHandler, Response } from 'express';
import { type AugmentedRequest, ipKeyGenerator, rateLimit } from 'express-rate-limit';
import type { Redis } from 'ioredis';
import { type RedisReply, RedisStore } from 'rate-limit-redis';

import { HTTPError } from '../HttpError';

import { Logger } from '@modules/logger';

const logger = Logger.getLogger('accessCodeRateLimit');

const ACCESS_CODE_REJECTED = 'accessCodeRejected';

/**
 * Records that pcs-api turned down the claim number and access code on this request, so it counts towards the
 * limit. Nothing else counts: a successful link, a form error and a pcs-api failure all leave the count alone.
 */
export function markAccessCodeRejected(res: Response): void {
  res.locals[ACCESS_CODE_REJECTED] = true;
}

/** The IDAM user, so the limit follows the person across sessions and pods; the address is spoofable here. */
function rateLimitKey(req: Request): string {
  const uid = req.session?.user?.uid;
  if (uid) {
    return `user:${String(uid)}`;
  }
  if (req.sessionID) {
    return `session:${req.sessionID}`;
  }
  return `ip:${ipKeyGenerator(req.ip ?? '')}`;
}

/**
 * Limits how many times a user can enter a claim number and access code that pcs-api turns down. Counts are kept
 * in Redis, shared by every pod, for a fixed window from the first rejected attempt. Over the limit, the user sees
 * the service unavailable page, which says when they can try again, with a 429.
 */
export function accessCodeRateLimit(app: Application): RequestHandler {
  if (!config.get<boolean>('accessCodeRateLimit.enabled')) {
    return (_req: Request, _res: Response, next: NextFunction) => next();
  }

  const windowMs = config.get<number>('accessCodeRateLimit.windowMinutes') * 60 * 1000;
  const redis: Redis | undefined = app.locals?.redisClient;

  return rateLimit({
    windowMs,
    limit: config.get<number>('accessCodeRateLimit.maxFailures'),
    keyGenerator: rateLimitKey,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req: Request, res: Response) => res.locals[ACCESS_CODE_REJECTED] !== true,
    store: redis
      ? new RedisStore({
          prefix: 'pcs-access-code-rate-limit:',
          sendCommand: (command: string, ...args: string[]) => redis.call(command, args) as Promise<RedisReply>,
        })
      : undefined,
    // If Redis is down, sessions are too, so nobody can reach this page signed in anyway.
    passOnStoreError: true,
    logger: {
      warn: (error: unknown, message?: string) => logger.warn(message ?? 'Access code rate limit warning', error),
      error: (error: unknown, message?: string) => logger.error(message ?? 'Access code rate limit error', error),
    },
    standardHeaders: true,
    legacyHeaders: false,
    // trust proxy is on for the session cookie; the key is the IDAM user, not the address it would affect.
    validate: { trustProxy: false },
    handler: (req: Request, _res: Response, next: NextFunction) => {
      const resetTime = (req as AugmentedRequest).rateLimit?.resetTime?.getTime() ?? Date.now() + windowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((resetTime - Date.now()) / 1000));

      logger.warn(`Access code attempts limit reached for ${rateLimitKey(req)}; retry after ${retryAfterSeconds}s`);
      next(new HTTPError('Too many access code attempts', 429, String(retryAfterSeconds)));
    },
  });
}
