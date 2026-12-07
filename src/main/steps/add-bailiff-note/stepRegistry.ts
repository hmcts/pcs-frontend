import { step as addNote } from './add-note';
import { step as confirmation } from './confirmation';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const stepRegistry = {
  'add-note': addNote,
  confirmation,
} satisfies Record<string, StepDefinition>;

export type StepName = keyof typeof stepRegistry;
