import { createCaseApiData } from '../api-data';
import { createCaseApiWalesData } from '../api-data/createCaseWales.api.data';

export const taskList = {
  get mainHeader() {
    return process.env.WALES_POSTCODE === 'YES'
      ? `${createCaseApiWalesData.createCasePayload.propertyAddress.AddressLine1}, ${createCaseApiWalesData.createCasePayload.propertyAddress.PostTown}, ${createCaseApiWalesData.createCasePayload.propertyAddress.PostCode}`
      : `${createCaseApiData.createCasePayload.propertyAddress.AddressLine1}, ${createCaseApiData.createCasePayload.propertyAddress.PostTown}, ${createCaseApiData.createCasePayload.propertyAddress.PostCode}`;
  },
  caseNumberParagraph: (): string => `Rhif yr achos: ${process.env.CASE_FID}`,
  iWantToHeader: `Rwyf eisiau ...`, //Might be a bug
  makeAGeneralApplicationLink: `Gwneud cais cyffredinol`,
  informTheCourtLink: `Hysbysu’r llys am seibiant dyledion lle i anadlu`,
  getFreeHelpLink: `Cael cyngor am ddim gan gynghorydd cyfreithiol`,
  helpAndSupportHeader: `Cymorth a chefnogaeth`,
  helpWithFeesLink: `Help i Dalu Ffioedd`,
  findOutAboutMediationLink: `Gwybodaeth am gyfryngu`,
  whatToExpectLink: `Beth i’w ddisgwyl mewn gwrandawiad`,
  representMyselfLink: `Cynrychioli fy hun mewn gwrandawiad`,
  findLegalAdviceLink: `Dod o hyd i gyngor cyfreithiol`,
  findInformationLink: `Dod o hyd i wybodaeth am fy llys`,
  backLink: `Yn ôl`,
  checkBeforeYouStartHeading: `1. Gwiriwch cyn i chi ddechrau`,
  readInformationAboutLink: `Darllenwch y wybodaeth am ymateb a chyngor cyfreithiol am ddim`,
  confirmDetailsLink: `Cadarnhewch eich manylion a dewisiadau cyswllt`,
  respondToSpecificPartsOfClaimantsClaimLink: `Ymateb i rannau penodol o hawliad yr hawlydd`,
  householdAndCircumstancesLink: `Rhowch fanylion am eich aelwyd a’ch amgylchiadau`,
  incomeAndExpensesLink: `Rhowch fanylion eich incwm a’ch gwariant`,
  uploadDocumentsLink: `Uwchlwytho dogfennau`,
  checkYourAnswersAndSubmitHiddenLink: `Gwiriwch eich atebion cyn cyflwyno`,
  declareRecentPaymentsHiddenLink: `Datgan taliadau neu gytundebau diweddar`,
  yourSupportLink: `Eich cymorth`,
  doneDynamicTag: `Wedi ei wneud`,
  availableTag: `Ar gael`,
  completedDynamicTag: `wedi’i gwblhau`,
  inProgressDynamicTag: `ar y gweill`,
};
