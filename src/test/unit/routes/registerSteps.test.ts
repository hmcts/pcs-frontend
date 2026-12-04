const mockLogger = {
  debug: jest.fn(),
  info: jest.fn(),
};

jest.mock('@modules/logger', () => ({
  Logger: {
    getLogger: jest.fn(() => mockLogger),
  },
}));

const mockGetValidatedLanguage = jest.fn((_req: unknown) => 'en');

jest.mock('@modules/steps/i18n', () => ({
  getValidatedLanguage: jest.fn((req: unknown) => mockGetValidatedLanguage(req)),
}));

jest.mock('@modules/i18n', () => ({
  getValidatedLanguage: jest.fn((req: unknown) => mockGetValidatedLanguage(req)),
}));

const mockStepDependencyCheck = jest.fn((req, res, next) => next());
jest.mock('@modules/steps/flow', () => ({
  stepDependencyCheckMiddleware: jest.fn(() => mockStepDependencyCheck),
}));

const mockXuiUserHeaderMiddleware = jest.fn((req, res, next) => next());
const mockRespondToClaimFeatureMiddleware = jest.fn((req, res, next) => next());
const mockLegalRepresentativeSpecificStepsAccessMiddleware = jest.fn((req, res, next) => next());

jest.mock('../../../main/middleware', () => ({
  oidcMiddleware: jest.fn((req, res, next) => next()),
  citizenOnlyStepsAccessMiddleware: jest.fn((req, res, next) => next()),
  xuiUserHeaderMiddleware: jest.fn((req, res, next) => mockXuiUserHeaderMiddleware(req, res, next)),
  respondToClaimFeatureMiddleware: jest.fn((req, res, next) => mockRespondToClaimFeatureMiddleware(req, res, next)),
  legalRepresentativeSpecificStepsAccessMiddleware: jest.fn((req, res, next) =>
    mockLegalRepresentativeSpecificStepsAccessMiddleware(req, res, next)
  ),
  featureFlagMiddleware: jest.fn((req, res, next) => next()),
  xuiEventCancelMiddleware: jest.fn((req, res, next) => next()),
}));

const mockFlowConfig = {
  basePath: '/respond-to-claim',
  eventId: 'respondPossessionClaim',
  stepOrder: ['protected-step', 'unprotected-step', 'function-controller-step', 'middleware-step'],
  steps: {
    'protected-step': { requiresAuth: true },
    'unprotected-step': { requiresAuth: false },
    'function-controller-step': { requiresAuth: true },
    'middleware-step': { requiresAuth: true },
  },
};

jest.mock('../../../main/steps/respond-to-claim/flow.config', () => ({
  flowConfig: mockFlowConfig,
}));

// Create step objects that will be shared between mock and tests
// These are defined before jest.mock so they're available when the mock factory runs
const protectedStep = {
  url: '/steps/protected',
  name: 'protected-step',
  getController: { get: jest.fn() },
  postController: { post: jest.fn() },
};

const unprotectedStep = {
  url: '/steps/unprotected',
  name: 'unprotected-step',
  getController: { get: jest.fn() },
  postController: { post: jest.fn() },
};

const stepWithFunctionController = {
  url: '/steps/function-controller',
  name: 'function-controller-step',
  getController: jest.fn(() => ({ get: jest.fn() })),
  postController: { post: jest.fn() },
};

const stepWithMiddleware = {
  url: '/steps/with-middleware',
  name: 'middleware-step',
  getController: { get: jest.fn() },
  postController: { post: jest.fn() },
  middleware: [jest.fn((req, res, next) => next())],
};

const allSteps = [protectedStep, unprotectedStep, stepWithFunctionController, stepWithMiddleware];

