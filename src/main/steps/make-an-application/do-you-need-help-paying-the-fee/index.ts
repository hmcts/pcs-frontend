import { Request } from 'express';

import { createFormStep, getFormData } from '../../../modules/steps';
import { helpWithFeesNeededField } from '../../utils/helpWithFeesFields';
import { flowConfig } from '../flow.config';
import { getSuspendApplicationFee } from '../suspendFee';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import { FeeType, getFee } from '@services/feeLookupService';

export const step: StepDefinition = createFormStep({
  stepName: 'do-you-need-help-paying-the-fee',
  journeyFolder: 'makeAnApplication',
  stepDir: __dirname,
  flowConfig,
  customTemplate: `${__dirname}/doYouNeedHelpPayingTheFee.njk`,
  fields: [helpWithFeesNeededField()],
  translationKeys: {
    pageTitle: 'pageTitle',
    caption: 'caption',
    heading: 'heading',
    itUsuallyCostsToApply: 'itUsuallyCostsToApply',
    youHaveAlreadyToldTheOtherParty: 'youHaveAlreadyToldTheOtherParty',
    theyDidNotAgreeToIt: 'theyDidNotAgreeToIt',
    youWillSeeTheFinalApplicationFee: 'youWillSeeTheFinalApplicationFee',
    youMayBeAbleToGetHelp: 'youMayBeAbleToGetHelp',
    areOnCertainBenefits: 'areOnCertainBenefits',
    haveLittleOrNoSavings: 'haveLittleOrNoSavings',
    haveLowIncome: 'haveLowIncome',
    itCostsToApplyToSuspend: 'itCostsToApplyToSuspend',
  },
  extendGetContent: async (_req: Request) => {
    const isSuspend = getFormData(_req, 'choose-an-application').typeOfApplication === 'SUSPEND';
    if (isSuspend) {
      const suspendFee = await getSuspendApplicationFee();
      return {
        isSuspend,
        suspendFee,
      };
    }

    const standardFeePromise = getFee(FeeType.genAppStandardFee);
    const maxFeePromise = getFee(FeeType.genAppMaxFee);
    const [standardFee, maxFee] = await Promise.all([standardFeePromise, maxFeePromise]);
    return {
      isSuspend,
      standardFee,
      maxFee,
    };
  },
});
