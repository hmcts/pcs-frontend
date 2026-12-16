import {
  HWF_REFERENCE_MAX_LENGTH,
  alreadyAppliedForHwfField,
  helpWithFeesNeededField,
  isHwfReferenceFormat,
  normaliseHwfReference,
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

describe('the Help with Fees reference format', () => {
  it.each(['HWF-A1B-23C', 'hwf-a1b-23c', 'HWFA1B23C', 'HWF-A1B23C', ' HWF A1B 23C '])('accepts %j', reference => {
    expect(isHwfReferenceFormat(reference)).toBe(true);
  });

  it.each(['', '12345', 'HWF-A1B-23', 'HWF-A1B-23CD', 'HWF--A1B-23C', 'ABC-A1B-23C', 'HWF-A1B-2_C'])(
    'refuses %j',
    reference => {
      expect(isHwfReferenceFormat(reference)).toBe(false);
    }
  );

  it.each([
    ['hwf-a1b-23c', 'HWF-A1B-23C'],
    ['HWFA1B23C', 'HWF-A1B-23C'],
    [' hwf a1b 23c ', 'HWF-A1B-23C'],
    ['HWF-A1B23C', 'HWF-A1B-23C'],
    [' not a reference ', 'not a reference'],
  ])('saves %j as %j', (reference, saved) => {
    expect(normaliseHwfReference(reference)).toBe(saved);
  });

  it('checks the format only where the journey asks it to, leaving the general application as it was', () => {
    const referenceOf = (field: ReturnType<typeof alreadyAppliedForHwfField>) =>
      field.options?.find(option => option.value === 'yes')?.subFields?.hwfReference;

    expect(referenceOf(alreadyAppliedForHwfField())?.validator).toBeUndefined();
    const checked = referenceOf(alreadyAppliedForHwfField({}, { checksReferenceFormat: true }));
    expect(checked?.validator?.('HWF-A1B-23C')).toBe(true);
    expect(checked?.validator?.('12345')).toBe('errors.hwfReferenceFormat');
  });
});
