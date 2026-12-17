import type { Request } from 'express';

import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
import type { CcdFlagDetailInCollection } from '../../../../main/services/cuiRa/cuiRa.interface';
import { equalityCard, languageUsedCard, supportCard } from '../../../../main/steps/make-a-claim/summary';

const CASE = '1777027600017761';

jest.mock('@modules/steps', () => ({
  getTranslationFunction: () => (key: string) => key.replace(/^makeAClaim:/, ''),
}));

function request(claim: CitizenPossessionClaim): Request {
  return {
    query: {},
    session: { user: { email: 'landlord@example.test' } },
    params: { caseReference: CASE },
    res: {
      locals: { validatedCase: { id: CASE, data: { citizenPossessionClaim: claim } } },
    },
  } as unknown as Request;
}

const openContext = (open: boolean) => ({ equalityOpen: async () => open });

const flag = (name: string, status: string, subTypeValue?: string): CcdFlagDetailInCollection => ({
  id: name,
  value: {
    name,
    name_cy: name,
    status,
    flagCode: 'RA0019',
    subTypeValue,
    path: [],
    dateTimeModified: '',
    dateTimeCreated: '',
    hearingRelevant: 'No',
    availableExternally: 'No',
  },
});

describe('the your support card', () => {
  it('lists each support request still active, by its sub type when it has one', () => {
    const card = supportCard(
      request({
        supportFlags: {
          partyName: 'Billy',
          roleOnCase: 'Claimant',
          details: [
            flag('Step free access', 'Requested'),
            flag('Documents', 'Active', 'Large print'),
            flag('Old', 'Inactive'),
          ],
        },
      })
    );
    expect(card.id).toBe('yourSupport');
    expect(card.rows[0].value.html).toBe('Step free access<br>Large print');
    expect(card.rows[0].actions?.items[0].href).toContain('/your-support');
  });

  it('says no support was requested when there are none', () => {
    expect(supportCard(request({})).rows[0].value.html).toBe('summary.noSupportRequested');
  });
});

describe('the equality and diversity card', () => {
  it('shows Provided after PCQ, and Not provided after a skip, with a Change link while the questions are open', async () => {
    const provided = (await equalityCard(request({ equalityQuestionsChoice: 'CONTINUE' }), openContext(true)))[0];
    expect(provided.rows[0].value.text).toBe('summary.provided');
    expect(provided.rows[0].actions?.items[0].href).toContain('/equality-and-diversity');
    const skipped = (await equalityCard(request({ equalityQuestionsChoice: 'SKIP' }), openContext(true)))[0];
    expect(skipped.rows[0].value.text).toBe('summary.notProvided');
  });

  it('has no Change link once the questions are closed, and no card when PCQ was never offered', async () => {
    const closed = (await equalityCard(request({ equalityQuestionsChoice: 'CONTINUE' }), openContext(false)))[0];
    expect(closed.rows[0].actions).toBeUndefined();
    expect(await equalityCard(request({}), openContext(false))).toEqual([]);
  });
});

describe('the language used card', () => {
  it('shows the language chosen, with a Change link to the question', () => {
    const card = languageUsedCard(request({ languageUsed: 'ENGLISH_AND_WELSH' }));
    expect(card.rows[0].value.text).toBe('values.languageUsed.ENGLISH_AND_WELSH');
    expect(card.rows[0].actions?.items[0].href).toContain('/language-used');
  });
});
