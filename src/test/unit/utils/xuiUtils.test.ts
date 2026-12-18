import config from 'config';
import { NextFunction, Request } from 'express';

import { CallbackRejectedError, HTTPError } from '../../../main/HttpError';

import * as manageCaseRedirect from '@utils/manageCaseRedirect';
import {
  ValidationIssue,
  errorSummary,
  formatCaseTitleAddress,
  formatConfirmationPanelAddress,
  formatDateTime,
  getStepCancelUrl,
  manageCaseDetailsUrl,
  mapXuiValidation,
  refusedXuiEvent,
  xuiHeaderModel,
} from '@utils/xuiUtils';

describe('xuiUtils', () => {
  describe('refusedXUIEvent', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let res: any;
    let next: jest.Mock;

    beforeEach(() => {
      res = {
        status: jest.fn().mockReturnThis(),
        send: jest.fn(),
      };

      next = jest.fn();
    });

    it('should handle CallbackRejectedError', () => {
      const error = new CallbackRejectedError(['Rejected'], 400);
      const rejected = jest.fn();

      refusedXuiEvent(res, next as NextFunction, error, rejected);

      expect(rejected).toHaveBeenCalledWith(error);
      expect(next).not.toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalled();
    });

    it('should handle 403 error message', () => {
      const error = new HTTPError('Forbidden', 403);

      refusedXuiEvent(res, next as NextFunction, error);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.send).toHaveBeenCalledWith('Not Found');
      expect(next).not.toHaveBeenCalled();
    });

    it('should handle 404 error message', () => {
      const error = new HTTPError('Not Found', 404);

      refusedXuiEvent(res, next as NextFunction, error);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.send).toHaveBeenCalledWith('Not Found');
      expect(next).not.toHaveBeenCalled();
    });

    it('should pass any other error to next', () => {
      const error = new Error('Something went wrong');

      refusedXuiEvent(res, next as NextFunction, error);

      expect(next).toHaveBeenCalledWith(error);
      expect(res.status).not.toHaveBeenCalled();
      expect(res.send).not.toHaveBeenCalled();
    });

    it('should pass a CallbackRejectedError to next', () => {
      const error = new CallbackRejectedError(['Rejected'], 422);

      refusedXuiEvent(res, next as NextFunction, error);

      expect(next).toHaveBeenCalledWith(error);
      expect(res.status).not.toHaveBeenCalled();
    });

    it.each([400, 401, 500, 502])('should pass an HTTPError with status %s to next', status => {
      const error = new HTTPError('Failed', status);

      refusedXuiEvent(res, next as NextFunction, error);

      expect(next).toHaveBeenCalledWith(error);
      expect(res.status).not.toHaveBeenCalled();
      expect(res.send).not.toHaveBeenCalled();
    });
  });

  describe('errorSummary', () => {
    it('should return undefined when there are no validation issues', () => {
      expect(errorSummary([])).toBeUndefined();
    });

    it('should return an error summary when validation issues exist', () => {
      const issues: ValidationIssue[] = [
        {
          id: 'firstName',
          message: 'Enter a first name',
        },
        {
          id: 'lastName',
          message: 'Enter a last name',
        },
      ];

      expect(errorSummary(issues)).toEqual({
        titleText: 'There is a problem',
        errorList: [
          {
            text: 'Enter a first name',
            href: '#firstName',
          },
          {
            text: 'Enter a last name',
            href: '#lastName',
          },
        ],
      });
    });
  });

  describe('mapXuiValidation', () => {
    it('should return an empty object when no validation issues exist', () => {
      expect(mapXuiValidation([])).toEqual({});
    });

    it('should map a single validation issue', () => {
      const issues: ValidationIssue[] = [
        {
          id: 'firstName',
          message: 'Enter a first name',
        },
      ];

      expect(mapXuiValidation(issues)).toEqual({
        firstName: {
          text: 'Enter a first name',
        },
      });
    });

    it('should map multiple validation issues', () => {
      const issues: ValidationIssue[] = [
        {
          id: 'firstName',
          message: 'Enter a first name',
        },
        {
          id: 'lastName',
          message: 'Enter a last name',
        },
      ];

      expect(mapXuiValidation(issues)).toEqual({
        firstName: {
          text: 'Enter a first name',
        },
        lastName: {
          text: 'Enter a last name',
        },
      });
    });
  });

  describe('manageCaseDetailsUrl', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('should return the generated manage case URL', () => {
      jest.spyOn(manageCaseRedirect, 'buildManageCaseDetailsRedirect').mockReturnValue('https://example.com/case/123');

      const result = manageCaseDetailsUrl('123');

      expect(manageCaseRedirect.buildManageCaseDetailsRedirect).toHaveBeenCalledWith(
        config.get('redirects.manageCaseReturnURL'),
        '123'
      );
      expect(result).toBe('https://example.com/case/123');
    });

    it('should throw an HTTPError when the manage case URL is not configured', () => {
      jest.spyOn(manageCaseRedirect, 'buildManageCaseDetailsRedirect').mockReturnValue(undefined);

      expect(() => manageCaseDetailsUrl('123')).toThrow(HTTPError);

      expect(() => manageCaseDetailsUrl('123')).toThrow('The Manage Case return URL is not configured');
    });

    it('should build the case details URL from the configured Manage Case URL', () => {
      expect(manageCaseDetailsUrl('1794231546115667')).toBe(
        `${config.get<string>('redirects.manageCaseReturnURL')}/1794231546115667`
      );
    });
  });

  describe('formatShortAddress', () => {
    it('returns undefined when address is undefined', () => {
      expect(formatConfirmationPanelAddress(undefined)).toBeUndefined();
    });

    it('joins non-empty address parts with comma and space', () => {
      expect(
        formatConfirmationPanelAddress({
          AddressLine1: '1 High Street',
          AddressLine2: '',
          AddressLine3: undefined,
          PostTown: 'London',
          County: '',
          PostCode: 'E1 1AA',
        })
      ).toBe('1 High Street, London, E1 1AA');
    });

    it('should ignore address line 2, address line 3 and country', () => {
      expect(
        formatConfirmationPanelAddress({
          AddressLine1: '1 High Street',
          AddressLine2: '2nd Suburb',
          AddressLine3: '3rd District',
          PostTown: 'London',
          County: 'UK',
          PostCode: 'E1 1AA',
        })
      ).toBe('1 High Street, London, E1 1AA');
    });
  });

  describe('xuiHeaderModel', () => {
    const request = (roles?: unknown): Request =>
      ({ session: roles === undefined ? {} : { user: { roles } } }) as unknown as Request;

    it('should get xui assets and configure header config', () => {
      const headerModel = xuiHeaderModel(request(['caseworker-pcs']));
      const xuiUri = config.get<string>('xui.uri');

      expect(headerModel.title.href).toBe(`${xuiUri}/`);
      expect(headerModel.assetsPath).toBe('/assets/ui-component-lib');
      expect(headerModel.accountNav.items).toEqual([{ id: 'sign-out', text: 'Sign out', href: '/logout' }]);
    });

    it('should choose the header from the user’s roles, ignoring case and spaces', () => {
      expect(xuiHeaderModel(request([' CASEWORKER-PCS-JUDGE '])).theme.key).toBe('judicial');
      expect(xuiHeaderModel(request(['caseworker-pcs'])).theme.key).toBe('default');
    });

    it('should add the role assignments the event is limited to', () => {
      const headerModel = xuiHeaderModel(request(['caseworker-pcs']), ['judge']);

      expect(headerModel.theme.key).toBe('judicial');
      expect(headerModel.title.text).toBe('Judicial Case Manager');
    });
  });

  describe('formatDateTime', () => {
    it.each([
      ['2026-07-01T13:05:00.000', '1 Jul 2026, 1:05 PM'],
      ['2026-09-01T13:05:00.000', '1 Sep 2026, 1:05 PM'],
      ['2026-01-15T13:05:00.000', '15 Jan 2026, 1:05 PM'],
      ['2026-03-01T00:00:00.000', '1 Mar 2026, 12:00 AM'],
      ['2026-01-15T12:30:00.000', '15 Jan 2026, 12:30 PM'],
      [undefined, ''],
      ['not a date', ''],
    ])('formats dateTime %s', (dateTime, expected) => {
      expect(formatDateTime(dateTime)).toBe(expected);
    });
  });

  describe('formatConfirmationPanelAddress', () => {
    it('returns undefined when address is undefined', () => {
      expect(formatCaseTitleAddress(undefined)).toBeUndefined();
    });

    it('shows every address line, town, county and postcode in order, without the country', () => {
      expect(
        formatCaseTitleAddress({
          AddressLine1: '264a',
          AddressLine2: 'Flat 2',
          AddressLine3: 'Upper Richmond Road',
          PostTown: 'London',
          County: 'Greater London',
          PostCode: 'SW15 6TQ',
          Country: 'United Kingdom',
        })
      ).toBe('264a, Flat 2, Upper Richmond Road, London, Greater London, SW15 6TQ');
    });

    it('skips empty parts, so a street in address line 3 still shows', () => {
      expect(
        formatCaseTitleAddress({
          AddressLine1: '264a',
          AddressLine2: '',
          AddressLine3: 'Upper Richmond Road',
          PostTown: 'London',
          County: undefined,
          PostCode: 'SW15 6TQ',
        })
      ).toBe('264a, Upper Richmond Road, London, SW15 6TQ');
    });
  });

  describe('getStepCancelUrl', () => {
    it('should return null if request URL cannot be parsed', () => {
      const cancelUrl = getStepCancelUrl({
        protocol: 'http',
        host: 'some.host',
        originalUrl: 'invalid url path',
      } as unknown as Request);

      expect(cancelUrl).toBe(null);
    });

    it('should set the cancel parameter when no query params', () => {
      const cancelUrl = getStepCancelUrl({
        protocol: 'http',
        host: 'some.host',
        originalUrl: '/some/path',
      } as unknown as Request);

      expect(cancelUrl).toBe('/some/path?cancel=true');
    });

    it('should set the cancel parameter when existing query params', () => {
      const cancelUrl = getStepCancelUrl({
        protocol: 'http',
        host: 'some.host',
        originalUrl: '/some/path?foo=bar',
      } as unknown as Request);

      const [path, query] = cancelUrl!.split('?');

      expect(path).toBe('/some/path');

      const searchParams = new URLSearchParams(query);
      expect(searchParams.size).toEqual(2);
      expect(searchParams.get('foo')).toEqual('bar');
      expect(searchParams.get('cancel')).toEqual('true');
    });

    it('should set the cancel parameter when already in query params', () => {
      const cancelUrl = getStepCancelUrl({
        protocol: 'http',
        host: 'some.host',
        originalUrl: '/some/path?cancel=false',
      } as unknown as Request);

      expect(cancelUrl).toBe('/some/path?cancel=true');
    });
  });
});
