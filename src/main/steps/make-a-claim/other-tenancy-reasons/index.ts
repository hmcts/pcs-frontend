import type { Request } from 'express';

import { readClaim } from '../claimDraft';
import { OTHER_TENANCY_REASON_FIELDS } from '../claimMapping';
import { longTextField } from '../fieldBuilders';
import { FIELD_LIMITS } from '../fieldLimits';
import { createMakeAClaimStep, isRendering } from '../formStep';

import { getTranslationFunction } from '@modules/steps';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import {
  type OtherTenancyReasonGround,
  otherTenancyGroundsNeedingReasons,
} from '@services/citizenPossessionClaim.interface';

const GROUNDS = Object.keys(OTHER_TENANCY_REASON_FIELDS) as OtherTenancyReasonGround[];

const isChosen = (req: Request | undefined, ground: OtherTenancyReasonGround): boolean =>
  req !== undefined && otherTenancyGroundsNeedingReasons(readClaim(req)).includes(ground);

/**
 * One page with a section for each chosen ground but rent arrears, in the grounds page order. Every ground has its
 * field, but only the chosen ones are shown and required.
 */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'other-tenancy-reasons',
  stepDir: __dirname,
  customTemplate: 'make-a-claim/templates/groundSections.njk',
  fields: GROUNDS.map(ground =>
    longTextField(OTHER_TENANCY_REASON_FIELDS[ground], {
      required: (_formData, _allData, req) => isChosen(req, ground),
      maxLength: FIELD_LIMITS.groundReason,
      translationKey: { label: `labels.${OTHER_TENANCY_REASON_FIELDS[ground]}`, hint: 'hint' },
      errorMessage: `errors.${OTHER_TENANCY_REASON_FIELDS[ground]}`,
    })
  ),
  extendGetContent: (req, formContent) => {
    if (!isRendering(formContent)) {
      return {};
    }
    const t = getTranslationFunction(req);
    const chosen = otherTenancyGroundsNeedingReasons(readClaim(req)).map(ground => OTHER_TENANCY_REASON_FIELDS[ground]);
    return {
      fields: formContent.fields.filter(field => chosen.includes(field.name)),
      groundSections: Object.fromEntries(
        GROUNDS.map(ground => [
          OTHER_TENANCY_REASON_FIELDS[ground],
          { heading: t(`sections.${ground}.heading`), question: t(`sections.${ground}.question`) },
        ])
      ),
    };
  },
});
