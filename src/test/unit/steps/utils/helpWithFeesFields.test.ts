import {
  HWF_REFERENCE_MAX_LENGTH,
  alreadyAppliedForHwfField,
  helpWithFeesNeededField,
} from '../../../../main/steps/utils/helpWithFeesFields';

describe('helpWithFeesNeededField', () => {
  it('asks a required Yes or No question, as the application and the claim both do', () => {
    const field = helpWithFeesNeededField();
    expect(field).toMatchObject({
      name: 'helpWithFeesNeeded',
      type: 'radio',
      required: true,
      errorMessage: 'errors.needHelpPayingFee',
    });
    expect(field.options?.map(option => option.value)).toEqual(['yes', 'no']);
  });

  it('lets a journey override how the question is shown', () => {
    expect(helpWithFeesNeededField({ isPageHeading: true }).isPageHeading).toBe(true);
  });
});

describe('alreadyAppliedForHwfField', () => {
  it('reveals a required reference, no longer than pcs-api keeps, under Yes', () => {
    const field = alreadyAppliedForHwfField();
    const yes = field.options?.find(option => option.value === 'yes');
    expect(yes?.subFields?.hwfReference).toMatchObject({
      name: 'hwfReference',
      type: 'text',
      required: true,
      maxLength: HWF_REFERENCE_MAX_LENGTH,
      errorMessage: 'errors.hwfReference',
    });
    expect(field.options?.find(option => option.value === 'no')?.subFields).toBeUndefined();
  });

  it('keeps the reference no longer than the help_with_fees column', () => {
    expect(HWF_REFERENCE_MAX_LENGTH).toBe(60);
  });
});
