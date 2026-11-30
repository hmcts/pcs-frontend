import { type DocBuilder, type OrderedListBuilder } from '@hmcts-cft/docweave';

import { parseMoney } from '../../../../utils/makeOrderFormat';
import { type OrderData } from '../data';

import {
  type PaymentTerm,
  addCosts,
  addPaymentTerm,
  addPossessionDeadline,
  caseManCosts,
  hasCosts,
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
  return [
    ...(oneOff
      ? [
          {
            kind: 'one-off' as const,
            lead: 'payment of £',
            afterAmount: ` to ${claimant}`,
            fields: { amount: 'suspended-oneoff-amount', date: 'suspended-oneoff-date' },
            facts: 'suspended-one-off',
          },
        ]
      : []),
    ...(chosen.includes('instalments')
      ? [
          {
            kind: 'instalments' as const,
            lead: `${oneOff ? 'and the balance by ' : ''}payments of £`,
            afterAmount: ` to ${claimant}`,
            fields: {
              amount: 'suspended-instalment-amount',
              frequency: 'suspended-instalment-frequency',
              date: 'suspended-instalment-date',
            },
            facts: 'suspended-instalment',
          },
        ]
      : []),
  ];
}

/**
 * The opening of a suspended possession order, a list of its own: possession, any money clause, then the condition
 * possession is suspended on, with the payments it asks for as sub-items. An unnumbered paragraph follows, saying what
 * payments go to first, and the claim's clauses number on after it (addSuspendedClauses).
 */
export function addSuspendedOpening(order: DocBuilder, data: OrderData): void {
  const address = data.propertyAddress || '[property address not provided]';
  const { claimant, defendant, defendantVerb } = partyLabels(data);
  const options = values(data, 'suspended-options');
  const judgment = options.includes('money-judgment-arrears');
  const terms = paymentTerms(data, claimant);

  order.orderedList('suspended-clauses', list => {
    list.item('suspended-possession', content => {
      content
        .text(`${sentenceCase(defendant)} must leave and give up possession of `)
        .fact('suspended-address', address)
        .text(` to ${claimant} on or before `);
      addPossessionDeadline(content, data, 'suspended-deadline', 'suspended-by-date', 'suspended-by-time');
      content.text('.');
    });

    if (options.includes('money-claim-adjourned')) {
      list.item('suspended-money-claim-adjourned', 'The money claim is adjourned generally with liberty to restore.');
    } else if (judgment) {
      list.item('suspended-money-judgment', content => {
        content
          .text(`Judgment is entered for ${claimant} against ${defendant} in the sum of £`)
          .fact('suspended-money-judgment-amount', money(value(data, 'suspended-arrears')), {
            sourceId: 'suspended-arrears',
          })
          .text('.');
        if (selected(data, 'suspended-mj-same-terms', 'yes')) {
          content.text(' Enforcement of the money judgment is suspended on the same terms as the possession order.');
        }
      });
    }

    const condition = `${sentenceCase(claimant)} may not enforce the possession order or any money judgment or costs order suspended on the same terms for as long as ${defendant} ${defendantVerb('pays', 'pay')} the current rent when it is due`;
    if (!terms.length) {
      list.item(
        'suspended-condition',
        `${condition} and ${defendantVerb('pays', 'pay')} any money judgment or costs order suspended on those terms.`
      );
      return;
    }
    // Arrears given without a judgment for them are named in the condition, as nothing else orders them.
    const standaloneArrears = !judgment && parseMoney(value(data, 'suspended-arrears')) !== undefined;
    list.item(
      'suspended-condition',
      content => {
        content.text(
          `${condition} and ${defendantVerb('makes', 'make')} the payments listed below towards the arrears`
        );
        if (standaloneArrears) {
          content
            .text(' of £')
            .fact('suspended-arrears', money(value(data, 'suspended-arrears')), { sourceId: 'suspended-arrears' });
        }
        content.text(' and any costs order.');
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
  });

  order.paragraph(
    'suspended-allocation',
    `Any payments made by ${defendant} in addition to the current rent will first reduce the rent arrears and then any costs order suspended on those terms.`
  );
}

/** The claim's clauses after the suspension's: when enforcement ends, then any costs and warrant on notice. */
export function addSuspendedClauses(list: OrderedListBuilder, data: OrderData): void {
  const { claimant, defendant, defendantVerb } = partyLabels(data);
  const costs = caseManCosts(claimant, defendant);
  list.item(
    'suspended-paid-in-full',
    `Once ${defendant} ${defendantVerb('has', 'have')} paid all the sums ordered, ${claimant} may no longer enforce this order.`
  );
  if (hasCosts(data, costs)) {
    list.item('costs', content => addCosts(content, data, costs));
  }
  if (values(data, 'suspended-options').includes('warrant-on-notice')) {
    list.item(
      'suspended-warrant-on-notice',
      'Any application for a warrant of possession must be heard on notice to all parties unless the Court orders otherwise.'
    );
  }
}
