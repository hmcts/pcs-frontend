import { type OrderedListBuilder } from '@hmcts-cft/docweave';

import {
  formatTime,
  formatTimeEstimate,
  parseTime,
  timeEstimateOf,
  timeEstimateTyped,
} from '../../../../utils/makeOrderFormat';
import { type OrderData } from '../data';

import { date, partyLabels, sentenceCase, value, values } from './common';

/** When the hearing is, after what the order says happens to its subject, as in "adjourned to" or "listed … on". */
const WHEN: Record<string, string> = {
  'next-list': 'the next available possession list after ',
  'next-date': 'the next available date (non-possession list) after ',
  specific: '',
};

/** What each direction asks the party to submit to the Court, and whether a court fee may be due. */
const DIRECTIONS: Record<string, { party: 'claimant' | 'defendant'; text: string; fees?: boolean }> = {
  defence: { party: 'defendant', text: 'a defence' },
  counterclaim: { party: 'defendant', text: 'a defence and any counterclaim', fees: true },
  'claimant-reply': { party: 'claimant', text: 'a defence to the counterclaim and any reply to the defence' },
};

const FORMATS: Record<string, string> = {
  'in-person': 'in person',
  video: 'by video',
  telephone: 'by telephone',
};

function timeEstimate(data: OrderData, prefix: string): string {
  const estimate = timeEstimateOf(name => value(data, name), prefix);
  return estimate ? formatTimeEstimate(estimate) : '[time not provided]';
}

/**
 * The clauses listing a hearing, from the listing questions the form asks with the prefix: when it is and for
 * how long, then any directions before it. The order says what happens to the subject, as in "The hearing is
 * adjourned to "; ids names the clauses and facts, as the adjournment order always has. With formats, it says how
 * the hearing will be held, as the judge chose.
 */
export function addListing(
  list: OrderedListBuilder,
  data: OrderData,
  prefix: string,
  ids: string,
  happens: string,
  { formats = false } = {}
): void {
  const labels = partyLabels(data);
  const when = value(data, `${prefix}-when`);
  const held = formats ? FORMATS[value(data, `${prefix}-format`)] : undefined;
  // Only a specific date has a time, which the judge may not know yet.
  const time = when === 'specific' ? value(data, `${prefix}-specific-time`) : '';
  list.item(`${ids}-listing`, content => {
    if (!Object.keys(WHEN).includes(when)) {
      content.text(happens).fact(`${ids}-listing-option`, '[listing option not selected]', {
        sourceId: `${prefix}-when`,
      });
      return;
    }

    content.text(`${happens}${WHEN[when]}`).fact(`${ids}-hearing-date`, date(data, `${prefix}-hearing-date-${when}`), {
      sourceId: `${prefix}-hearing-date-${when}`,
    });
    if (time) {
      const parsed = parseTime(time);
      content.text(' at ').fact(`${ids}-hearing-time`, parsed ? formatTime(parsed) : '[hearing time not provided]', {
        sourceId: `${prefix}-specific-time`,
      });
    }
    // The next possession list needs no time estimate, so says none unless one is typed; any other listing says one.
    if (when !== 'next-list' || timeEstimateTyped(name => value(data, name), prefix)) {
      content
        .text(' with a time estimate of ')
        .fact(`${ids}-time-estimate`, timeEstimate(data, prefix), { sourceId: `${prefix}-time-estimate-group` });
    }
    content.text('.');
    if (held) {
      content
        .text(' The hearing will be ')
        .fact(`${ids}-format`, held, { sourceId: `${prefix}-format-group` })
        .text('.');
    }
    if (when !== 'specific') {
      content.text(' Further details of the hearing will be provided by the Court.');
    }
  });
  const directions = values(data, `${prefix}-directions`);
  for (const [direction, { party, text, fees }] of Object.entries(DIRECTIONS)) {
    if (directions.includes(direction)) {
      const must = `${sentenceCase(labels[party])} must`;
      list.item(`${ids}-${direction}`, content => {
        content
          .text(`${must}, by 4pm on `)
          .fact(`${ids}-${direction}-date`, date(data, `${prefix}-${direction}-date`), {
            sourceId: `${prefix}-${direction}-date`,
          })
          .text(`, submit to the Court ${text}.${fees ? ` ${must} pay any Court fees due.` : ''}`);
      });
    }
  }
}
