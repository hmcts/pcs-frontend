import { step as eligible } from './eligible';
import { step as taskList } from './task-list';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const stepRegistry: Record<string, StepDefinition> = {
  eligible,
  'task-list': taskList,
};
