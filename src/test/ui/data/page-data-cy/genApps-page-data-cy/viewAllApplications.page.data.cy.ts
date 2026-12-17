const formatSubmittedDate = (): string =>
  new Date().toLocaleDateString('cy-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

export const viewAllApplications = {
  mainHeader: `Gweld pob cais`,
  getCaseNumber: () => `Rhif yr achos: ${process.env.CASE_FID}`,
  getSubmittedDate: formatSubmittedDate,
  yourApplicationsSubHeader: `Eich ceisiadau`,
  generalApplicationGA1Defendant1Link: `Cais Cyffredinol GA1 - Diffynnydd 1.pdf (yn agor mewn tab newydd)`,
  generalApplicationGA1Defendant2Link: `Cais Cyffredinol GA1 - Diffynnydd 2.pdf (yn agor mewn tab newydd)`,
  generalApplicationGA1Defendant3Link: `Cais Cyffredinol GA1 - Diffynnydd 3.pdf (yn agor mewn tab newydd)`,
};
