export const isTheCourtHearingInTheNext14Days = {
  mainHeader: `A yw gwrandawiad y llys o fewn y 14 diwrnod nesaf?`,
  isTheCourtHearingInTheNext14DaysQuestion: `A yw gwrandawiad y llys o fewn y 14 diwrnod nesaf?`,
  yesRadioOption: `Iawn`,
  noRadioOption: `Na`,
  thisWillAffectTheFeeHintText: `Bydd hyn yn effeithio ar y ffi y byddwch yn ei thalu. Nid oes angen i chi dalu ffi os yw gwrandawiad y llys o leiaf 14 diwrnod i ffwrdd.`,
  continueButton: `Parhau`,
  cancelLink: `Canslo`,
  backLink: `Yn ôl`,
  cymraegLink: `Cymraeg`,
  thereIsAProblemErrorMessageHeader: `Mae problem`,
  // if the below format is deemed complicated it will replaced as part of [https://tools.hmcts.net/jira/browse/HDPI-5815](https://tools.hmcts.net/jira/browse/HDPI-5815)
  errorValidationType: { one: `radioOptions`, two: `textField`, three: `checkBox` },
  errorValidationField: {
    errorRadioOption: {
      type: `none`,
      input: ``,
      errMessage: `Cadarnhewch a yw gwrandawiad y llys o fewn y 14 diwrnod nesaf`,
    },
  },
};
