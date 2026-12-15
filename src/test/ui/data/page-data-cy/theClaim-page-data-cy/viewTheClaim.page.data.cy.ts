import { RELEASE_1_4_ENABLED, whenLdFlag } from '../../../utils/actions/custom-actions/launchDarkly.action';

const getCurrentClaimDate = (): string =>
  new Date().toLocaleDateString('cy-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

export const viewTheClaim = {
  mainHeader: `Gweld yr hawliad`,
  theClaimCaption: 'Yr hawliad',

  get dateAndCaseDetails() {
    return {
      'Dyddiad cyhoeddi': getCurrentClaimDate(),
      'Dyddiad cyflwyno': getCurrentClaimDate(),
      'Cyfeiriad yr eiddo': '2 Second Avenue, London, W3 7RX',
    };
  },

  possessionClaimParagraph: `Mae Possession Claims Solicitor Org wedi gwneud hawliad am feddiant eiddo yn eich erbyn. Dyma eu hatebion i'r cwestiynau a ofynnwyd iddynt wrth wneud eu hawliad.`,

  claimantDetailsSubHeader: 'Manylion yr hawlydd',
  defendant1SubHeader: 'Manylion diffynnydd 1',
  defendant2SubHeader: whenLdFlag(RELEASE_1_4_ENABLED, {
    on: 'Manylion diffynnydd 2',
    off: 'Manylion diffynnydd ychwanegol 1',
  }),
  defendant3SubHeader: whenLdFlag(RELEASE_1_4_ENABLED, {
    on: 'Manylion diffynnydd 3',
    off: 'Manylion diffynnydd ychwanegol 2',
  }),
  claimDetailsSubHeader: 'Manylion yr hawliad',
  rentArrearsSubHeader: 'Manylion ôl-ddyledion rhent',
  actionTakenSubHeader: 'Camau a gymerwyd eisoes gan yr hawlydd',
  noticeDetailsSubHeader: 'Manylion yr hysbysiad',
  tenancyDetailsSubHeader: 'Manylion y denantiaeth, contract meddiannaeth neu drwydded',
  claimantCircumstancesSubHeader: 'Amgylchiadau’r hawlydd',
  defendantCircumstancesSubHeader: 'Amgylchiadau’r diffynyddion',
  underlesseeSubHeader: 'Is-denantiaid neu forgeisai sydd â hawl i hawlio rhyddhad rhag fforffedu',
  statementOfTruthSubHeader: 'Datganiad gwirionedd',

  claimantDetails: {
    Name: 'Possession Claims Solicitor Org',
    'Cyfeiriad ar gyfer cyflwyno': 'Ministry Of JusticeSeventh Floor 102 Petty FranceLondonSW1H 9AJUnited Kingdom',
  },

  defendant1Details: {
    Name: 'Test John',
    'Cyfeiriad ar gyfer cyflwyno': '10 Second AvenueLondonW3 7RX',
  },

  defendant2Details: {
    Name: 'Peter Parker',
    'Cyfeiriad ar gyfer cyflwyno': '2 Second AvenueLondonW3 7RX',
  },

  defendant3Details: {
    Name: 'Jen Parker',
    'Cyfeiriad ar gyfer cyflwyno': '2 Second AvenueLondonW3 7RX',
  },

  claimDetails: {
    'Cyfeiriad yr eiddo y mae’r hawlydd yn ceisio meddiant ohono': '2 Second AvenueLondonW3 7RX',
    'A oes gan yr hawlydd sail dros hawlio meddiant?': 'Oes',
    'Sail dros hawlio meddiant': 'Ôl-ddyledion rhent',
  },

  rentArrearsDetails: {
    'Swm y rhent': '£1000',
    'Sut y cyfrifir y rhent?': 'Misol',
    'Cyfanswm yr ôl-ddyledion rhent ar adeg cyhoeddi': '£2000',
    'A gymerwyd camau blaenorol i adennill ôl-ddyledion rhent?': 'Naddo',
    'Gofynnwyd am ddyfarniad ar gyfer yr ôl-ddyledion sy’n weddill?': 'Naddo',
    'Datganiad rhent': 'RentArrearsStatement - Claimant 1.pdf',
  },

  actionTakenDetails: {
    'A ddilynwyd y protocol cyn gweithredu?': 'Naddo',
    'A geisiwyd cyfryngu?': 'Naddo',
    'A geisiwyd dod i gytundeb?': 'Naddo',
  },

  noticeDetails: {
    'A gyflwynwyd hysbysiad?': 'Do',
    'Dull cyflwyno':
      'Drwy bost dosbarth cyntaf neu ddull arall sy’n darparu ar gyfer cyflwyno ar y diwrnod gwaith nesaf',
    'Dyddiad cyflwyno’r hysbysiad': '20 February 2020',
    'A all yr hawlydd uwchlwytho copi o’r hysbysiad a gyflwynwyd?': 'Gall',
    Hysbysiad: 'rentArrears - Claimant 1.pdf',
  },

  tenancyDetails: {
    'Pa fath o denantiaeth, contract meddiannaeth neu drwydded sydd mewn grym, neu a oedd mewn grym?':
      'Tenantiaeth ragarweiniol',
    'Dyddiad dechrau’r denantiaeth, contract meddiannaeth neu drwydded': '10 February 2026',
    'A oes gan yr hawlydd gopi o’r cytundeb tenantiaeth, contract meddiannaeth neu drwydded?': 'Oes',
    'Cytundeb tenantiaeth, contract meddiannaeth neu drwydded': 'tenancyLicenceDocuments - Claimant 1.pdf',
  },

  claimantCircumstancesDetails: {
    'A oes unrhyw wybodaeth y mae’r hawlydd am ei darparu am ei amgylchiadau?': 'Nac oes',
  },

  defendantCircumstancesDetails: {
    'A oes unrhyw wybodaeth y mae’n rhaid i’r hawlydd ei darparu, neu y mae am ei darparu, am amgylchiadau’r diffynyddion?':
      'Nac oes',
  },

  underlesseeDetails: {
    'A oes is-denant neu forgeisai sydd â hawl i hawlio rhyddhad rhag fforffedu?': 'Nac oes',
  },

  statementOfTruthDetails: {
    'Wedi’i gwblhau gan': 'TestLeah',
  },

  statementOfTruthParagraph:
    'Rwy’n credu bod y ffeithiau a nodir yn y ffurflen hawlio hon yn wir. Rwy’n deall y gellir dwyn achos dirmyg llys yn erbyn unrhyw un sy’n gwneud, neu’n achosi i rywun wneud, datganiad ffug mewn dogfen a ddilysir gan ddatganiad gwirionedd heb gredu’n onest ei fod yn wir.',

  downloadPDFSubHeader: 'Lawrlwytho copi PDF o’r hawliad',
  claimPDFLink: 'Hawliad (PDF)',
  closeAndReturnButton: 'Cau a dychwelyd i drosolwg yr achos',
  ifYouCannotFindLink: 'Os na allwch ddod o hyd i ddogfen rydych yn chwilio amdani yn yr adran hon',
  allDocumentsUploadedParagraph:
    'Mae’r holl ddogfennau a uwchlwythwyd gennych chi neu’r hawlydd ar y dudalen Dogfennau',
  documentsPageLink: 'Tudalen Dogfennau',
};
