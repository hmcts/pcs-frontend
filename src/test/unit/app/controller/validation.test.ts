import type { Request } from 'express';

import { validateForm } from '@modules/steps';
import type { FormFieldConfig } from '@modules/steps/formBuilder/formFieldConfig.interface';

describe('validateForm', () => {
  it('should return error for missing required radio field', () => {
    const fields: FormFieldConfig[] = [
      { name: 'answer', type: 'radio', required: true, errorMessage: 'Please choose an option' },
    ];

    const req = { body: {}, session: {} } as Partial<Request>;
    // Pass empty translations object so field.errorMessage is used as fallback
    const errors = validateForm(req as Request, fields, {});

    expect(errors.answer).toBe('Please choose an option');
  });

  it('should return error for empty checkbox', () => {
    const fields: FormFieldConfig[] = [
      { name: 'choices', type: 'checkbox', required: true, errorMessage: 'Please select at least one' },
    ];

    const req = { body: { choices: [] }, session: {} } as Partial<Request>;
    // Pass empty translations object so field.errorMessage is used as fallback
    const errors = validateForm(req as Request, fields, {});

    expect(errors.choices).toBe('Please select at least one');
  });

  it('should return no error if required fields are filled', () => {
    const fields: FormFieldConfig[] = [
      { name: 'answer', type: 'radio', required: true },
      { name: 'choices', type: 'checkbox', required: true },
    ];

    const req = {
      body: {
        answer: 'YES',
        choices: ['option1'],
      },
      session: {},
    } as Partial<Request>;

    const errors = validateForm(req as Request, fields);
    expect(errors).toEqual({});
  });

  describe('special character / emoji validation', () => {
    const emojiFields: FormFieldConfig[] = [{ name: 'testField', type: 'text' }];

    it('should set special character error using defaultSpecialCharacter translation with field name interpolated', () => {
      const req = { body: { testField: 'hello 😀' }, session: {} } as Partial<Request>;
      const translations = {
        defaultSpecialCharacter: '{fieldName} must only include letters a to z',
      };

      const errors = validateForm(req as Request, emojiFields, translations);

      expect(errors.testField).toBe('Test field must only include letters a to z');
    });

    it('should fall back to hardcoded message when no translations provided', () => {
      const req = { body: { testField: 'hello 🚀' }, session: {} } as Partial<Request>;

      const errors = validateForm(req as Request, emojiFields, {});

      expect(errors.testField).toBe(
        'Test field must only include letters a to z, and special characters such as hyphens, spaces and apostrophes'
      );
    });

    it('should not overwrite an existing error with special character error', () => {
      const fields: FormFieldConfig[] = [{ name: 'testField', type: 'text', required: true }];
      const req = { body: { testField: '' }, session: {} } as Partial<Request>;

      const errors = validateForm(req as Request, fields, {
        defaultRequired: 'This field is required',
      });

      expect(errors.testField).toBe('This field is required');
    });

    it('should not set special character error for valid text', () => {
      const req = { body: { testField: "valid text with hyphens and apostrophe's" }, session: {} } as Partial<Request>;

      const errors = validateForm(req as Request, emojiFields, {});

      expect(errors.testField).toBeUndefined();
    });

    it('should validate textarea and character-count fields for special characters', () => {
      const fields: FormFieldConfig[] = [
        { name: 'textareaField', type: 'textarea' },
        { name: 'charCountField', type: 'character-count' },
      ];
      const req = {
        body: { textareaField: '🔥 fire', charCountField: '💯 percent' },
        session: {},
      } as Partial<Request>;

      const errors = validateForm(req as Request, fields, {});

      expect(errors.textareaField).toContain('must only include letters a to z');
      expect(errors.charCountField).toContain('must only include letters a to z');
    });

    it('should refuse input that looks like HTML, keeping what was typed', () => {
      const req = { body: { testField: '<script>alert(1)</script>hello' }, session: {} } as Partial<Request>;

      const errors = validateForm(req as Request, emojiFields, {});

      expect(errors.testField).toBe('Test field must not include HTML, such as <b>');
      expect(req.body.testField).toBe('<script>alert(1)</script>hello');
    });

    it.each(['A<B Lettings', 'Acme <Ltd>', '<b>Acme</b> Ltd'])(
      'should refuse "%s" rather than save part of it',
      typed => {
        const req = { body: { testField: typed }, session: {} } as Partial<Request>;

        const errors = validateForm(req as Request, emojiFields, {});

        expect(errors.testField).toBe('Test field must not include HTML, such as <b>');
        expect(req.body.testField).toBe(typed);
      }
    );

    it('should use the translated error for input that looks like HTML', () => {
      const req = { body: { testField: 'A<B' }, session: {} } as Partial<Request>;

      const errors = validateForm(req as Request, emojiFields, {
        defaultHtmlNotAllowed: 'Ni ddylai {fieldName} gynnwys HTML, fel <b>',
      });

      expect(errors.testField).toBe('Ni ddylai Test field gynnwys HTML, fel <b>');
    });

    it('should keep a "<" that does not start a tag', () => {
      const req = { body: { testField: '1 bed < 2 beds' }, session: {} } as Partial<Request>;

      const errors = validateForm(req as Request, emojiFields, {});

      expect(errors.testField).toBeUndefined();
      expect(req.body.testField).toBe('1 bed < 2 beds');
    });

    it('should save input without its HTML on Save for later, and still report it refused', () => {
      const req = {
        body: { testField: '<script>alert(1)</script>hello', action: 'saveForLater' },
        session: {},
      } as Partial<Request>;

      const errors = validateForm(req as Request, emojiFields, {});

      expect(req.body.testField).toBe('hello');
      expect(errors.testField).toBe('Test field must not include HTML, such as <b>');
    });
  });

  it('should name an answer made only of tags as refused on Save for later, though nothing is left of it', () => {
    const locals: Record<string, unknown> = {};
    const req = {
      body: { testField: '<b></b>', action: 'saveForLater' },
      session: {},
      res: { locals },
    } as unknown as Request;

    validateForm(req, [{ name: 'testField', type: 'text' }], {});

    expect(req.body.testField).toBe('');
    expect(locals.saveForLaterHtmlFields).toEqual(['testField']);
  });

  describe('spaces and invisible characters', () => {
    const nameFields: FormFieldConfig[] = [{ name: 'lastName', type: 'text', required: true, maxLength: 60 }];

    it('should not count trailing spaces towards the length limit (HDPI-10425)', () => {
      const req = { body: { lastName: `${'X'.repeat(59)}   ` }, session: {} } as Partial<Request>;

      const errors = validateForm(req as Request, nameFields, {});

      expect(errors.lastName).toBeUndefined();
      expect(req.body.lastName).toBe('X'.repeat(59));
    });

    it('should still refuse an answer over the limit once trimmed', () => {
      const req = { body: { lastName: ` ${'X'.repeat(61)} ` }, session: {} } as Partial<Request>;

      const errors = validateForm(req as Request, nameFields, {});

      expect(errors.lastName).toBe('Must be 60 characters or less');
    });

    it.each(['\u200B', '\u200D', ' \u200B\u2060 ', '\uFEFF'])(
      'should treat an answer of only invisible characters (%j) as missing (HDPI-10426)',
      typed => {
        const req = { body: { lastName: typed }, session: {} } as Partial<Request>;

        const errors = validateForm(req as Request, nameFields, {});

        expect(errors.lastName).toBe('This field is required');
      }
    );

    it('should remove zero-width spaces inside an answer', () => {
      const req = { body: { lastName: 'Jo\u200B' }, session: {} } as Partial<Request>;

      const errors = validateForm(req as Request, nameFields, {});

      expect(errors.lastName).toBeUndefined();
      expect(req.body.lastName).toBe('Jo');
    });

    it('should keep joiners that are part of how a name is spelled', () => {
      const req = { body: { lastName: 'می\u200Cخواهم' }, session: {} } as Partial<Request>;

      const errors = validateForm(req as Request, nameFields, {});

      expect(errors.lastName).toBeUndefined();
      expect(req.body.lastName).toBe('می\u200Cخواهم');
    });
  });
});