jest.mock('@steps', () => ({
  journeyRegistry: {
    respondToClaim: {
      name: 'respondToClaim',
      default: {
        flowConfig: {
          basePath: '/respond-to-claim',
          eventId: 'respondPossessionClaim',
          stepOrder: ['protected-step', 'unprotected-step', 'function-controller-step', 'middleware-step'],
          steps: {
            'protected-step': { requiresAuth: true },
            'unprotected-step': { requiresAuth: false },
            'function-controller-step': { requiresAuth: true },
            'middleware-step': { requiresAuth: true },
          },
        },
        stepRegistry: {
          'protected-step': protectedStep,
          'unprotected-step': unprotectedStep,
          'function-controller-step': stepWithFunctionController,
          'middleware-step': stepWithMiddleware,
        },
      },
    },
  },
  getFlowConfigForJourney: jest.fn(() => mockFlowConfig),
  getStepForJourney: jest.fn((_journeyName: string, stepName: string) => {
    return (
      {
        'protected-step': protectedStep,
        'unprotected-step': unprotectedStep,
        'function-controller-step': stepWithFunctionController,
        'middleware-step': stepWithMiddleware,
      }[stepName] || undefined
    );
  }),
  getStepsForJourney: jest.fn((journeyName: string) => {
    if (journeyName === 'respondToClaim') {
      return allSteps;
    }
    return [];
  }),
}));

// Export step objects for use in tests
const mockStepsData = {
  protectedStep,
  unprotectedStep,
  stepWithFunctionController,
  stepWithMiddleware,
  allSteps,
};

import { Application, Request, Response } from 'express';

import {
  citizenOnlyStepsAccessMiddleware,
  featureFlagMiddleware,
  legalRepresentativeSpecificStepsAccessMiddleware,
  oidcMiddleware,
  respondToClaimFeatureMiddleware,
  xuiEventCancelMiddleware,
  xuiUserHeaderMiddleware,
} from '../../../main/middleware';
import { registerSteps } from '../../../main/routes/registerSteps';

import { journeyRegistry } from '@steps';

