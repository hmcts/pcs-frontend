const formatCaseNumber = (value: string): string =>
  value
    .replace(/-/g, '')
    .replace(/(\d{4})(?=\d)/g, '$1-')
    .trim();

const formatSubmittedDate = (): string =>
  new Date().toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

export const viewDocuments = {
  mainHeader: `View documents`,

  getCaseNumber: () => `Case number:\n${formatCaseNumber(process.env.CASE_NUMBER ?? '')}`,

  getSubmittedDate: formatSubmittedDate,

  statementsOfCaseSubHeader: `Statements of case`,
  propertyDocumentsSubHeader: `Property documents`,
  evidenceSubHeader: `Evidence`,
  correspondenceSubHeader: `Correspondence`,
  uncategorisedSubHeader: `Uncategorised`,

  claimFormLink: `Claim - Claimant 1.pdf`,
  noticeServiceJurisdictionLink: `NoticeServiceJurisdiction - Claimant 1.docx`,
  counterclaimFormLink: (defendantNumber: string | number): string =>
    `Counterclaim CC1 - Defendant ${defendantNumber}.pdf`,
  rentStatementLink: `RentStatement - Claimant 1.pdf`,
  generatedRentStatementLink: `Rent statement.pdf`,
  witnessStatementLink: `WitnessStatement - Claimant 1.png`,
  certificateOfSuitabilityLink: `CertificateOfSuitability - Claimant 1.xlsx`,
  otherDocumentLink: `OtherDocument - Claimant 1.png`,

  pageSlug: `view-documents`,
};
