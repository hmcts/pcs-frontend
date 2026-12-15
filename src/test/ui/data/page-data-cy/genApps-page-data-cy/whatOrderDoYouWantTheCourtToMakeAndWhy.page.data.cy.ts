export const whatOrderDoYouWantTheCourtToMakeAndWhy = {
  mainHeader: `Pa orchymyn ydych chi am i’r llys ei wneud, a pham?`,
  makeAnApplicationParagraph: `Gwneud cais`,
  includeDetailsOfAnyFactsParagraph: `Cynhwyswch fanylion unrhyw ffeithiau neu dystiolaeth y credwch y dylai’r llys eu hystyried wrth wneud penderfyniad. Gallwch uwchlwytho eich tystiolaeth ar y dudalen nesaf.`,
  explainWhatYouWantTextLabel: `Eglurwch beth rydych chi am i’r llys ei wneud, a pham`,
  youHave600CharactersHiddenHintText: `Mae gennych 6,800 o nodau ar ôl`,
  whatYouWantTheCourtToDoTextInput: 120,
  continueButton: `Parhau`,
  cancelLink: `Canslo`,
  backLink: `Yn ôl`,
  feedbackLink: `adborth (yn agor mewn tab newydd)`,
  pageSlug: `what-order-do-you-want-the-court-to-make-and-why`,
  thereIsAProblemErrorMessageHeader: `Mae problem`,
  errorValidationType: { one: `radioOptions`, two: `textField`, three: `checkBox` },
  errorValidationField: {
    errorTextField: [
      { type: 'empty', input: 'EMPTY', errMessage: 'Cadarnhewch yr orchymyn rydych am i’r llys ei wneud, a pham' },
      { type: 'moreThanMax', input: 6900, errMessage: 'Rhaid iddo fod yn 6,800 o nodau neu lai' },
    ],
  },
};
