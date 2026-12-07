import { CcdCollectionItem, CcdParty } from '@services/ccdCase.interface';
import { toPartyDisplayNames } from '@utils/partyNameUtils';

describe('toPartyDisplayNames', () => {
  it('returns empty array when input is empty', () => {
    expect(toPartyDisplayNames([])).toEqual([]);
  });

  it('displays parties where the name is not known as Persons unknown', () => {
    const ccdPartyCollection: CcdCollectionItem<CcdParty>[] = [
      {
        value: {
          nameKnown: 'NO',
          orgName: 'should be ignored',
          firstName: 'should be ignored',
          lastName: 'should be ignored',
        },
      },
    ];

    expect(toPartyDisplayNames(ccdPartyCollection)).toEqual(['Persons unknown']);
  });

  it('displays parties org names over first and last name when present', () => {
    const ccdPartyCollection: CcdCollectionItem<CcdParty>[] = [
      {
        value: {
          orgName: 'Some organisation name',
          firstName: 'should be ignored',
          lastName: 'should be ignored',
        },
      },
    ];

    expect(toPartyDisplayNames(ccdPartyCollection)).toEqual(['Some organisation name']);
  });

  it('displays parties first and last name when org name not present', () => {
    const ccdPartyCollection: CcdCollectionItem<CcdParty>[] = [
      {
        value: {
          orgName: undefined,
          firstName: 'Tommy',
          lastName: 'Tester',
        },
      },
    ];

    expect(toPartyDisplayNames(ccdPartyCollection)).toEqual(['Tommy Tester']);
  });

  it('displays a line for every party', () => {
    const ccdPartyCollection: CcdCollectionItem<CcdParty>[] = [
      {
        value: {
          nameKnown: 'NO',
        },
      },
      {
        value: {
          firstName: 'Tommy',
          lastName: 'Tester',
        },
      },
      {
        value: {
          orgName: 'Some organisation name',
        },
      },
      {
        value: {
          nameKnown: 'NO',
        },
      },
    ];

    expect(toPartyDisplayNames(ccdPartyCollection)).toEqual([
      'Persons unknown',
      'Tommy Tester',
      'Some organisation name',
      'Persons unknown',
    ]);
  });
});
