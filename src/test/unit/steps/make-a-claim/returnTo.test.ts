import type { Request } from 'express';

import {
  cardsReturningTo,
  returnToOf,
  stepNameOfUrl,
  withReturnTo,
} from '../../../../main/steps/make-a-claim/returnTo';

const requestWith = (returnTo: unknown) => ({ query: { returnTo } }) as unknown as Request;

describe('returnToOf', () => {
  it.each([
    ['claimant-cya', 'claimant-cya'],
    ['defendant-cya', 'defendant-cya'],
    ['check-your-answers', 'check-your-answers'],
    ['rent-summary', 'rent-summary'],
    ['https://example.com', undefined],
    ['/case/1/make-a-claim/claimant-cya', undefined],
    [['arrears-cya', 'x'], 'arrears-cya'],
    [undefined, undefined],
  ])('reads %p as %p', (value, expected) => {
    expect(returnToOf(requestWith(value))).toBe(expected);
  });
});

describe('withReturnTo', () => {
  it('keeps the other query parameters and the fragment', () => {
    expect(withReturnTo('/case/1/make-a-claim/ground-reason?ground=GROUND_1#groundReason', 'tenancy-cya')).toBe(
      '/case/1/make-a-claim/ground-reason?ground=GROUND_1&returnTo=tenancy-cya#groundReason'
    );
  });

  it('replaces a returnTo already on the link', () => {
    expect(withReturnTo('/a/b?returnTo=claimant-cya', 'defendant-cya')).toBe('/a/b?returnTo=defendant-cya');
  });
});

describe('stepNameOfUrl', () => {
  it('is the last path segment', () => {
    expect(stepNameOfUrl('/case/1/make-a-claim/defendant-cya?returnTo=x')).toBe('defendant-cya');
  });
});

describe('cardsReturningTo', () => {
  it('adds returnTo to every row action and leaves rows without actions alone', () => {
    const cards = cardsReturningTo(
      [
        {
          id: 'defendants',
          title: 'About the defendants',
          rows: [
            { key: { text: 'Property' }, value: { text: '1 Road' } },
            {
              key: { text: 'Defendant 2 name' },
              value: { text: 'Alex Jones' },
              actions: {
                items: [
                  { href: '/a/defendant-name?index=1', text: 'Change', visuallyHiddenText: 'Defendant 2 name' },
                  { href: '/a/remove-defendant?id=two', text: 'Remove', visuallyHiddenText: 'Defendant 2 name' },
                ],
              },
            },
          ],
        },
      ],
      'defendant-cya'
    );
    expect(cards[0].rows[0]).toEqual({ key: { text: 'Property' }, value: { text: '1 Road' } });
    expect(cards[0].rows[1].actions?.items.map(item => item.href)).toEqual([
      '/a/defendant-name?index=1&returnTo=defendant-cya',
      '/a/remove-defendant?id=two&returnTo=defendant-cya',
    ]);
  });
});
