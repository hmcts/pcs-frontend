export const checkYourAnswersGenApps = {
  mainHeader: `Gwirio eich atebion`,
  sotHeader: `Datganiad gwirionedd`,
  informationParagraph: `Mae'r wybodaeth ar y dudalen hon yn ffurfio eich cais.`,
  whenYourAreSatisfiedParagraph: `Pan fyddwch yn fodlon bod eich atebion yn gywir, dylech dicio'r blwch isod ac ysgrifennu eich enw i "lofnodi" y datganiad gwirionedd hwn.`,
  iBelieveTheFactsHiddenCheckbox: `Rwy'n credu bod y ffeithiau a nodir yn y ffurflen hon yn wir.`,
  iUnderstandParagraph: `Rwy'n deall y gellir dwyn achos dirmyg llys yn erbyn unrhyw un sy'n gwneud, neu'n achosi i rywun wneud, datganiad anwir mewn dogfen sydd wedi'i dilysu gan ddatganiad gwirionedd heb gredu'n onest ei fod yn wir.`,
  continueToPaymentHiddenButton: `Parhau i dalu`,
  submitHiddenButton: `Cyflwyno`,
  yourFullNameTextLabel: `Eich enw llawn`,
  yourFullNameTextInput: `James Anderson`,
  statementOfTruthQuestion: `Datganiad gwirionedd`,
  thereIsAProblemErrorMessageHeader: `Mae problem`,
  errorValidationType: { one: `radioOptions`, two: `textField`, three: `checkBox` },
  errorValidationField: {
    errorCheckBoxOption: [{ type: `none`, input: ``, errMessage: `Cytunwch â'r datganiad gwirionedd` }],
    errorTextField: [
      { type: `empty`, input: `EMPTY`, errMessage: `Rhaid i chi lofnodi eich enw` },
      { type: `moreThanMax`, input: 110, errMessage: `Rhaid i'ch enw llawn gynnwys 100 o nodau neu lai` },
    ],
  },
};
