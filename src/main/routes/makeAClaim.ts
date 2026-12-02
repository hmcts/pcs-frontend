import type { Application, NextFunction, Request, RequestHandler, Response } from 'express';

import { oidcMiddleware } from '../middleware';
import { MAKE_A_CLAIM_JOURNEY } from '../steps/make-a-claim/flow.config';
import { startFlowConfig } from '../steps/make-a-claim/start/flow.config';
import { startStepRegistry } from '../steps/make-a-claim/start/stepRegistry';
import { stepRegistry } from '../steps/make-a-claim/stepRegistry';

import { stepDependencyCheckMiddleware, withStepContext } from '@modules/steps';
import type { GetController } from '@modules/steps/controller';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import { CcdCaseModel } from '@services/ccdCaseData.model';
import { ccdCaseService } from '@services/ccdCaseService';

function controllerOf(step: StepDefinition): GetController {
  return typeof step.getController === 'function' ? step.getController() : step.getController;
}

/** Mounts the pages asked before a claim exists, each signed in unless its flow says otherwise. */
function registerStartSteps(app: Application): void {
  for (const step of Object.values(startStepRegistry)) {
    const requiresAuth = startFlowConfig.steps[step.name]?.requiresAuth !== false;
    const auth: RequestHandler[] = requiresAuth ? [oidcMiddleware] : [];
    const context = withStepContext({ name: step.name, journey: 'makeAClaim' });
    app.get(
      step.url,
      context,
      ...auth,
      stepDependencyCheckMiddleware(startFlowConfig),
      ...(step.middleware ?? []),
      (req, res) => controllerOf(step).get(req, res)
    );
    if (step.postController) {
      app.post(step.url, context, ...auth, step.postController.post);
    }
  }
}

/** Loads the case a claim page is for, which also confirms the signed-in claimant can see it. */
async function claimCase(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const found = await ccdCaseService.getCaseById(
      req.session.user?.accessToken as string,
      String(req.params.caseReference)
    );
    res.locals.validatedCase = new CcdCaseModel(found);
    next();
  } catch (error) {
    next(error);
  }
}

/** Mounts the pages of a claim once it exists, each signed in and for a case the claimant can see. */
function registerClaimSteps(app: Application): void {
  for (const step of Object.values(stepRegistry)) {
    const context = withStepContext({ name: step.name, journey: MAKE_A_CLAIM_JOURNEY });
    app.get(step.url, context, oidcMiddleware, claimCase, (req, res) => controllerOf(step).get(req, res));
    if (step.postController) {
      app.post(step.url, context, oidcMiddleware, claimCase, step.postController.post);
    }
  }
}

export default function makeAClaimRoutes(app: Application): void {
  registerStartSteps(app);
  registerClaimSteps(app);
}
