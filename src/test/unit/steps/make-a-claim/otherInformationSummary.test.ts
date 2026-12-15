import type { Request } from 'express';

import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
import { otherInformationCard, uploadDocumentsCard } from '../../../../main/steps/make-a-claim/summary';

const CASE = '1777027600017761';

jest.mock('@modules/steps', () => ({
  getTranslationFunction: () => (key: string) => key.replace(/^makeAClaim:/, ''),
}));

function request(claim: CitizenPossessionClaim): Request {
  return {
    query: {},
    session: { user: { email: 'landlord@example.test' } },
    params: { caseReference: CASE },
    res: {
      locals: { validatedCase: { id: CASE, data: { citizenPossessionClaim: claim } } },
    },
  } as unknown as Request;
}

const WALES = { eligibility: { legislativeCountry: 'Wales' as const } };
const file = (name: string) => ({
  id: name,
  value: { document_filename: name, document_url: 'u', document_binary_url: 'b' },
});

describe('the upload documents card', () => {
  it('lists the files uploaded, with a Change link to the upload files page', () => {
    const card = uploadDocumentsCard(
      request({ otherInformation: { otherDocuments: [file('a.pdf'), file('b.docx')] } })
    );
    expect(card.id).toBe('uploadDocuments');
    expect(card.rows).toHaveLength(1);
    expect(card.rows[0].key.text).toBe('summary.labels.otherDocuments');
    expect(card.rows[0].value.html).toBe('a.pdf<br>b.docx');
    expect(card.rows[0].actions?.items[0].href).toContain('/upload-other-documents');
  });

  it('adds the documents ticked for a property in Wales only', () => {
    const answers = {
      otherInformation: { otherDocuments: [], uploadedDocumentChecklist: ['DEPOSIT_SCHEME' as const] },
    };
    expect(uploadDocumentsCard(request(answers)).rows).toHaveLength(1);
    const wales = uploadDocumentsCard(request({ ...WALES, ...answers }));
    expect(wales.rows.map(row => row.key.text)).toEqual([
      'summary.labels.otherDocuments',
      'summary.labels.uploadedDocumentChecklist',
    ]);
    expect(wales.rows[1].value.html).toBe('values.uploadedDocument.DEPOSIT_SCHEME');
  });
});

describe('the other information card', () => {
  it('shows Yes with the details, and the general application answer', () => {
    const card = uploadedAnswers({
      hasOtherReasons: 'YES',
      otherReasonsDetail: 'The tenant sublet',
      generalApplicationIntent: 'NO',
    });
    expect(card.rows.map(row => row.key.text)).toEqual([
      'summary.labels.hasOtherReasons',
      'summary.labels.generalApplicationIntent',
    ]);
    expect(card.rows[0].value.html).toBe('options.yes<br>The tenant sublet');
    expect(card.rows[1].value.text).toBe('options.no');
  });

  it('shows No on its own, and Not answered for a question not yet answered', () => {
    const card = uploadedAnswers({ hasOtherReasons: 'NO' });
    expect(card.rows[0].value.text).toBe('options.no');
    expect(card.rows[1].value.text).toBe('summary.notAnswered');
  });
});

function uploadedAnswers(otherInformation: NonNullable<CitizenPossessionClaim['otherInformation']>) {
  return otherInformationCard(request({ otherInformation }));
}
