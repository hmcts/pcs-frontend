import {
  answerPathForName,
  fieldsForPath,
  pathsRelated,
  polygonPoints,
  regionTop,
} from '@utils/paperClaimReview/linking';
import type { ScanField } from '@utils/paperClaimReview/types';

const field = (key: string, answers: string[], outcome: ScanField['outcome'] = 'EXTRACTED'): ScanField => ({
  key,
  label: key,
  formLabel: null,
  text: null,
  confidence: null,
  outcome,
  regions: [],
  answers,
});

describe('answerPathForName', () => {
  it.each([
    ['propertyAddress-postCode', 'propertyAddress.postCode'],
    ['defendants-1-firstName', 'defendants[1].firstName'],
    ['defendants-0-correspondenceAddress-postCode', 'defendants[0].correspondenceAddress.postCode'],
    ['tenancy-startDate-day', 'tenancy.startDate.day'],
    ['legislativeCountry', 'legislativeCountry'],
  ])('maps %s to %s', (name, path) => {
    expect(answerPathForName(name)).toBe(path);
  });

  it('ignores controls that are not answers', () => {
    expect(answerPathForName('checked')).toBeUndefined();
    expect(answerPathForName('_csrf')).toBeUndefined();
    expect(answerPathForName('action')).toBeUndefined();
  });
});

describe('pathsRelated', () => {
  it('relates a path to itself, its parents and its children only', () => {
    expect(pathsRelated('propertyAddress', 'propertyAddress.postCode')).toBe(true);
    expect(pathsRelated('defendants[0].firstName', 'defendants')).toBe(true);
    expect(pathsRelated('defendants', 'defendants[2].lastName')).toBe(true);
    expect(pathsRelated('rent.amount', 'rent.amount')).toBe(true);
    expect(pathsRelated('rent.amount', 'rent.frequency')).toBe(false);
    expect(pathsRelated('rent', 'rentals')).toBe(false);
  });
});

describe('fieldsForPath', () => {
  const fields = [
    field('ADDRESS', ['propertyAddress']),
    field('RENT', ['rent.amount']),
    field('ARREARS', ['arrearsTotal'], 'MISSING'),
    field('NAME', ['claimantName'], 'UNREADABLE'),
    field('TYPE', ['claimantType'], 'LOW_CONFIDENCE'),
  ];

  it('finds the fields behind a control', () => {
    expect(fieldsForPath(fields, 'propertyAddress.postTown').map(f => f.key)).toEqual(['ADDRESS']);
    expect(fieldsForPath(fields, 'rent.frequency')).toEqual([]);
  });
});

describe('scan helpers', () => {
  it('turns a polygon into points and finds its top', () => {
    const region = { page: 1, polygon: [0.1, 0.2, 0.6, 0.2, 0.6, 0.25, 0.1, 0.25] };
    expect(polygonPoints(region)).toBe('0.1,0.2 0.6,0.2 0.6,0.25 0.1,0.25');
    expect(regionTop(region)).toBe(0.2);
  });
});
