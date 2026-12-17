const getFormattedDate = (): string =>
  new Intl.DateTimeFormat('cy-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
    .format(new Date())
    .replace(',', '');

export const checkYourAnswers = {
  mainHeader: 'Gwirio eich atebion',

  uploadedDocumentsKey: 'Dogfennau a uwchlwythwyd',
  relatedApplicationKey: 'Cais cysylltiedig',

  getRelatedApplicationAdjournValue: () =>
    `Ydy, mae'r dogfennau rwy'n eu huwchlwytho yn ymwneud â'r cais i ohirio'r gwrandawiad - a gyflwynwyd ar ${getFormattedDate()}`,
  relatedApplicationNoValue: `Nac ydy, mae'r dogfennau rwy'n eu huwchlwytho yn ymwneud â'r prif hawliad`,

  changeLink: 'Newid',
  submitButton: 'Cyflwyno',
  cancelLink: 'Canslo',
};
