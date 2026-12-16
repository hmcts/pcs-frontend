/**
 * The judge's answer to a caseworker's query on an order they returned: how the judge dealt with it, and what they
 * wrote back. The make order page holds it in its form; pcs-api keeps it on the Messages tab as the query's reply, and
 * leaves it behind when the order is returned again, so each query is answered afresh.
 */
export const QUERY_OUTCOMES = {
  CHANGED: 'I have changed the order',
  NO_CHANGE: 'No change is needed, the order is right as it is',
  STAFF_TO_CHANGE: 'Court staff can make the change',
} as const;
export type QueryOutcome = keyof typeof QUERY_OUTCOMES;

/** The choices the make order page offers a judge answering a query. */
export const queryOutcomeItems = Object.entries(QUERY_OUTCOMES).map(([value, text]) => ({
  value,
  text,
  hint: value === 'STAFF_TO_CHANGE' ? { text: 'Say in your answer what court staff should change' } : undefined,
}));

export function isQueryOutcome(value: unknown): value is QueryOutcome {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(QUERY_OUTCOMES, value);
}

/** The judge's answer the order went back with, as the caseworker reviewing it reads it, if it has one. */
export function queryAnswer(formData: Record<string, unknown>): { outcome: string; answer: string } | undefined {
  const outcome = formData['query-outcome'];
  const answer = String(formData['query-answer'] ?? '').trim();
  return isQueryOutcome(outcome) && answer ? { outcome: QUERY_OUTCOMES[outcome], answer } : undefined;
}
