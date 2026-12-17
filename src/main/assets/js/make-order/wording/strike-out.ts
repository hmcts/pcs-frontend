import { type OrderedListBuilder } from '@hmcts-cft/docweave';

import { type OrderData } from '../data';

import { partyLabels, possessive, selectedControlId, sentenceCase, value, values } from './common';

const OUTCOMES: Record<string, string> = {
  'struck-out': 'struck out',
  dismissed: 'dismissed',
};

/**
 * "The Claimant's claim is struck out." A counterclaim is the Defendant's where there is one; with several, the order
 * says "The counterclaim", as the spec has it. Only the outcome is a fact, so the judge can edit the words around it.
 */
export function addStrikeOutDismissalClauses(list: OrderedListBuilder, data: OrderData): void {
  const { claimant, defendant } = partyLabels(data);
  const owners: Record<string, string> = {
    claim: `${sentenceCase(possessive(claimant))} claim is`,
    counterclaim:
      data.defendants.length > 1 ? 'The counterclaim is' : `${sentenceCase(possessive(defendant))} counterclaim is`,
  };
  const subjects = values(data, 'strike-subjects');
  const outcomes = ['claim', 'counterclaim']
    .filter(subject => subjects.includes(subject) && OUTCOMES[value(data, `strike-${subject}-outcome`)])
    .map(subject => ({ subject, field: `strike-${subject}-outcome` }));

  for (const { subject, field } of outcomes) {
    list.item(`${subject}-outcome`, content => {
      content
        .text(`${owners[subject]} `)
        .fact('outcome', OUTCOMES[value(data, field)], { sourceId: selectedControlId(data, field) })
        .text('.');
    });
  }
}
