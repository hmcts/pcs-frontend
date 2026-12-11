import { type OrderedListBuilder } from '@hmcts-cft/docweave';

import { parseMoney } from '../../../../utils/makeOrderFormat';
import { type OrderData } from '../data';

import {
  type PaymentTerm,
  addCosts,
  addPaymentTerm,
  addPossessionDeadline,
  caseManCosts,
  costsSuspended,
  hasCosts,
  joinList,
  money,
  partyLabels,
  selected,
  sentenceCase,
  value,
  values,
} from './common';

/** The payments the suspension may be conditional on, one-off first, as the sub-items of its condition. */
function paymentTerms(data: OrderData, claimant: string): PaymentTerm[] {
  const chosen = values(data, 'suspended-payment-terms');
  const oneOff = chosen.includes('one-off');
  const terms: PaymentTerm[] = [];
  if (oneOff) {
    terms.push({
      kind: 'one-off',
      lead: 'payment of £',
      afterAmount: ` to ${claimant}`,
      fields: { amount: 'suspended-oneoff-amount', date: 'suspended-oneoff-date' },
      facts: 'suspended-one-off',
    });
  }
  if (chosen.includes('instalments')) {
    terms.push({
      kind: 'instalments',
      lead: `${oneOff ? 'and the balance by ' : ''}payments of £`,
      afterAmount: ` to ${claimant}`,
      fields: {
        amount: 'suspended-instalment-amount',
        frequency: 'suspended-instalment-frequency',
        date: 'suspended-instalment-date',
      },
      facts: 'suspended-instalment',
    });
  }
  return terms;
}

/**
 * A suspended possession order: possession, the condition possession is suspended on, with the payments it asks for
 * as sub-items, any money clause, any costs, when enforcement ends, then any warrant on notice. The condition is
 * possession's alone: a money judgment or costs suspended on the same terms say so in their own clauses.
 */
export function addSuspendedClauses(list: OrderedListBuilder, data: OrderData): void {
  const address = data.propertyAddress || '[property address not provided]';
  const { claimant, defendant, defendantVerb } = partyLabels(data);
  const options = values(data, 'suspended-options');
  const judgment = options.includes('money-judgment-arrears');
  const judgmentSuspended = judgment && selected(data, 'suspended-mj-same-terms', 'yes');
  const terms = paymentTerms(data, claimant);
  const costs = caseManCosts(claimant, defendant);

  list.item('suspended-possession', content => {
    content
      .text(`${sentenceCase(defendant)} must leave and give up possession of `)
      .fact('suspended-address', address)
      .text(` to ${claimant} on or before `);
    addPossessionDeadline(content, data, 'suspended-deadline', 'suspended-by-date', 'suspended-by-time');
    content.text('.');
  });

  const condition = `${sentenceCase(claimant)} may not enforce the possession order for as long as ${defendant} ${defendantVerb('pays', 'pay')} the current rent when it is due`;
  if (terms.length) {
    list.item(
      'suspended-condition',
      content => {
        content.text(
          `${condition} and ${defendantVerb('makes', 'make')} the following payments${costsSuspended(data) ? ', first' : ''} towards the arrears`
        );
        // Arrears given without a judgment for them are named in the condition, as nothing else orders them.
        if (!judgment && parseMoney(value(data, 'suspended-arrears')) !== undefined) {
          content
            .text(' of £')
            .fact('suspended-arrears', money(value(data, 'suspended-arrears')), { sourceId: 'suspended-arrears' });
        }
        content.text(costsSuspended(data) ? ' and then towards the costs order:' : ':');
      },
      item => {
        item.orderedList('suspended-payment-terms', subList => {
          for (const term of terms) {
            subList.item(term.facts, content => {
              addPaymentTerm(content, data, term);
              content.text(';');
            });
          }
        });
      }
    );
  } else {
    // With no payments set, what is suspended with possession is still to be paid.
    const debts = [
      ...(judgmentSuspended ? ['the money judgment'] : []),
      ...(costsSuspended(data) ? ['the costs order'] : []),
    ];
    list.item(
      'suspended-condition',
      `${condition}${debts.length ? ` and ${defendantVerb('pays', 'pay')} ${joinList(debts)}` : ''}.`
    );
  }

  if (options.includes('money-claim-adjourned')) {
    list.item('suspended-money-claim-adjourned', 'The money claim is adjourned generally.');
  } else if (judgment) {
    list.item('suspended-money-judgment', content => {
      content
        .text(`Judgment is entered for ${claimant} against ${defendant} in the sum of £`)
        .fact('suspended-money-judgment-amount', money(value(data, 'suspended-arrears')), {
          sourceId: 'suspended-arrears',
        })
        .text('.');
      if (judgmentSuspended) {
        content.text(
          ` The judgment may not be enforced while ${defendant} ${defendantVerb('makes', 'make')} the required payments set out above.`
        );
      }
    });
  }

  if (hasCosts(data, costs)) {
    list.item('costs', content => addCosts(content, data, costs));
  }
  list.item(
    'suspended-paid-in-full',
    `Once ${defendant} ${defendantVerb('has', 'have')} paid all the sums ordered, ${claimant} may no longer enforce this order.`
  );
  if (values(data, 'suspended-options').includes('warrant-on-notice')) {
    list.item(
      'suspended-warrant-on-notice',
      'Any application for a warrant of possession must be heard on notice to all parties unless the Court orders otherwise.'
    );
  }
}
