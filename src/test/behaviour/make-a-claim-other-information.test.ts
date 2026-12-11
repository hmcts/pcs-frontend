/**
 * @jest-environment node
 */
import { JSDOM } from 'jsdom';

import { type TestApp, bootMakeAClaim, claimPath, givenClaim, storedClaim } from './makeAClaimHarness';

const ENGLAND_CLAIM = { eligibility: { isTrespass: 'NO', whoIsClaiming: 'MYSELF', legislativeCountry: 'England' } };
const WALES_CLAIM = { eligibility: { ...ENGLAND_CLAIM.eligibility, legislativeCountry: 'Wales' } };
const next = (step: string) => `${claimPath(step)}?nav=1`;

let app: TestApp;
afterEach(() => app?.close());

const page = async (path: string) => new JSDOM((await app.get(path)).text).window.document;
const text = (document: Document) => document.body.textContent?.replace(/\s+/g, ' ') ?? '';
const heading = (document: Document) => document.querySelector('h1')?.textContent?.trim();
const backHref = (document: Document) => document.querySelector('.govuk-back-link')?.getAttribute('href');
const errors = (document: Document) =>
  [...document.querySelectorAll('.govuk-error-summary__list a')].map(link => link.textContent?.trim());

async function taskListText(): Promise<string> {
  return text(await page(claimPath('task-list')));
}

describe('Upload files (optional)', () => {
  it('opens from the task list, with the guidance, the upload and a Back link to the task list', async () => {
    app = await bootMakeAClaim();
    givenClaim(ENGLAND_CLAIM);
    const document = await page(claimPath('upload-other-documents'));
    expect(document.title).toMatch(/^Upload files \(optional\) – /);
    expect(heading(document)).toBe('Upload files (optional)');
    const body = text(document);
    expect(body).toContain(
      'You can upload any files that you believe are relevant to your claim or that a judge should be aware of.'
    );
    expect(body).toContain('Before you upload your files');
    expect(body).toContain(
      "Give each file a name that explains what it is. For example, 'Receipt of payment from Jane Smith'"
    );
    expect(body).toContain('Upload files');
    expect(body).toContain(
      'You can upload the following file types: DOC/DOCX (Word), XLS/XLSX (Excel), PPT/PPTX (PowerPoint), PDF, RTF, TXT, CSV, JPG/JPEG, PNG, BMP, TIF/TIFF. Each file must be smaller than 20MB.'
    );
    expect(backHref(document)).toBe(claimPath('task-list'));
    expect(document.querySelector('a[href$="/task-list"]')).not.toBeNull();
  });

  it('is answered with nothing to upload, and returns to the task list, for an England claim', async () => {
    app = await bootMakeAClaim();
    givenClaim(ENGLAND_CLAIM);
    expect(await taskListText()).toContain('Upload documents Available');

    const saved = await app.post(claimPath('upload-other-documents'), { action: 'continue' });
    expect(saved.location).toBe(claimPath('task-list'));
    expect(storedClaim().otherInformation.otherDocuments).toEqual([]);
    expect(await taskListText()).toContain('Upload documents Done');
  });

  it('leaves the page unanswered when saved for later with nothing uploaded', async () => {
    app = await bootMakeAClaim();
    givenClaim(ENGLAND_CLAIM);
    await app.post(claimPath('upload-other-documents'), { action: 'saveForLater' });
    expect(storedClaim().otherInformation?.otherDocuments).toBeUndefined();
    expect(await taskListText()).toContain('Upload documents Available');
  });

  it('goes on to the documents checklist for a property in Wales, which is the last page of the task', async () => {
    app = await bootMakeAClaim();
    givenClaim(WALES_CLAIM);
    expect((await app.post(claimPath('upload-other-documents'), { action: 'continue' })).location).toBe(
      claimPath('uploaded-documents')
    );
    expect(await taskListText()).toContain('Upload documents In progress');

    const saved = await app.post(claimPath('uploaded-documents'), { uploadedDocumentChecklist: ['DEPOSIT_SCHEME'] });
    expect(saved.location).toBe(claimPath('task-list'));
    expect(await taskListText()).toContain('Upload documents Done');
  });

  it('returns to the task list from the Wales checklist, with or without any box ticked', async () => {
    app = await bootMakeAClaim();
    givenClaim(WALES_CLAIM);
    expect((await app.post(claimPath('uploaded-documents'), {})).location).toBe(claimPath('task-list'));
    expect(storedClaim().otherInformation.uploadedDocumentChecklist).toEqual([]);
  });

  it('does not show a claim in England the documents checklist', async () => {
    app = await bootMakeAClaim();
    givenClaim(ENGLAND_CLAIM);
    expect((await app.get(claimPath('uploaded-documents'))).location).toBe(claimPath('task-list'));
    expect(
      (await app.post(claimPath('uploaded-documents'), { uploadedDocumentChecklist: ['DEPOSIT_SCHEME'] })).location
    ).toBe(claimPath('task-list'));
    expect(storedClaim().otherInformation?.uploadedDocumentChecklist).toBeUndefined();
  });

  it('leaves the Wales checklist unanswered when saved for later with nothing ticked', async () => {
    app = await bootMakeAClaim();
    givenClaim(WALES_CLAIM);
    await app.post(claimPath('uploaded-documents'), { action: 'saveForLater' });
    expect(storedClaim().otherInformation?.uploadedDocumentChecklist).toBeUndefined();
    expect(await taskListText()).not.toContain('Upload documents Done');
  });

  it('clears saved ticks when every box is unticked and the claim is saved for later', async () => {
    app = await bootMakeAClaim();
    givenClaim({ ...WALES_CLAIM, otherInformation: { uploadedDocumentChecklist: ['DEPOSIT_SCHEME'] } });
    await app.post(claimPath('uploaded-documents'), { action: 'saveForLater' });
    expect(storedClaim().otherInformation?.uploadedDocumentChecklist).toBeUndefined();
  });
});

