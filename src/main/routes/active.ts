import config from 'config';
import { Application, Request, Response } from 'express';

export default function (app: Application): void {
  app.get('/active', (req: Request, res: Response) => {
    // Only extend a session that has completed sign-in. With rolling sessions, express-session renews the cookie and
    // store expiry of any session on the response, such as one /login saved before sign-in, so detach it first.
    if (!req.session?.user) {
      delete (req as Partial<Request>).session;
      return res.status(401).send('No active session');
    }

    // extend session cookie
    const sessionTimeoutMinutes = config.get<number>('session.timeout.sessionTimeoutMinutes');
    const maxAgeMilliseconds = sessionTimeoutMinutes * 60 * 1000;

    req.session.cookie.expires = new Date(Date.now() + maxAgeMilliseconds);
    req.session.cookie.maxAge = maxAgeMilliseconds;

    // save session
    req.session.save(err => {
      if (err) {
        return res.status(500).send('Failed to extend session');
      }
      res.status(200).send('Session extended');
    });
  });
}
