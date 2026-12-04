import * as path from 'path';

import * as bodyParser from 'body-parser';
import config from 'config';
import cookieParser from 'cookie-parser';
import express from 'express';
import { glob } from 'glob';
import favicon from 'serve-favicon';

import { setupDev } from './development';
import { publicRouter } from './guidance';
import {
  analyticsConsentMiddleware,
  caseReferenceParamMiddleware,
  formBodyMiddleware,
  judgeXuiRedirectMiddleware,
  legalRepresentativeAccessMiddleware,
  makeAClaimPathsFeatureMiddleware,
  pageTrackingUrlMiddleware,
} from './middleware';
import * as modules from './modules';
import { setupErrorHandlers } from './modules/error-handler';
import { securityHeaders } from './modules/helmet';
import { registerAllJourneys } from './routes/registerSteps';

const env = process.env.NODE_ENV || 'development';
const developmentMode = env === 'development';

export const app = express();

app.locals.ENV = env;
// Google Tag Manager and the cookie banner, on every page when tracking is enabled.
app.locals.tracking = {
  enabled: config.get<boolean>('tracking.enabled'),
  gtmContainerId: config.get<string>('tracking.gtmContainerId'),
};

setupDev(app, developmentMode);

app.use(cookieParser());
app.use(analyticsConsentMiddleware);
app.use(favicon(path.join(__dirname, '/public/assets/images/favicon.ico')));
app.use(bodyParser.json());
app.use(formBodyMiddleware);

app.use(securityHeaders(developmentMode));
// Public guidance and the static assets, ahead of the session, IDAM, CSRF and role middleware the modules add.
app.use(publicRouter(path.join(__dirname, 'public')));

modules.modules.forEach(async moduleName => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const moduleInstance = new (modules as any)[moduleName](developmentMode);
  await moduleInstance.enableFor(app);
});

// Serve CFT UI component lib assets directly from node_modules
const cftStylesPath = path.dirname(require.resolve('@hmcts-cft/cft-ui-component-lib/styles/ui-component-lib.css'));
app.use('/assets/ui-component-lib', express.static(cftStylesPath));
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate, no-store');
  next();
});

app.use(pageTrackingUrlMiddleware);
app.use(legalRepresentativeAccessMiddleware);
app.use(judgeXuiRedirectMiddleware);
app.use(makeAClaimPathsFeatureMiddleware);

// param middleware for caseReference
app.param('caseReference', caseReferenceParamMiddleware);

// Auto-register all journeys from the journey registry
// This creates a dedicated router for each journey with journey-specific middleware
registerAllJourneys(app);

// Load all other routes (excluding registerSteps.ts which is called manually above)
glob
  .sync(__dirname + '/routes/**/*.+(ts|js)')
  .filter(filename => !filename.includes('registerSteps'))
  .map(filename => require(filename))
  .forEach(route => route.default(app));

setupErrorHandlers(app, env);
