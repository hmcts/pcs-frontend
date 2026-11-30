import { type DocBuilder } from '@hmcts-cft/docweave';

import { type OrderData } from '../data';

import {
  SAME_TERMS_COSTS,
  addCosts,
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
import { addEnforcementTransfer } from './enforcement-transfer';
import { addSuspendedPaymentConditions } from './payment-conditions';

export function addSuspendedClauses(order: DocBuilder, data: OrderData): void {
  const address = data.propertyAddress || '[property address not provided]';
  const { claimant, defendant, defendantVerb } = partyLabels(data);
  const options = values(data, 'suspended-options');
  const costs = caseManCosts(claimant, defendant);

  order.orderedList('claim-clauses', list => {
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
    } else if (options.includes('money-judgment-arrears')) {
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

    addSuspendedPaymentConditions(list, data);
  });

  order.paragraph(
    'suspended-payment-allocation',
    `Any payments made by ${defendant} in addition to the current rent will first reduce the rent arrears and then any costs order suspended on those terms.`
  );

  // DocWeave continues the numbering across the unnumbered allocation paragraph. The ending clauses have
  // their own IDs so DocWeave can remove the former list items without trying to move them to a new parent.
  order.orderedList('suspended-ending-clauses', list => {
    list.item(
      'suspended-ending-paid-in-full',
      `Once ${defendant} ${defendantVerb('has', 'have')} paid all the sums ordered, ${claimant} may no longer enforce this order.`
    );

    if (hasCosts(data, costs)) {
      list.item('suspended-ending-costs', content => {
        addCosts(content, data, costs);
        if (SAME_TERMS_COSTS.has(value(data, 'costs-choice'))) {
          content.text(' Enforcement of this costs order is suspended on the same terms as the possession order.');
        }
      });
    }
    if (options.includes('warrant-on-notice')) {
      list.item(
        'suspended-ending-warrant-on-notice',
        'Any application for a warrant of possession must be heard on notice to all parties unless the Court orders otherwise.'
      );
    }
    addEnforcementTransfer(list, data, 'suspended-');
  });
}