describe('Other information about the claim', () => {
  it('starts the Check your answers and submit task with the final questions and a Cancel link', async () => {
    app = await bootMakeAClaim();
    givenClaim(ENGLAND_CLAIM);
    const document = await page(claimPath('other-information'));
    expect(document.title).toMatch(/^Other information about the claim – /);
    expect(heading(document)).toBe('Other information about the claim');
    const body = text(document);
    expect(body).toContain('You will now be asked some final questions about your claim, including:');
    for (const bullet of [
      'to provide any other information about your reasons for possession',
      'whether you intend to make a general application with this claim',
      'whether you need any support to use this service or come to court',
      'which language you completed this claim in',
    ]) {
      expect(body).toContain(bullet);
    }
    expect(body).toContain(
      'You will also be asked if you want to answer optional questions to make sure we’re treating everyone fairly.'
    );
    expect(body).toContain('You can then review your answers and submit and pay for your claim.');
    expect(backHref(document)).toBe(claimPath('task-list'));
    const cancel = [...document.querySelectorAll('a')].find(link => link.textContent?.trim() === 'Cancel');
    expect(cancel?.getAttribute('href')).toBe(claimPath('task-list'));
    expect(document.querySelector('button[value="saveForLater"]')).toBeNull();
  });

  it('continues to the other reasons question', async () => {
    app = await bootMakeAClaim();
    givenClaim(ENGLAND_CLAIM);
    expect((await app.post(claimPath('other-information'), {})).location).toBe(next('other-reasons'));
  });
});

