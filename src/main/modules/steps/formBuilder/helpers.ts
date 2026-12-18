import type { Request } from 'express';
import type { TFunction } from 'i18next';
import _ from 'lodash';

import {
  stripHtmlTags,
  withoutInvisibleCharacters,
  withoutMeaninglessCharacters,
} from '../../../steps/utils/fieldValidators';

import { getNestedFieldName, isOptionSelected } from './conditionalFields';
import { getDateTranslationKey, validateDateField } from './dateValidation';
import type { FormError } from './errorUtils';

import { Logger } from '@modules/logger';
import type { FormFieldConfig } from '@modules/steps/formBuilder/formFieldConfig.interface';
import type { StepFormData } from '@modules/steps/stepFormData.interface';

const logger = Logger.getLogger('form-builder-helpers');

const DATE_ERROR_PREFIX = 'errors.date.';

/**
 * A translation function for one date field, which uses the step's `dateErrors.<field>.<key>` message in place of
 * `errors.date.<key>` when it has one, so pages with several dates can word each one's errors.
 */
function dateFieldTranslation(t: TFunction | undefined, fieldName: string): TFunction | undefined {
  if (!t) {
    return t;
  }
  const baseName = fieldName.split('.').pop() ?? fieldName;
  return ((key: string | string[], options?: unknown) => {
    if (typeof key === 'string' && key.startsWith(DATE_ERROR_PREFIX)) {
      const scopedKey = `dateErrors.${baseName}.${key.slice(DATE_ERROR_PREFIX.length)}`;
      const scoped = (t as (k: string, o?: unknown) => unknown)(scopedKey, options);
      if (typeof scoped === 'string' && scoped !== scopedKey) {
        return scoped;
      }
    }
    return (t as (k: string | string[], o?: unknown) => unknown)(key, options);
  }) as TFunction;
}

export function getTranslation(
  t: TFunction,
  key: string,
  fallback?: string,
  interpolation?: Record<string, unknown>
): string | undefined {
  const options = { returnObjects: true, returnEmptyString: true, ...interpolation };
  const result = t(key, options) as unknown;
  if (typeof result === 'string' && result !== key && !result.includes('returned an object instead of string')) {
    return result;
  }
  return fallback;
}

/**
 * Normalizes a single checkbox field value to an array
 * Handles string, array, and other value types consistently
 * Also handles edge case where arrays contain objects with numeric keys: [{ '0': 'value1', '1': 'value2' }]
 */
export function normalizeCheckboxValue(value: unknown): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (typeof value === 'string') {
    return [value];
  }
  if (Array.isArray(value)) {
    // Handle edge case: array containing object(s) with numeric keys
    // e.g., [{ '0': 'value1', '1': 'value2' }] or [{ '0': 'value1' }, { '0': 'value2' }]
    if (value.length > 0 && typeof value[0] === 'object' && value[0] !== null && !Array.isArray(value[0])) {
      const extractedValues: string[] = [];
      for (const item of value) {
        if (typeof item === 'object' && item !== null && !Array.isArray(item)) {
          // Extract all values from object with numeric keys
          const objValues = Object.values(item).filter(v => typeof v === 'string') as string[];
          extractedValues.push(...objValues);
        } else if (typeof item === 'string') {
          extractedValues.push(item);
        }
      }
      return extractedValues.length > 0 ? extractedValues : [];
    }
    // Normal array of strings
    return value.filter(v => typeof v === 'string') as string[];
  }
  // Handle edge case where value exists but is not string or array
  return [value as string];
}

/**
 * Normalizes checkbox values to arrays before validation
 * This must run before validation because validation functions (like required functions)
 * need normalized checkbox arrays to work correctly
 */
export function normalizeCheckboxFields(req: Request, fields: FormFieldConfig[]): void {
  for (const field of fields) {
    if (field.type === 'checkbox') {
      // Always normalize checkbox values to arrays, even if they don't exist yet
      // This ensures consistent handling in production vs development
      req.body[field.name] = normalizeCheckboxValue(req.body[field.name]);
    }
  }
}

/**
 * Processes all field data (checkbox normalization + date field consolidation)
 * This should run AFTER validation because date field validation expects individual day/month/year keys
 */
