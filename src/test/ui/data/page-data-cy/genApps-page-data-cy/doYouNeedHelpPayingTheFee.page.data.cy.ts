export const doYouNeedHelpPayingTheFee = (testTitle: string) => ({
  mainHeader: `A oes angen help arnoch i dalu ffi'r cais hwn?`,
  doYouNeedHelpPayingTheFeeQuestion: `A oes angen help arnoch i dalu ffi'r cais hwn?`,
  iNeedHelpPayingTheFeeRadioOption: `Mae angen help arnaf i dalu'r ffi`,
  iDoNotNeedHelpPayingTheFeeRadioOption: `Nid oes angen help arnaf i dalu'r ffi`,
  itUsuallyCostParagraph: testTitle.toLowerCase().includes('suspend')
    ? `Mae'n costio £16 i wneud cais i atal yr achos o droi allan.`
    : `Fel arfer, mae'n costio £126 i wneud cais. Bydd y ffi yn cynyddu i £321 os:`,
  youHaveAlreadyToldList: testTitle.toLowerCase().includes('suspend')
    ? ``
    : `ydych eisoes wedi dweud wrth y parti arall eich bod yn gwneud y cais hwn, ac`,
  theyDidNotAgreeList: testTitle.toLowerCase().includes('suspend')
    ? ``
    : `nad ydynt wedi cytuno iddo (mae hyn yn golygu eu bod wedi gwrthwynebu'r cais)`,
  youSeeFinalApplicationFeeParagraph: testTitle.toLowerCase().includes('suspend')
    ? ``
    : `Byddwch yn gweld y ffi derfynol cyn i chi dalu.`,
  youMayBeAbleToGetHelpParagraph: `Efallai y gallwch gael help i dalu'r ffi os ydych (un neu fwy o'r canlynol):`,
  areOnCertainBenefitsList: `yn cael rhai budd-daliadau`,
  haveLittleOrNoSavingsList: `heb fawr ddim cynilion neu ddim cynilion o gwbl`,
  haveLowIncomeList: `ag incwm isel`,
  continueButton: `Parhau`,
  cancelLink: `Canslo`,
  thereIsAProblemErrorMessageHeader: `Mae problem`,
  errorValidationType: { one: `radioOptions`, two: `textField`, three: `checkBox` },
  errorValidationField: {
    errorRadioOption: {
      type: `none`,
      input: ``,
      errMessage: `Cadarnhewch a oes angen help arnoch i dalu'r ffi`,
    },
  },
});