describe('Is there any other information you want to provide about your reasons for possession?', () => {
  it('asks Yes or No, revealing a 6400 character box for Yes, with Back to the final questions', async () => {
    app = await bootMakeAClaim();
    givenClaim(ENGLAND_CLAIM);
    const document = await page(claimPath('other-reasons'));
    expect(document.title).toMatch(/^Other information about your reasons for possession – /);
    expect(heading(document)).toBe(
      'Is there any other information you want to provide about your reasons for possession?'
    );
    expect([...document.querySelectorAll('.govuk-radios__label')].map(label => label.textContent?.trim())).toEqual([
      'Yes',
      'No',
    ]);
    expect(document.querySelector('label[for="hasOtherReasons.otherReasonsDetail"]')?.textContent?.trim()).toBe(
      'Enter other information about your reasons for possession'
    );
    expect(document.querySelector('.govuk-character-count')?.getAttribute('data-maxlength')).toBe('6400');
    expect(backHref(document)).toBe(claimPath('other-information'));
  });

  it('saves Yes with the details and goes on to the general applications page', async () => {
    app = await bootMakeAClaim();
    givenClaim(ENGLAND_CLAIM);
    const saved = await app.post(claimPath('other-reasons'), {
      hasOtherReasons: 'yes',
      'hasOtherReasons.otherReasonsDetail': 'The tenant has damaged the property',
    });
    expect(saved.location).toBe(next('general-application'));
    expect(storedClaim().otherInformation).toMatchObject({
      hasOtherReasons: 'YES',
      otherReasonsDetail: 'The tenant has damaged the property',
    });
    const filled = await page(claimPath('other-reasons'));
    expect(filled.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('The tenant has damaged the property');
  });

  it('deletes the saved details when the answer changes to No', async () => {
    app = await bootMakeAClaim();
    givenClaim({
      ...ENGLAND_CLAIM,
      otherInformation: { hasOtherReasons: 'YES', otherReasonsDetail: 'The tenant has damaged the property' },
    });
    const saved = await app.post(claimPath('other-reasons'), {
      hasOtherReasons: 'no',
      'hasOtherReasons.otherReasonsDetail': 'The tenant has damaged the property',
    });
    expect(saved.location).toBe(next('general-application'));
    expect(storedClaim().otherInformation).toMatchObject({ hasOtherReasons: 'NO' });
    expect(storedClaim().otherInformation.otherReasonsDetail).toBeUndefined();
  });

  it('asks for an answer, and for the details when Yes is selected', async () => {
    app = await bootMakeAClaim();
    givenClaim(ENGLAND_CLAIM);
    const unanswered = await app.post(claimPath('other-reasons'), {});
    expect(errors(new JSDOM(unanswered.text).window.document)).toEqual([
      'Select whether there is any other information about your reasons for possession',
    ]);
    const noDetails = await app.post(claimPath('other-reasons'), { hasOtherReasons: 'yes' });
    expect(errors(new JSDOM(noDetails.text).window.document)).toEqual([
      'Enter the other information about your reasons for possession',
    ]);
    expect(storedClaim().otherInformation?.hasOtherReasons).toBeUndefined();
  });

  it('accepts 6400 characters and refuses more', async () => {
    app = await bootMakeAClaim();
    givenClaim(ENGLAND_CLAIM);
    const accepted = await app.post(claimPath('other-reasons'), {
      hasOtherReasons: 'yes',
      'hasOtherReasons.otherReasonsDetail': 'a'.repeat(6400),
    });
    expect(accepted.location).toBe(next('general-application'));
    const refused = await app.post(claimPath('other-reasons'), {
      hasOtherReasons: 'yes',
      'hasOtherReasons.otherReasonsDetail': 'a'.repeat(6401),
    });
    expect(errors(new JSDOM(refused.text).window.document)).toEqual(['Must be 6400 characters or less']);
  });
});

describe('General applications', () => {
  it('explains the automatic hearing and asks the question with no hint, with Back to the other reasons', async () => {
    app = await bootMakeAClaim();
    givenClaim(ENGLAND_CLAIM);
    const document = await page(claimPath('general-application'));
    expect(document.title).toMatch(/^General applications – /);
    expect(heading(document)).toBe('General applications');
    const body = text(document);
    expect(body).toContain(
      'After you submit your claim, the court will usually schedule a court hearing automatically.'
    );
    expect(body).toContain(
      'There are some instances where you might not want the court to do this or the court needs to be made aware of something beforehand.'
    );
    expect(body).toContain('the defendants’ address is not in England or Wales');
    expect(body).toContain('you want the court to schedule a hearing that the defendants should not be notified about');
    expect(body).toContain(
      'To stop the court from automatically scheduling a hearing, you must make a general application within 24 hours of submitting this claim.'
    );
    expect(body).toContain('Do you need to make a general application before the court schedules a hearing?');
    expect(document.querySelector('#generalApplicationIntent-hint')).toBeNull();
    expect([...document.querySelectorAll('.govuk-radios__label')].map(label => label.textContent?.trim())).toEqual([
      'Yes',
      'No',
    ]);
    expect(backHref(document)).toBe(next('other-reasons'));
  });

  it.each([
    ['yes', 'YES'],
    ['no', 'NO'],
  ])('saves %s and returns to the task list, as the pages after it are not built', async (answer, saved) => {
    app = await bootMakeAClaim();
    givenClaim(ENGLAND_CLAIM);
    const response = await app.post(claimPath('general-application'), { generalApplicationIntent: answer });
    expect(response.location).toBe(claimPath('task-list'));
    expect(storedClaim().otherInformation.generalApplicationIntent).toBe(saved);
  });

  it('asks for an answer', async () => {
    app = await bootMakeAClaim();
    givenClaim(ENGLAND_CLAIM);
    const unanswered = await app.post(claimPath('general-application'), {});
    expect(errors(new JSDOM(unanswered.text).window.document)).toEqual([
      'Select whether you need to make a general application',
    ]);
  });

  it('keeps the pages after it unreachable', async () => {
    app = await bootMakeAClaim();
    givenClaim(ENGLAND_CLAIM);
    for (const step of ['your-support', 'equality-and-diversity', 'language-used', 'check-your-answers']) {
      expect([step, (await app.get(claimPath(step))).status]).not.toEqual([step, 200]);
    }
  });
});

describe('the Check your answers and submit task on the task list', () => {
  it('stays not available, with no link, until every other task is done', async () => {
    app = await bootMakeAClaim();
    givenClaim(ENGLAND_CLAIM);
    expect(await taskListText()).toContain('Check your answers and submit Not available yet');
    const link = [...(await page(claimPath('task-list'))).querySelectorAll('a')].find(a =>
      a.textContent?.includes('Check your answers and submit')
    );
    expect(link).toBeUndefined();
  });
});
