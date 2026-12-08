import { type DocWeaveDocument, type OrderedListBuilder, buildDoc } from '@hmcts-cft/docweave';

import { type MakeOrderType } from '../../../../utils/makeOrderValidation';
import { type OrderData } from '../data';

import { addAdjournmentClauses } from './adjournment';
import { addApplicationDecisions } from './application';
import { addCosts, addPreamble, caseManCosts, hasCosts, partyLabels } from './common';
import { addEnforcementTransfer } from './enforcement-transfer';
import { addFreeFormClauses } from './free-form';
import { addNoticeStatement } from './notice';
import { addOutrightClauses } from './outright';
import { addStrikeOutDismissalClauses } from './strike-out';
import { addSuspendedClauses, addSuspendedOpening } from './suspended';

/**
 * What each order type orders on the claim. A possession order places its own costs among its clauses; any other puts
 * them straight after its own, so costs always come before the transfer to the High Court. The preview keeps the
 * judge's edits by matching clauses across order types, which it cannot do for clauses that change places, so the
 * other types' costs clause has its own id: a draft saved when it followed the transfer still updates.
 */
const CLAIM_CLAUSES: Record<MakeOrderType, (list: OrderedListBuilder, data: OrderData) => void> = {
  OUTRIGHT_POSSESSION: addOutrightClauses,
  SUSPENDED_POSSESSION: addSuspendedClauses,
  ADJOURNMENT: addAdjournmentClauses,
  STRIKE_OUT_DISMISSAL: addStrikeOutDismissalClauses,
  FREE_FORM: addFreeFormClauses,
  NO_ORDER_ON_CLAIM: () => undefined,
};

const OWN_COSTS: readonly MakeOrderType[] = ['OUTRIGHT_POSSESSION', 'SUSPENDED_POSSESSION'];

/**
 * The order the form's answers make, one document whatever its type: the preamble, a suspended possession order's
 * suspension, the claim's clauses, then each application's. An order that leaves the claim as it is orders the costs
 * of the application, after the decisions. Any order's last numbered clause is what a party may do about it, if it was
 * made on the court's own initiative or without notice.
 */
export function buildOrder(type: MakeOrderType, data: OrderData): DocWeaveDocument {
  const { claimant, defendant } = partyLabels(data);
  const onClaim = type !== 'NO_ORDER_ON_CLAIM';
  const costs = caseManCosts(claimant, defendant, onClaim ? 'claim' : 'application');
  const ordersCosts = !OWN_COSTS.includes(type) && hasCosts(data, costs);

  return buildDoc(order => {
    addPreamble(order, data);
    if (type === 'SUSPENDED_POSSESSION') {
      addSuspendedOpening(order, data);
    }
    order.orderedList('claim-clauses', list => {
      CLAIM_CLAUSES[type](list, data);
      if (onClaim && ordersCosts) {
        list.item('claim-costs', content => addCosts(content, data, costs));
      }
      addEnforcementTransfer(list, data);
    });
    addApplicationDecisions(order, data);
    if (!onClaim && ordersCosts) {
      order.orderedList('application-costs-clauses', list =>
        list.item('application-costs', content => addCosts(content, data, costs))
      );
    }
    addNoticeStatement(order, data);
  });
}
