import { type OrderedListBuilder } from '@hmcts-cft/docweave';

import { formatTime, formatTimeEstimate, parseTime, timeEstimateOf } from '../../../../utils/makeOrderFormat';
import { type OrderData } from '../data';

import { date, joinList, partyLabels, sentenceCase, value, values } from './common';

/** When the hearing is, after what the order says happens to its subject, as in "adjourned to" or "listed … on". */
const WHEN: Record<string, string> = {
  'next-list': 'the next available possession list after ',
  'next-date': 'the next available date (non-possession list) after ',
  specific: '',
};

/** What each direction asks the party to submit to the Court and all other parties. */
const DIRECTIONS: Record<string, { party: 'claimant' | 'defendant'; text: string }> = {
  defence: { party: 'defendant', text: 'a defence' },
  counterclaim: {
    party: 'defendant',
    text: 'a defence and any counterclaim, having paid any court fees which are due,',
  },
  'claimant-reply': { party: 'claimant', text: 'a defence to the counterclaim and any reply' },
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
  const held = formats ? values(data, `${prefix}-format`).filter(format => FORMATS[format]) : [];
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
    if (when === 'specific') {
      const time = parseTime(value(data, `${prefix}-specific-time`));
      content.text(' at ').fact(`${ids}-hearing-time`, time ? formatTime(time) : '[hearing time not provided]', {
        sourceId: `${prefix}-specific-time`,
      });
    }
    content
      .text(' with a time estimate of ')
      .fact(`${ids}-time-estimate`, timeEstimate(data, prefix), { sourceId: `${prefix}-time-estimate-group` })
      .text('.');
    if (held.length) {
      content.text(' The hearing will be ').fact(
        `${ids}-format`,
        joinList(
          held.map(format => FORMATS[format]),
          'or'
        ),
        { sourceId: `${prefix}-format-group` }
      );
      content.text('.');
    }
    if (when !== 'specific') {
      content.text(' Further details of the hearing will be provided by the Court.');
    }
  });
  const directions = values(data, `${prefix}-directions`);
  for (const [direction, { party, text }] of Object.entries(DIRECTIONS)) {
    if (directions.includes(direction)) {
      list.item(`${ids}-${direction}`, content => {
        content
          .text(`${sentenceCase(labels[party])} must submit ${text} to the Court and all other parties by 4pm on `)
          .fact(`${ids}-${direction}-date`, date(data, `${prefix}-${direction}-date`), {
            sourceId: `${prefix}-${direction}-date`,
          })
          .text('.');
      });
    }
  }
}
