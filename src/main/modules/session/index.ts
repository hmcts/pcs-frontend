import config from 'config';
import { RedisStore } from 'connect-redis';
import type { Express } from 'express';
import session from 'express-session';
import { Redis } from 'ioredis';

import { Logger } from '@modules/logger';

export function isSecureSession(): boolean {
  return config.get<string>('node-env').toLowerCase() === 'production';
}

export function sessionCookieName(): string {
  const name = config.get<string>('session.cookieName');
  return isSecureSession() ? `__Host-${name}` : name;
}

export class Session {
  logger = Logger.getLogger('session');
  enableFor(app: Express): void {
    const redisConnectionString = config.get<string>('secrets.pcs.redis-connection-string');
    this.logger.info('Connecting to Redis');

    const redis = new Redis(redisConnectionString);

    redis.on('connect', () => {
      this.logger.info('Successfully connected to Redis');
    });

    redis.on('error', (err: typeof Error) => {
      this.logger.error('REDIS ERROR:', err);
    });

    redis.on('ready', () => {
      this.logger.info('Redis client is ready');
    });

    app.locals.redisClient = redis;

    const redisStore = new RedisStore({
      client: redis,
      prefix: config.get('session.prefix') + ':',
      ttl: config.get('session.redis.ttlInSeconds'),
    });

    const secure = isSecureSession();

    const sessionTimeoutMinutes = config.get<number>('session.timeout.sessionTimeoutMinutes');
    const sessionWarningMinutes = config.get<number>('session.timeout.sessionWarningMinutes');
    const checkIntervalSeconds = config.get<number>('session.timeout.checkIntervalSeconds');

    const sessionMiddleware: session.SessionOptions = {
      secret: config.get<string>('secrets.pcs.pcs-session-secret'),
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: {
        sameSite: 'lax',
        secure,
        maxAge: sessionTimeoutMinutes * 60 * 1000,
      },
      name: sessionCookieName(),
      store: redisStore,
    };

    app.set('trust proxy', true);
    app.use(session(sessionMiddleware));

    // Make timeout config available to templates
    app.locals.nunjucksEnv?.addGlobal('sessionTimeout', {
      sessionWarningMinutes,
      sessionTimeoutMinutes,
      checkIntervalSeconds,
    });

    this.logger.info('Session middleware configured with Redis store');
    this.logger.info(
      `Session timeout: ${sessionTimeoutMinutes} minutes, warning at ${sessionWarningMinutes} minutes before expiry`
    );
  }
}
