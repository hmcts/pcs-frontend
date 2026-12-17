import {
  DEFENDANT_GENERAL_APPLICATIONS_R2_FLAG,
  whenLdFlag,
} from '../../../utils/actions/custom-actions/launchDarkly.action';

export const chooseAnApplication = {
  mainHeader: whenLdFlag(DEFENDANT_GENERAL_APPLICATIONS_R2_FLAG, {
    on: `Dewiswch eich cais`,
    off: `Dewiswch gais`,
  }),
  caption: whenLdFlag(DEFENDANT_GENERAL_APPLICATIONS_R2_FLAG, {
    on: `Atal neu ohirio achos o droi allan`,
    off: `Gwneud cais`,
  }),
  postOnlyNoticeParagraph: whenLdFlag(DEFENDANT_GENERAL_APPLICATIONS_R2_FLAG, {
    on: null,
    off: `Ni allwch wneud cais i atal (stopio neu ohirio) yr achos o droi allan ar-lein. Rhaid i chi wneud cais drwy'r post:`,
  }),
  postOnlyGuidanceLink: whenLdFlag(DEFENDANT_GENERAL_APPLICATIONS_R2_FLAG, {
    on: null,
    off: `darllenwch y canllawiau sy'n esbonio sut i atal yr achos o droi allan (GOV.UK, yn agor mewn tab newydd)`,
  }),
  postOnlyFillInFormLink: whenLdFlag(DEFENDANT_GENERAL_APPLICATIONS_R2_FLAG, {
    on: null,
    off: `llenwch y ffurflen N244a`,
  }),
  postOnlyFindCourtLink: whenLdFlag(DEFENDANT_GENERAL_APPLICATIONS_R2_FLAG, {
    on: null,
    off: `dod o hyd i'ch llys lleol`,
  }),
  postOnlySendFormListItem: whenLdFlag(DEFENDANT_GENERAL_APPLICATIONS_R2_FLAG, {
    on: null,
    off: `anfonwch y ffurflen wedi'i llenwi i'r llys, neu ei danfon â llaw`,
  }),
  whatDoYouWantToApplyForQuestion: `Am beth rydych am wneud cais?`,
  adjournTheHearingRadioOption: `Gofyn i ohirio'r gwrandawiad (ei symud i amser neu ddyddiad diweddarach)`,
  youCanApplyToChangeHintText: `Gallwch wneud cais i newid gwrandawiad y llys i amser neu ddyddiad diweddarach`,
  setAsideRadioOption: `Gofyn i'r llys ddiddymu (canslo) penderfyniad y mae'r llys wedi'i wneud`,
  youCanAskTheCourtToSetAsideHintText: `Gallwch ofyn i'r llys ddiddymu ei orchymyn os oes gennych reswm da. Er enghraifft, os nad oeddech yn gallu mynychu'r gwrandawiad llys oherwydd eich bod yn sâl`,
  somethingElseRadioOption: `Rhywbeth arall`,
  suspendApplicationRadioOption: whenLdFlag(DEFENDANT_GENERAL_APPLICATIONS_R2_FLAG, {
    on: `Gofyn i'r llys atal (stopio neu ohirio) yr achos o droi allan`,
    off: null,
  }),
  suspendApplicationHintText: whenLdFlag(DEFENDANT_GENERAL_APPLICATIONS_R2_FLAG, {
    on: `Gallwch ofyn i'r llys ‘atal yr achos o droi allan’. Mae hyn yn golygu stopio neu ohirio'r achos o droi allan.`,
    off: null,
  }),
  makeAnApplicationForSomethingHintText: `Gwneud cais am rywbeth nad yw wedi'i restru uchod`,
  continueButton: `Parhau`,
  cancelLink: `Canslo`,
  feedbackLink: `adborth (yn agor mewn tab newydd)`,
  pageSlug: `choose-an-application`,
  thereIsAProblemErrorMessageHeader: `Mae problem`,
  errorValidationType: { one: `radioOptions`, two: `textField`, three: `checkBox` },
  errorValidationField: {
    errorRadioOption: {
      type: `none`,
      input: ``,
      errMessage: whenLdFlag(DEFENDANT_GENERAL_APPLICATIONS_R2_FLAG, {
        on: `Dewiswch gais`,
        off: `Dewiswch beth rydych am wneud cais amdano`,
      }),
    },
  },
};