describe('registerSteps', () => {
  const mockGet = jest.fn();
  const mockPost = jest.fn();

  const app = {
    get: mockGet,
    post: mockPost,
  } as unknown as Application;

  const findRouteHandler = (method: jest.Mock, url: string) => {
    const routeCall = method.mock.calls.find(c => c[0] === url);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return routeCall ? (routeCall[routeCall.length - 1] as (...args: any[]) => any) : null;
  };

  const createMockRequest = (url: string, additionalProps = {}) => ({
    url,
    query: { lang: 'cy' },
    headers: {},
    ...additionalProps,
  });

  const createMockResponse = () => ({});

  const registerAndGetHandler = (url: string) => {
    registerSteps(app);
    return findRouteHandler(mockGet, url);
  };

  const executeHandler = (url: string, reqProps = {}) => {
    const handler = registerAndGetHandler(url);
    const mockReq = createMockRequest(url, reqProps);
    const mockRes = createMockResponse();
    handler!(mockReq, mockRes);
    return { mockReq, mockRes, handler };
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('registers GET and POST with middlewares for protected steps', () => {
    registerSteps(app);

    const protectedGetCall = mockGet.mock.calls.find(call => call[0] === '/steps/protected');
    expect(protectedGetCall).toBeDefined();

    // [url, stepContext, oidc, dependencyCheck, legalRepHeaders, handler]
    expect(protectedGetCall!).toHaveLength(11);
    expect(protectedGetCall![0]).toBe('/steps/protected');
    expect(typeof protectedGetCall![1]).toBe('function');
    expect(protectedGetCall![2]).toBe(oidcMiddleware);
    expect(protectedGetCall![3]).toBe(xuiEventCancelMiddleware);
    expect(protectedGetCall![4]).toBe(mockStepDependencyCheck);
    expect(protectedGetCall![5]).toBe(legalRepresentativeSpecificStepsAccessMiddleware);
    expect(protectedGetCall![6]).toBe(citizenOnlyStepsAccessMiddleware);
    expect(protectedGetCall![7]).toBe(xuiUserHeaderMiddleware);
    expect(protectedGetCall![8]).toBe(respondToClaimFeatureMiddleware);
    expect(protectedGetCall![9]).toBe(featureFlagMiddleware);
    expect(typeof protectedGetCall![10]).toBe('function');

    const protectedPostCall = mockPost.mock.calls.find(call => call[0] === '/steps/protected');
    expect(protectedPostCall).toBeDefined();
    // [url, stepContext, oidc, legalRepHeaders, handler]
    expect(protectedPostCall!).toHaveLength(9);
    expect(protectedPostCall![0]).toBe('/steps/protected');
    expect(typeof protectedPostCall![1]).toBe('function');
    expect(protectedPostCall![2]).toBe(oidcMiddleware);
    expect(protectedPostCall![3]).toBe(legalRepresentativeSpecificStepsAccessMiddleware);
    expect(protectedPostCall![4]).toBe(citizenOnlyStepsAccessMiddleware);
    expect(protectedPostCall![5]).toBe(xuiUserHeaderMiddleware);
    expect(protectedPostCall![6]).toBe(respondToClaimFeatureMiddleware);
    expect(protectedPostCall![7]).toBe(featureFlagMiddleware);
    expect(typeof protectedPostCall![8]).toBe('function');
  });

  it('registers GET and POST without middlewares for unprotected steps', () => {
    registerSteps(app);

    const unprotectedGetCall = mockGet.mock.calls.find(call => call[0] === '/steps/unprotected');
    expect(unprotectedGetCall).toBeDefined();
    // [url, stepContext, dependencyCheck, legalRepHeaders, handler]
    expect(unprotectedGetCall!).toHaveLength(10);
    expect(unprotectedGetCall![0]).toBe('/steps/unprotected');
    expect(typeof unprotectedGetCall![1]).toBe('function');
    expect(unprotectedGetCall![2]).toBe(xuiEventCancelMiddleware);
    expect(unprotectedGetCall![3]).toBe(mockStepDependencyCheck);
    expect(unprotectedGetCall![4]).toBe(legalRepresentativeSpecificStepsAccessMiddleware);
    expect(unprotectedGetCall![5]).toBe(citizenOnlyStepsAccessMiddleware);
    expect(unprotectedGetCall![6]).toBe(xuiUserHeaderMiddleware);
    expect(unprotectedGetCall![7]).toBe(respondToClaimFeatureMiddleware);
    expect(unprotectedGetCall![8]).toBe(featureFlagMiddleware);
    expect(typeof unprotectedGetCall![9]).toBe('function');

    const unprotectedPostCall = mockPost.mock.calls.find(call => call[0] === '/steps/unprotected');
    expect(unprotectedPostCall).toBeDefined();
    // [url, stepContext, legalRepHeaders, handler, respondToClaimFeatureMiddleware]
    expect(unprotectedPostCall!).toHaveLength(8);
    expect(unprotectedPostCall![0]).toBe('/steps/unprotected');
    expect(typeof unprotectedPostCall![1]).toBe('function');
    expect(unprotectedPostCall![2]).toBe(legalRepresentativeSpecificStepsAccessMiddleware);
    expect(unprotectedPostCall![3]).toBe(citizenOnlyStepsAccessMiddleware);
    expect(unprotectedPostCall![4]).toBe(xuiUserHeaderMiddleware);
    expect(unprotectedPostCall![5]).toBe(respondToClaimFeatureMiddleware);
    expect(unprotectedPostCall![6]).toBe(featureFlagMiddleware);
    expect(typeof unprotectedPostCall![7]).toBe('function');
  });

  it('delegates POST handlers to the resolved step definition', () => {
    registerSteps(app);

    const protectedPostCall = mockPost.mock.calls.find(call => call[0] === '/steps/protected');
    // [url, stepContext, oidc, legalRepHeaders, handler] — the last entry is the route handler.
    const handler = protectedPostCall?.[protectedPostCall.length - 1];
    const req = createMockRequest('/steps/protected');
    const res = createMockResponse();
    const next = jest.fn();

    handler(req, res, next);

    expect(mockStepsData.protectedStep.postController.post).toHaveBeenCalledWith(req, res, next);
  });

  it('handles function-based getController', () => {
    const { mockReq, mockRes } = executeHandler('/steps/function-controller');

    const mockGetControllerFn = mockStepsData.stepWithFunctionController.getController as jest.Mock;
    expect(mockGetControllerFn).toHaveBeenCalledWith();

    const returnedController = mockGetControllerFn.mock.results[0].value;
    expect(returnedController.get).toHaveBeenCalledWith(mockReq, mockRes);
  });

  it('includes custom step middleware along with protection middlewares', () => {
    registerSteps(app);

    const stepWithMiddlewareCall = mockGet.mock.calls.find(call => call[0] === '/steps/with-middleware');

    expect(stepWithMiddlewareCall).toBeDefined();
    // [url, stepContext, oidc, dependencyCheck, customMiddleware, legalRepHeaders, handler]
    expect(stepWithMiddlewareCall!).toHaveLength(12);
    expect(stepWithMiddlewareCall![0]).toBe('/steps/with-middleware');
    expect(typeof stepWithMiddlewareCall![1]).toBe('function');
    expect(stepWithMiddlewareCall![2]).toBe(oidcMiddleware);
    expect(stepWithMiddlewareCall![3]).toBe(xuiEventCancelMiddleware);
    expect(stepWithMiddlewareCall![4]).toBe(mockStepDependencyCheck);
    expect(stepWithMiddlewareCall![5]).toBe(mockStepsData.stepWithMiddleware.middleware![0]);
    expect(stepWithMiddlewareCall![6]).toBe(legalRepresentativeSpecificStepsAccessMiddleware);
    expect(stepWithMiddlewareCall![7]).toBe(citizenOnlyStepsAccessMiddleware);
    expect(stepWithMiddlewareCall![8]).toBe(xuiUserHeaderMiddleware);
    expect(stepWithMiddlewareCall![9]).toBe(respondToClaimFeatureMiddleware);
    expect(stepWithMiddlewareCall![10]).toBe(featureFlagMiddleware);
    expect(typeof stepWithMiddlewareCall![11]).toBe('function');
  });

  it('calls getValidatedLanguage for each GET route', () => {
    const additionalProps = {
      language: 'en',
      cookies: { lang: 'en' },
      headers: { 'accept-language': 'en-GB' },
    };

    const { mockReq, mockRes } = executeHandler('/steps/unprotected', additionalProps);

    expect(mockGetValidatedLanguage).toHaveBeenCalledWith(mockReq);
    expect(mockStepsData.unprotectedStep.getController.get).toHaveBeenCalledWith(mockReq, mockRes);
  });

  it('logs language information when handling GET requests', () => {
    const additionalProps = {
      language: 'en',
      cookies: { lang: 'en' },
      headers: { 'accept-language': 'en-GB' },
    };

    executeHandler('/steps/unprotected', additionalProps);

    expect(mockLogger.debug).toHaveBeenCalledWith('Language information', {
      url: '/steps/unprotected',
      step: 'unprotected-step',
      journey: 'respondToClaim',
      validatedLang: 'en',
      reqLanguage: 'en',
      langCookie: 'en',
      langQuery: 'cy',
      headers: {
        'accept-language': 'en-GB',
      },
    });
  });

  it('sets res.locals.step with the step name and journey on every step request', () => {
    registerSteps(app);

    const protectedGetCall = mockGet.mock.calls.find(call => call[0] === '/steps/protected');
    const stepContextMiddleware = protectedGetCall![1] as (
      req: unknown,
      res: { locals: Record<string, unknown> },
      next: () => void
    ) => void;
    const res = { locals: {} as Record<string, unknown> };
    const next = jest.fn();

    stepContextMiddleware({}, res, next);

    expect(res.locals.step).toEqual({ name: 'protected-step', journey: 'respondToClaim' });
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('logs successful registration with counts', () => {
    registerSteps(app);

    expect(mockLogger.info).toHaveBeenCalledWith('Steps registered successfully', {
      totalJourneys: 1,
      totalSteps: 4,
      totalProtectedSteps: 3, // protected-step, function-controller-step, middleware-step (unprotected-step has requiresAuth: false)
    });
  });

  it('only registers routes for steps with controllers', () => {
    const testApp = {
      get: jest.fn(),
      post: jest.fn(),
    } as unknown as Application;

    const stepWithoutControllers = {
      url: '/steps/no-controllers',
      name: 'no-controllers',
    };

    jest.doMock('../../../main/steps', () => ({
      journeyRegistry: {
        respondToClaim: {
          name: 'respondToClaim',
          default: {
            flowConfig: {
              basePath: '/respond-to-claim',
              eventId: 'respondPossessionClaim',
              stepOrder: ['no-controllers'],
              steps: {
                'no-controllers': { requiresAuth: true },
              },
            },
            stepRegistry: {
              'no-controllers': stepWithoutControllers,
            },
          },
        },
      },
      getStepsForJourney: jest.fn(() => [stepWithoutControllers]),
    }));

    jest.resetModules();
    const { registerSteps: registerStepsNew } = require('../../../main/routes/registerSteps');

    registerStepsNew(testApp);

    expect(testApp.get).not.toHaveBeenCalled();
    expect(testApp.post).not.toHaveBeenCalled();
  });

  it("gates a journey's steps with its own featureMiddleware instead of respondToClaimFeatureMiddleware", () => {
    const journeyFeatureMiddleware = jest.fn((_req, _res, next) => next());
    journeyRegistry.respondToClaim.featureMiddleware = journeyFeatureMiddleware;

    try {
      registerSteps(app);
    } finally {
      delete journeyRegistry.respondToClaim.featureMiddleware;
    }

    const getCall = mockGet.mock.calls.find(call => call[0] === '/steps/protected');
    const postCall = mockPost.mock.calls.find(call => call[0] === '/steps/protected');
    expect(getCall).toContain(journeyFeatureMiddleware);
    expect(getCall).not.toContain(respondToClaimFeatureMiddleware);
    expect(postCall).toContain(journeyFeatureMiddleware);
    expect(postCall).not.toContain(respondToClaimFeatureMiddleware);
  });

  it('should throw error when specific journey not found in registry', () => {
    const testApp = {
      get: jest.fn(),
      post: jest.fn(),
    } as unknown as Application;

    expect(() => registerSteps(testApp, 'nonExistentJourney')).toThrow(
      "Journey 'nonExistentJourney' not found in registry. Available journeys: respondToClaim"
    );
  });

  it('should register only specific journey when provided', () => {
    const testApp = {
      get: jest.fn(),
      post: jest.fn(),
    } as unknown as Application;

    registerSteps(testApp, 'respondToClaim');

    expect(testApp.get).toHaveBeenCalled();
    expect(testApp.post).toHaveBeenCalled();
    expect(mockLogger.debug).toHaveBeenCalledWith('Registering steps for journey: respondToClaim', {
      journeyName: 'respondToClaim',
      stepCount: 4,
    });
  });
});

describe('registerAllJourneys', () => {
  let app: Application;
  let mockUse: jest.Mock;
  let mockParam: jest.Mock;

  const mockCaseReferenceParamMiddleware = jest.fn((req, res, next) => next());
  const mockRequireEventAccessHandler = jest.fn((req, res, next) => next());
  const mockRequireEventAccess = jest.fn(() => mockRequireEventAccessHandler);

  beforeEach(() => {
    jest.clearAllMocks();

    mockUse = jest.fn();
    mockParam = jest.fn();

    app = {
      use: mockUse,
      param: mockParam,
    } as unknown as Application;

    jest.doMock('../../../main/middleware', () => ({
      oidcMiddleware: jest.fn((req, res, next) => next()),
      caseReferenceParamMiddleware: mockCaseReferenceParamMiddleware,
      requireEventAccess: mockRequireEventAccess,
      legalRepresentativeSpecificStepsAccessMiddleware: jest.fn((req, res, next) => next()),
      citizenOnlyStepsAccessMiddleware: jest.fn((req, res, next) => next()),
      featureFlagMiddleware: jest.fn((req, res, next) => next()),
      xuiUserHeaderMiddleware: jest.fn((req, res, next) => next()),
      respondToClaimFeatureMiddleware: jest.fn((req, res, next) => next()),
    }));
  });

  it('should register all journeys from registry', () => {
    jest.resetModules();
    const { registerAllJourneys } = require('../../../main/routes/registerSteps');

    registerAllJourneys(app);

    expect(mockUse).toHaveBeenCalledWith(expect.any(Function));
    expect(mockLogger.info).toHaveBeenCalledWith('Auto-registering all journeys from registry');
    expect(mockLogger.info).toHaveBeenCalledWith("Journey 'respondToClaim' auto-registered and mounted");
    expect(mockLogger.info).toHaveBeenCalledWith('All journeys registered successfully');
  });

  it('should create router with mergeParams enabled for each journey', () => {
    jest.resetModules();
    const { registerAllJourneys } = require('../../../main/routes/registerSteps');

    registerAllJourneys(app);

    // Verify that a router was created and mounted
    expect(mockUse).toHaveBeenCalled();
  });

  it('routeMiddleware fires AFTER requireEventAccess loads validatedCase, BEFORE per-step middleware', async () => {
    const callOrder: string[] = [];

    // Mirrors the real middleware: sanitises the param only. It does NOT load the case,
    // so anything stacked on the param callback would run without validatedCase.
    const caseRefMw = jest.fn((req, res, next, value) => {
      req.params.caseReference = value;
      callOrder.push(`caseRef:${!!res.locals.validatedCase}`);
      next();
    });

    const requireEventAccessHandler = jest.fn((req, res, next) => {
      res.locals.validatedCase = { id: req.params.caseReference };
      callOrder.push(`eventAccess:${!!res.locals.validatedCase}`);
      next();
    });

    const tracerMw = jest.fn((req, res, next) => {
      callOrder.push(`tracer:${!!res.locals.validatedCase}`);
      next();
    });

    const stepHandler = jest.fn((req, res) => {
      callOrder.push(`handler:${!!res.locals.validatedCase}`);
      res.end();
    });

    jest.resetModules();
    jest.doMock('../../../main/middleware', () => ({
      oidcMiddleware: jest.fn((req, res, next) => next()),
      caseReferenceParamMiddleware: caseRefMw,
      requireEventAccess: jest.fn(() => requireEventAccessHandler),
      legalRepresentativeSpecificStepsAccessMiddleware: jest.fn((req, res, next) => next()),
      citizenOnlyStepsAccessMiddleware: jest.fn((req, res, next) => next()),
      xuiUserHeaderMiddleware: jest.fn((req, res, next) => next()),
      respondToClaimFeatureMiddleware: jest.fn((req, res, next) => next()),
      featureFlagMiddleware: jest.fn((req, res, next) => next()),
      xuiEventCancelMiddleware: jest.fn((req, res, next) => next()),
    }));

    const testStep = {
      url: '/case/:caseReference/wiring-test/step-a',
      name: 'step-a',
      getController: () => ({ get: stepHandler }),
    };

    jest.doMock('@steps', () => ({
      journeyRegistry: {
        wiringTest: {
          name: 'wiringTest',
          slug: 'wiring-test',
          default: {
            flowConfig: {
              eventId: 'wiringTest',
              basePath: '/case/:caseReference/wiring-test',
              stepOrder: ['step-a'],
              steps: { 'step-a': { requiresAuth: false } },
            },
            stepRegistry: { 'step-a': testStep },
          },
          routeMiddleware: [tracerMw],
        },
      },
      getFlowConfigForJourney: () => ({
        basePath: '/case/:caseReference/wiring-test',
        stepOrder: ['step-a'],
        steps: { 'step-a': { requiresAuth: false } },
      }),
      getStepForJourney: () => testStep,
      getStepsForJourney: () => [testStep],
    }));

    // Capture the journey router as it's mounted via app.use(journeyRouter).
    let capturedRouter: unknown;
    const captureApp = {
      use: jest.fn((router: unknown) => {
        capturedRouter = router;
      }),
      param: jest.fn(),
    } as unknown as Application;

    const { registerAllJourneys } = require('../../../main/routes/registerSteps');
    registerAllJourneys(captureApp);

    expect(capturedRouter).toBeDefined();

    // Fire a request through the captured router by calling .handle() directly.
    // No supertest needed — Express routers expose .handle(req, res, next).
    const req = { url: '/case/abc-999/wiring-test/step-a', method: 'GET' } as unknown as Request;
    const res = { locals: {}, end: jest.fn() } as unknown as Response;

    await new Promise<void>((resolve, reject) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (capturedRouter as any).handle(req, res, (err: unknown) => (err ? reject(err) : resolve()));
      // step handler calls res.end() synchronously, so resolve immediately as a fallback
      setImmediate(() => resolve());
    });

    expect(callOrder).toEqual(['caseRef:false', 'eventAccess:true', 'tracer:true', 'handler:true']);
  });
});