export function processFieldData(req: Request, fields: FormFieldConfig[]): void {
  for (const field of fields) {
    if (field.type === 'checkbox') {
      // Normalize checkbox values (in case they weren't normalized before validation)
      req.body[field.name] = normalizeCheckboxValue(req.body[field.name]);
    } else if (field.type === 'date') {
      const day = req.body[`${field.name}-day`]?.trim() || '';
      const month = req.body[`${field.name}-month`]?.trim() || '';
      const year = req.body[`${field.name}-year`]?.trim() || '';

      req.body[field.name] = { day, month, year };
      delete req.body[`${field.name}-day`];
      delete req.body[`${field.name}-month`];
      delete req.body[`${field.name}-year`];
    }
  }
}

export function getTranslationErrors(
  t: TFunction,
  fields: FormFieldConfig[],
  parentFieldName?: string,
  interpolation?: Record<string, unknown>
): Record<string, string> {
  const translationErrors: Record<string, string> = {};

  const getStringTranslation = (key: string): string | undefined => {
    // Ask for objects so we can detect object-valued keys safely
    // Pass interpolation values if provided
    const options = { returnObjects: true, ...interpolation };
    const result = t(key, options) as unknown;
    return typeof result === 'string' && result !== key ? result : undefined;
  };

  for (const field of fields) {
    // Get the nested field name if this is a subField
    const fieldName = parentFieldName ? getNestedFieldName(parentFieldName, field.name) : field.name;

    // For subFields, prioritize field.errorMessage (which is usually 'errors.subFieldName')
    // For top-level fields, check both the nested name and errorMessage property
    if (parentFieldName && field.errorMessage) {
      // If errorMessage is a translation key (starts with 'errors.'), translate it
      if (typeof field.errorMessage === 'string' && field.errorMessage.startsWith('errors.')) {
        const subFieldErrorKey = field.errorMessage;
        const subFieldErrorMsg = getStringTranslation(field.errorMessage);
        if (subFieldErrorMsg && subFieldErrorMsg !== subFieldErrorKey) {
          // Use nested field name as the key (e.g., 'contactMethod.emailAddress')
          translationErrors[fieldName] = subFieldErrorMsg;
        } else {
          // Debug: translation not found
          logger.debug(
            `Translation not found for key "${subFieldErrorKey}" for subField "${fieldName}". Translation returned: "${subFieldErrorMsg}"`
          );
        }
      }
    } else {
      // For top-level fields, check error message translation using the field name
      // Prefer flat string keys (errors.<field>) used across the service.
      const errorKey = `errors.${field.name}`;
      const errorMsg = getStringTranslation(errorKey);
      if (errorMsg) {
        translationErrors[field.name] = errorMsg;
      }

      // Also check the errorMessage property if set
      if (field.errorMessage && typeof field.errorMessage === 'string' && field.errorMessage.startsWith('errors.')) {
        const errorMsgFromProperty = interpolation ? t(field.errorMessage, interpolation) : t(field.errorMessage);
        if (errorMsgFromProperty && errorMsgFromProperty !== field.errorMessage) {
          translationErrors[field.name] = errorMsgFromProperty;
        }
      }
    }

    // Recursively process subFields if this is a radio/checkbox field
    if ((field.type === 'radio' || field.type === 'checkbox') && field.options) {
      for (const option of field.options) {
        if (option.subFields) {
          // Recursively collect error translations from subFields
          // Pass the current fieldName (which may already be nested) as the parent
          // But we need to use the simple field.name for the parent, not fieldName
          const subFieldErrors = getTranslationErrors(t, Object.values(option.subFields), field.name, interpolation);
          Object.assign(translationErrors, subFieldErrors);
        }
      }
    }
  }

  return translationErrors;
}

