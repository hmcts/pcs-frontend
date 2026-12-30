import * as englishData from './page-data/lr-page-data';
import * as welshData from './page-data-cy/lr-page-data-cy';

// Only the LR pages that have Welsh data; add a page here when its Welsh data is added
const english = {
  startNow: englishData.startNow,
  selectDefendant: englishData.selectDefendant,
  defendantNameConfirmation: englishData.defendantNameConfirmation,
};
type LRPageKey = keyof typeof english;

const welsh: Record<LRPageKey, object> = { ...welshData };

// Copy property descriptors (not values) so getters stay live
const clone = <T extends object>(source: T): T =>
  Object.defineProperties({}, Object.getOwnPropertyDescriptors(source)) as T;

export const startNow = clone(english.startNow);
export const selectDefendant = clone(english.selectDefendant);
export const defendantNameConfirmation = clone(english.defendantNameConfirmation);

const data: Record<LRPageKey, object> = { startNow, selectDefendant, defendantNameConfirmation };

export function setLRPageDataLanguage(): void {
  const isWelsh = process.env.RUN_E2E_IN_WELSH === 'true' && process.env.WELSH_ENABLED === 'true';

  for (const key of Object.keys(data) as LRPageKey[]) {
    Object.defineProperties(data[key], Object.getOwnPropertyDescriptors(english[key]));
    if (isWelsh) {
      Object.defineProperties(data[key], Object.getOwnPropertyDescriptors(welsh[key]));
    }
  }
}
