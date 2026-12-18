import { CcdCollectionItem, CcdParty } from '@services/ccdCase.interface';

/**
 * Formats a CCD collection of CcdParty into an array of display name strings. If the name is unknown
 * then 'Persons unknown' is used for the name. Otherwise, the org name or the
 * first name + last name are used depending on which is set.
 * @param ccdPartyCollection The CCD collection of parties
 */
export function toPartyDisplayNames(ccdPartyCollection: CcdCollectionItem<CcdParty>[]): string[] {
  return ccdPartyCollection
    .map(ccdCollectionItem => ccdCollectionItem.value)
    .map(party => {
      if (party.nameKnown === 'NO') {
        return 'Persons unknown';
      } else if (party.orgName !== undefined) {
        return party.orgName;
      } else {
        return `${party.firstName} ${party.lastName}`;
      }
    });
}