export function getCustomErrorTranslations(t: TFunction, fields: FormFieldConfig[]): Record<string, string> {
  const stepSpecificErrors: Record<string, string> = {};

  const nestedKeys = ['required', 'custom', 'missingOne', 'missingTwo', 'futureDate'];
  const commonErrorKeys = [
    'defaultRequired',
    'defaultInvalid',
    'defaultMaxLength',
    'defaultSpecialCharacter',
    'defaultHtmlNotAllowed',
  ];

  for (const key of commonErrorKeys) {
    const errorKey = `errors.${key}`;
    const translation = t(errorKey);
    if (translation && translation !== errorKey) {
      stepSpecificErrors[key] = translation;
    }
  }

  const addMaxLengthTranslation = (fieldName: string): void => {
    const baseFieldName = fieldName.split('.').pop() || fieldName;
    const translationKey = `errors.${baseFieldName}MaxLength`;
    const translation = t(translationKey);
    if (translation && translation !== translationKey) {
      stepSpecificErrors[`${fieldName}.maxLength`] = translation;
    }
  };

  const visitField = (field: FormFieldConfig): void => {
    addMaxLengthTranslation(field.name);

    // For nested fields (e.g., 'parent.child'), extract base name for translation lookup
    const baseFieldName = field.name.split('.').pop() || field.name;

    // Load error translations for both full field name and base field name
    // This supports both direct fields and subFields
    for (const nestedKey of nestedKeys) {
      // Check full field name pattern (e.g., errors.fieldName.required)
      if (!field.name.includes('.')) {
        const nestedErrorKey = `errors.${field.name}.${nestedKey}`;
        const nestedError = t(nestedErrorKey);
        if (nestedError && nestedError !== nestedErrorKey) {
          if (field.type === 'date') {
            const dateKey = getDateTranslationKey(nestedKey);
            if (dateKey) {
              stepSpecificErrors[dateKey] = nestedError;
            }
          }
          stepSpecificErrors[`${field.name}.${nestedKey}`] = nestedError;
        }
      }

      // Also check base field name pattern for subFields (e.g., errors.childFieldName.required)
      // This allows subFields to have translations like errors.rentArrearsAmountCorrection.required
      if (field.name.includes('.') && baseFieldName !== field.name) {
        const baseErrorKey = `errors.${baseFieldName}.${nestedKey}`;
        const baseError = t(baseErrorKey);
        if (baseError && baseError !== baseErrorKey) {
          stepSpecificErrors[`${field.name}.${nestedKey}`] = baseError;
        }
      }
    }

    if ((field.type === 'radio' || field.type === 'checkbox') && field.options) {
      for (const option of field.options) {
        if (!option.subFields) {
          continue;
        }

        for (const subField of Object.values(option.subFields)) {
          const nestedName = subField.name.includes('.') ? subField.name : `${field.name}.${subField.name}`;
          visitField({ ...subField, name: nestedName });
        }
      }
    }
  };

  for (const field of fields) {
    visitField(field);
  }

  return stepSpecificErrors;
}

export interface FormDataScope {
  journey: string;
  caseReference: string;
}

// Bucket used when a request has no step context (journey) or no case reference.
export const DEFAULT_FORM_DATA_SCOPE = 'default';

export function getCaseReference(req: Request): string {
  const caseReference = req.res?.locals.validatedCase?.id ?? req.params?.caseReference;
  if (!caseReference) {
    throw new Error('No case reference available on request');
  }
  return String(caseReference);
}

// Form data is stored per journey and per case so that two journeys (which may share
// step names such as check-your-answers) or two cases never see each other's answers.
export function getFormDataScope(req: Request): FormDataScope {
  const caseReference = req.res?.locals.validatedCase?.id ?? req.params?.caseReference;
  return {
    journey: req.res?.locals.step?.journey ?? DEFAULT_FORM_DATA_SCOPE,
    caseReference: caseReference ? String(caseReference) : DEFAULT_FORM_DATA_SCOPE,
  };
}

export const getAllFormData = (req: Request, scope = getFormDataScope(req)): Record<string, StepFormData> => {
  return req.session?.formData?.[scope.journey]?.[scope.caseReference] ?? {};
};

export const getFormData = (req: Request, stepName: string): StepFormData => {
  return getAllFormData(req)[stepName] || {};
};

export const setFormData = (req: Request, stepName: string, data: StepFormData): void => {
  const { journey, caseReference } = getFormDataScope(req);
  const journeyFormData = ((req.session.formData ??= {})[journey] ??= {});
  (journeyFormData[caseReference] ??= {})[stepName] = data;
};

export const clearFormData = (req: Request, scope = getFormDataScope(req)): void => {
  delete req.session.formData?.[scope.journey]?.[scope.caseReference];
};

