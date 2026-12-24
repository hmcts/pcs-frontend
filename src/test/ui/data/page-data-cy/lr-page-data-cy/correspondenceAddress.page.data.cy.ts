import { address } from '../../../utils/actions/custom-actions/fetchPINsAndValidateAccessCodeAPI.action';
import { createCaseApiData } from '../../api-data/createCase.api.data';
import { createCaseApiWalesData } from '../../api-data/createCaseWales.api.data';

function getDefaultPostalAddressLR(): string {
  const isWalesJourney = process.env.WALES_POSTCODE && process.env.WALES_POSTCODE.toUpperCase() === 'YES';

  const propertyAddress = isWalesJourney
    ? createCaseApiWalesData.createCasePayload.propertyAddress
    : createCaseApiData.createCasePayload.propertyAddress;

  return [
    propertyAddress.AddressLine1,
    propertyAddress.AddressLine2,
    propertyAddress.AddressLine3,
    propertyAddress.PostTown,
    propertyAddress.County,
    propertyAddress.PostCode,
  ]
    .filter(Boolean)
    .join(', ');
}

export const correspondenceAddress = {
  get correspondenceAddressPostalMainHeader(): string {
    const postalAddress = process.env.CORRESPONDENCE_ADDRESS === 'UNKNOWN' ? getDefaultPostalAddressLR() : address;
    return `Ai ${postalAddress} yw cyfeiriad post y diffynnydd?`;
  },
  correspondenceAddressConfirmHintText: () => `Dyma’r cyfeiriad a ddarparwyd gan ${process.env.CLAIMANT_NAME}`,
  yesRadioOption: `Ie`,
  noRadioOption: `Na`,
  backLink: `Yn ôl`,
  saveAndContinueButton: `Cadw a pharhau`,
  saveForLaterButton: `Cadw at hwyrach ymlaen`,
  sectionHiddenTitle: `Rhowch gyfeiriad gohebiaeth`,
  enterUKPostcodeHiddenTextLabel: `Nodwch god post yn y DU`,
  findAddressHiddenButton: `Dod o hyd i gyfeiriad`,
  enterAddressManuallyHiddenLink: `Teipiwch gyfeiriad â llaw`,
  addressSelectHiddenLabel: `Dewiswch gyfeiriad`,
  whatsYourAddressHiddenQuestion: `Beth yw cyfeiriad post y diffynnydd?`,
  addressLine1HiddenTextLabel: `Llinell cyfeiriad 1`,
  addressLine2HiddenTextLabel: `Llinell cyfeiriad 2 (dewisol)`,
  townOrCityHiddenTextLabel: `Tref neu ddinas`,
  countyHiddenTextLabel: `Sir (dewisol)`,
  postcodeHiddenTextLabel: `Cod post`,
  addressIndex: 1,
  addressLine2TextInput: `address2`,
  englandAddressLine1TextInput: `1 Second Avenue`,
  englandTownOrCityTextInput: `London`,
  englandCountyTextInput: `Greater London`,
  englandPostcodeTextInput: `W3 7RX`,
  walesAddressLine1TextInput: `2 Pentre Street`,
  walesTownOrCityTextInput: `Caerdydd`,
  walesCountyTextInput: `Cardiff`,
  walesPostcodeTextInput: `CF11 6QX`,
  thereIsAProblemErrorMessageHeader: `There is a problem`,
  pleaseConfirmDefendantAddressErrorMessage: `Please confirm the defendant’s address by selecting the options below`,
  postCodeNotFoundErrorMessage: `Postcode not found. Please check and try again.`,
  pleaseSelectAnAddressErrorMessage: `Please select an address`,
  enterAddressLine1ErrorMessage: `Enter address line 1, typically the building and street`,
  enterTownOrCityErrorMessage: `Enter town or city`,
  enterValidUkPostcodeErrorMessage: `Enter a valid UK postcode`,
};