export function validateForm(
  req: Request,
  fields: FormFieldConfig[],
  translations?: Record<string, string>,
  allFormData?: Record<string, unknown>,
  t?: TFunction
): Record<string, FormError> {
  const errors: Record<string, FormError> = {};
  // Build formData from current request body (before processing date fields)
  const formData: Record<string, unknown> = { ...req.body };

  // Merge allFormData if provided, otherwise get from session
  const mergedAllData: Record<string, unknown> =
    allFormData || Object.values(getAllFormData(req)).reduce((acc, stepData) => ({ ...acc, ...stepData }), {});

  // Merge current form data into all data for validation context
  const validationAllData = { ...mergedAllData, ...formData };

  /** The field's short name for error messages, such as "First name". */
  const fieldDisplayName = (field: FormFieldConfig, fieldName: string): string => {
    const translationLabelKey =
      typeof field.translationKey === 'object' ? field.translationKey.label : field.translationKey;
    const shortName = t ? getTranslation(t, `fieldNames.${fieldName.split('.').pop()}`) : undefined;
    const resolvedLabel = translationLabelKey && t ? getTranslation(t, translationLabelKey) : undefined;
    if (shortName ?? resolvedLabel) {
      return (shortName ?? resolvedLabel) as string;
    }
    const lastSegment = _.startCase(fieldName.split('.').pop() ?? fieldName);
    return lastSegment.charAt(0).toUpperCase() + lastSegment.slice(1).toLowerCase();
  };

  // Helper function to validate a single field (including nested subFields)
  const validateField = (field: FormFieldConfig, parentFieldName?: string, parentOptionValue?: string): void => {
    // Check if field should be validated (is visible)
    // For nested fields, check if parent option is selected
    if (parentFieldName && parentOptionValue) {
      const parentValue = formData[parentFieldName] || validationAllData[parentFieldName];
      const parentField = fields.find(f => f.name === parentFieldName);
      const fieldType = parentField?.type === 'checkbox' ? 'checkbox' : 'radio';

      if (!isOptionSelected(parentValue, parentOptionValue, fieldType)) {
        // Field is hidden, skip validation
        return;
      }
    }

    // Evaluate required function if it's a function
    let isRequired = false;
    if (field.required !== undefined) {
      if (typeof field.required === 'function') {
        try {
          isRequired = field.required(formData, validationAllData, req);
        } catch (err) {
          logger.error(`Error evaluating required function for field ${field.name}:`, err);
          isRequired = false;
        }
      } else {
        isRequired = field.required;
      }
    }

    // Get field value - handle nested field names
    const fieldName = parentFieldName ? getNestedFieldName(parentFieldName, field.name) : field.name;
    let value: unknown;

    if (parentFieldName) {
      // For nested fields, check if parent field value contains subField data
      const parentValue = formData[parentFieldName];
      // Check if parentValue is a plain object (not an array) that might contain subField data
      // Arrays are objects in JavaScript, so we need to exclude them explicitly
      if (typeof parentValue === 'object' && parentValue !== null && !Array.isArray(parentValue)) {
        value = (parentValue as Record<string, unknown>)[field.name];
      }
      // If value is still undefined, try direct access with nested name
      if (value === undefined) {
        value = req.body[fieldName] || formData[fieldName];
      }
    } else {
      value = req.body[field.name];
    }

    if (field.type === 'date') {
      // Nested date fields use parent-prefixed keys, top-level date fields don’t.
      const prefix = parentFieldName ? `${parentFieldName}.${field.name}` : field.name;
      const dayKey = `${prefix}-day`;
      const monthKey = `${prefix}-month`;
      const yearKey = `${prefix}-year`;

      const day = req.body[dayKey]?.trim() || '';
      const month = req.body[monthKey]?.trim() || '';
      const year = req.body[yearKey]?.trim() || '';
      const anyValueProvided = day || month || year;

      const dateError = validateDateField(
        day,
        month,
        year,
        isRequired || anyValueProvided,
        dateFieldTranslation(t, fieldName),
        field.noFutureDate,
        field.noCurrentDate,
        field.noPastDate,
        translations
      );

      if (dateError) {
        errors[fieldName] = dateError;
      }

      const dateValue = { day, month, year };

      // Run validator function if provided
      if (field.validator && value !== undefined && !errors[fieldName]) {
        try {
          const validatorResult = field.validator(dateValue, formData, validationAllData, req);
          if (validatorResult !== true) {
            const errorMsg = typeof validatorResult === 'string' ? validatorResult : 'Invalid date';
            if (!errors[fieldName]) {
              errors[fieldName] = errorMsg;
            }
          }
        } catch (err) {
          logger.error(`Error running validator function for field ${field.name}:`, err);
        }
      }

      // Run validate function if provided
      if (field.validate && !errors[fieldName]) {
        try {
          const customError = field.validate(dateValue, formData, validationAllData, req);
          if (customError) {
            errors[fieldName] = customError.startsWith('errors.')
              ? translations?.[customError.replace('errors.', '')] || customError
              : customError;
          }
        } catch (err) {
          logger.error(`Error running validate function for field ${field.name}:`, err);
        }
      }
    } else {
      if (
        typeof value === 'string' &&
        (field.type === 'character-count' || field.type === 'text' || field.type === 'textarea')
      ) {
        // Surrounding spaces and characters that never change how text reads are not part of an answer, so they
        // don't count towards the length limit. An answer of only invisible characters is blank.
        const trimmed = withoutMeaninglessCharacters(value).trim();
        const tidied = withoutInvisibleCharacters(trimmed).trim() === '' ? '' : trimmed;
        if (tidied !== value) {
          value = tidied;
          req.body[fieldName] = tidied;
          formData[fieldName] = tidied;
        }
        // Input that looks like HTML is refused rather than silently changed, so an answer is never saved as
        // something other than what was typed. Save for later ignores errors: it saves the answer without the HTML
        // for a journey that doesn't act on them, and the error tells one that does that the answer was refused.
        const sanitizedText = stripHtmlTags(tidied);
        if (sanitizedText !== tidied) {
          if (req.body?.action === 'saveForLater') {
            value = sanitizedText;
            req.body[fieldName] = sanitizedText;
            formData[fieldName] = sanitizedText;
            if (sanitizedText.trim() === '' && req.res?.locals) {
              // Nothing is left of the answer, so a journey that keeps the saved answer can't tell it was typed
              req.res.locals.saveForLaterHtmlFields = [
                ...((req.res.locals.saveForLaterHtmlFields as string[] | undefined) ?? []),
                fieldName,
              ];
            }
          }
          const htmlNotAllowedMsg = translations?.defaultHtmlNotAllowed?.replace(
            '{fieldName}',
            fieldDisplayName(field, fieldName)
          );
          errors[fieldName] =
            htmlNotAllowedMsg || `${fieldDisplayName(field, fieldName)} must not include HTML, such as <b>`;
        }
      }

      const isMissing =
        field.type === 'checkbox'
          ? !value || (Array.isArray(value) && value.length === 0) || (typeof value === 'string' && !value.trim())
          : value === undefined || value === null || value === '' || (typeof value === 'string' && !value.trim());

      if (isRequired && isMissing) {
        // Check translations first (which contains translated errorMessage), then field.errorMessage, then defaults
        // field.errorMessage can be either a translation key or a direct message
        // Check for field-specific required error first (e.g., 'fieldName.required'), then generic field error
        errors[fieldName] =
          translations?.[`${fieldName}.required`] ||
          translations?.[fieldName] ||
          field.errorMessage ||
          translations?.defaultRequired ||
          'This field is required';
      }

      if (field.validator && value !== undefined && value !== null && value !== '') {
        try {
          const validatorResult = field.validator(value, formData, validationAllData, req);

          if (validatorResult !== true) {
            let errorMsg: string;

            // Use translation function if available, else translations map, else fallback
            if (typeof validatorResult === 'string') {
              errorMsg = t ? t(validatorResult) : translations?.[validatorResult] || validatorResult;
            } else {
              errorMsg = 'Invalid value';
            }

            // Only set if there isn't already an error
            if (!errors[fieldName]) {
              errors[fieldName] = errorMsg;

              // Debug logging
              const translatedMsg = translations?.[fieldName];
              if (!translatedMsg) {
                logger.debug(
                  `No translation found for validator of field "${fieldName}". Available keys: ${Object.keys(
                    translations || {}
                  ).join(', ')}`
                );
              }
            }
          }
        } catch (err) {
          logger.error(`Error running validator function for field ${field.name}:`, err);
        }
      }

      // Run validation checks if value is present
      if (value !== undefined && value !== null && value !== '') {
        // Pattern validation
        if (field.pattern && typeof value === 'string' && value.trim() !== '') {
          const regex = new RegExp(field.pattern);
          if (!regex.test(value.trim())) {
            if (!errors[fieldName]) {
              // Use translated error message if available, then field.errorMessage, then default
              errors[fieldName] =
                translations?.[fieldName] || field.errorMessage || translations?.defaultInvalid || 'Invalid format';
            }
          }
        }

        // MaxLength validation
        if (field.maxLength && typeof value === 'string' && value.length > field.maxLength) {
          if (!errors[fieldName]) {
            const fieldSpecificMaxLengthMsg = translations?.[`${fieldName}.maxLength`];
            const defaultMaxLengthMsg = translations?.defaultMaxLength?.replace('{max}', field.maxLength.toString());
            errors[fieldName] =
              fieldSpecificMaxLengthMsg || defaultMaxLengthMsg || `Must be ${field.maxLength} characters or less`;
          }
        }

        //emoji validation
        if (field.type === 'character-count' || field.type === 'text' || (field.type === 'textarea' && value)) {
          const text = (value as string)?.trim();
          const allowedCharsRegex = /^[^\p{Emoji_Presentation}\p{Extended_Pictographic}]+$/u;

          if (!allowedCharsRegex.test(text)) {
            if (!errors[fieldName]) {
              const displayName = fieldDisplayName(field, fieldName);
              const defaultSpecialCharacterMsg = translations?.defaultSpecialCharacter?.replace(
                '{fieldName}',
                displayName
              );
              errors[fieldName] =
                defaultSpecialCharacterMsg ||
                `${displayName} must only include letters a to z, and special characters such as hyphens, spaces and apostrophes`;
            }
          }
        }

        // Run validate function if provided (cross-field validation)
        if (field.validate) {
          try {
            const customError = field.validate(value, formData, validationAllData, req);
            if (customError) {
              if (!errors[fieldName]) {
                errors[fieldName] = customError.startsWith('errors.')
                  ? translations?.[customError.replace('errors.', '')] || customError
                  : customError;
              }
            }
          } catch (err) {
            logger.error(`Error running validate function for field ${field.name}:`, err);
          }
        }
      } else if (!isRequired && field.validate) {
        // Run validate function even for empty values if field is not required
        try {
          const customError = field.validate(value, formData, validationAllData, req);
          if (customError) {
            if (!errors[fieldName]) {
              errors[fieldName] = customError.startsWith('errors.')
                ? translations?.[customError.replace('errors.', '')] || customError
                : customError;
            }
          }
        } catch (err) {
          logger.error(`Error running validate function for field ${field.name}:`, err);
        }
      }
    }

    // Validate nested subFields if this is a radio/checkbox field with options
    if ((field.type === 'radio' || field.type === 'checkbox') && field.options) {
      let fieldValue: unknown;
      if (parentFieldName) {
        const parentValue = formData[parentFieldName];
        if (typeof parentValue === 'object' && parentValue !== null) {
          fieldValue = (parentValue as Record<string, unknown>)[field.name];
        }
        if (fieldValue === undefined) {
          fieldValue = formData[getNestedFieldName(parentFieldName, field.name)];
        }
      } else {
        fieldValue = formData[field.name] || req.body[field.name];
      }

      for (const option of field.options) {
        if (option.subFields && option.value && isOptionSelected(fieldValue, option.value, field.type)) {
          // Validate each subField recursively
          for (const [subFieldName, subField] of Object.entries(option.subFields)) {
            // Set the name on the subField if not already set
            const subFieldWithName = { ...subField, name: subFieldName };
            validateField(subFieldWithName, field.name, option.value);
          }
        }
      }
    }
  };

  // Validate all top-level fields
  for (const field of fields) {
    validateField(field);
  }

  return errors;
}
