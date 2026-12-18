import config from 'config';

import {
  getCitizenClaims,
  getClaimIssueFee,
  getPropertyEligibility,
  getRootGreeting,
  validateAccessCode,
} from '@services/pcsApi/pcsApiService';

jest.mock('config', () => ({
  get: jest.fn(),
}));

jest.mock('@modules/http', () => ({
  http: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
    setToken: jest.fn(),
    setTokenRegenerator: jest.fn(),
  },
}));

jest.mock('node:fs/promises', () => ({
  readFile: jest.fn(),
}));

jest.mock('path', () => ({
  join: jest.fn(),
}));

const testApiBase = 'http://mock-api';
const mockHttp = require('../../../../main/modules/http').http;

describe('pcsApiService', () => {
  beforeEach(() => {
    (config.get as jest.Mock).mockReturnValue(testApiBase);
    jest.clearAllMocks();
  });

  test('should fetch root greeting', async () => {
    const expectedGreeting = 'test greeting';
    mockHttp.get.mockResolvedValue({ data: expectedGreeting });

    const actualGreeting = await getRootGreeting();
    expect(actualGreeting).toEqual(expectedGreeting);
    expect(mockHttp.get).toHaveBeenCalledWith(testApiBase);
  });

  test('should handle error when fetching root greeting', async () => {
    const error = new Error('Network error');
    mockHttp.get.mockRejectedValue(error);

    await expect(getRootGreeting()).rejects.toThrow('Network error');
    expect(mockHttp.get).toHaveBeenCalledWith(testApiBase);
  });

  describe('validateAccessCode', () => {
    const accessToken = 'test-access-token';
    const caseId = '1234567890123456';
    const accessCode = 'ABCD12345678';

    test('should return valid true on 200 response', async () => {
      mockHttp.post.mockResolvedValue({ status: 200 });
      const result = await validateAccessCode(accessToken, caseId, accessCode);
      expect(result).toEqual({ valid: true });
    });

    test('should return not_found error on 404 response', async () => {
      mockHttp.post.mockResolvedValue({ status: 404 });
      const result = await validateAccessCode(accessToken, caseId, accessCode);
      expect(result).toEqual({ valid: false, error: 'not_found' });
    });

    test('should return expired error on 410 response', async () => {
      mockHttp.post.mockResolvedValue({ status: 410 });
      const result = await validateAccessCode(accessToken, caseId, accessCode);
      expect(result).toEqual({ valid: false, error: 'expired' });
    });

    test('should return already_used error on 409 response', async () => {
      mockHttp.post.mockResolvedValue({ status: 409 });
      const result = await validateAccessCode(accessToken, caseId, accessCode);
      expect(result).toEqual({ valid: false, error: 'already_used' });
    });

    test('should return mismatch error on 422 response', async () => {
      mockHttp.post.mockResolvedValue({ status: 422 });
      const result = await validateAccessCode(accessToken, caseId, accessCode);
      expect(result).toEqual({ valid: false, error: 'mismatch' });
    });

    test('should return too_many_attempts with the Retry-After seconds on 429 response', async () => {
      mockHttp.post.mockResolvedValue({ status: 429, headers: { 'retry-after': '600' } });
      const result = await validateAccessCode(accessToken, caseId, accessCode);
      expect(result).toEqual({ valid: false, error: 'too_many_attempts', retryAfter: '600' });
    });

    test('should return too_many_attempts without a wait on a 429 response with no Retry-After', async () => {
      mockHttp.post.mockResolvedValue({ status: 429 });
      const result = await validateAccessCode(accessToken, caseId, accessCode);
      expect(result).toEqual({ valid: false, error: 'too_many_attempts', retryAfter: undefined });
    });

    test('should return unknown error on unexpected status', async () => {
      mockHttp.post.mockResolvedValue({ status: 500 });
      const result = await validateAccessCode(accessToken, caseId, accessCode);
      expect(result).toEqual({ valid: false, error: 'unknown' });
    });

    test('should return unknown error when request throws', async () => {
      mockHttp.post.mockRejectedValue(new Error('Network error'));
      const result = await validateAccessCode(accessToken, caseId, accessCode);
      expect(result).toEqual({ valid: false, error: 'unknown' });
    });
  });

  describe('getCitizenClaims', () => {
    const accessToken = 'test-access-token';

    test('returns array of claims on success', async () => {
      const claims = [{ caseReference: '1234567890123456', claimantName: 'John Doe', propertyPostcode: 'SW1A 1AA' }];
      mockHttp.get.mockResolvedValue({ data: claims });

      const result = await getCitizenClaims(accessToken);
      expect(result).toEqual(claims);
      expect(mockHttp.get).toHaveBeenCalledWith(
        `${testApiBase}/cases/citizen-claims`,
        expect.objectContaining({ headers: { Authorization: `Bearer ${accessToken}` } })
      );
    });

    test('throws when response data is not an array', async () => {
      mockHttp.get.mockResolvedValue({ data: null });
      await expect(getCitizenClaims(accessToken)).rejects.toThrow('Unexpected response from citizen-claims endpoint');
    });
  });

  describe('getPropertyEligibility', () => {
    test('asks about the postcode as the citizen, with the country when given', async () => {
      mockHttp.get.mockResolvedValue({ data: { status: 'NOT_ENGLAND_OR_WALES' } });
      await expect(getPropertyEligibility('token', 'LU1 1AB', 'England')).resolves.toEqual({
        status: 'NOT_ENGLAND_OR_WALES',
      });
      expect(mockHttp.get).toHaveBeenCalledWith(`${testApiBase}/cases/citizen-claims/property-eligibility`, {
        headers: { Authorization: 'Bearer token' },
        params: { postcode: 'LU1 1AB', legislativeCountry: 'England' },
      });
    });

    test('sends only the postcode when no country is given', async () => {
      mockHttp.get.mockResolvedValue({ data: { status: 'ELIGIBLE', legislativeCountry: 'England' } });
      await getPropertyEligibility('token', 'LU1 1AB');
      expect(mockHttp.get.mock.calls[0][1].params).toEqual({ postcode: 'LU1 1AB' });
    });

    test.each(['England', 'Wales'])('gives the country an eligible property is in: %s', async country => {
      mockHttp.get.mockResolvedValue({ data: { status: 'ELIGIBLE', legislativeCountry: country } });
      await expect(getPropertyEligibility('token', 'LU1 1AB')).resolves.toEqual({
        status: 'ELIGIBLE',
        legislativeCountry: country,
      });
    });

    test('gives the countries to choose between, in the order pcs-api gave them', async () => {
      mockHttp.get.mockResolvedValue({
        data: { status: 'LEGISLATIVE_COUNTRY_REQUIRED', legislativeCountries: ['England', 'Scotland'] },
      });
      await expect(getPropertyEligibility('token', 'LU1 1AB')).resolves.toEqual({
        status: 'LEGISLATIVE_COUNTRY_REQUIRED',
        legislativeCountries: ['England', 'Scotland'],
      });
    });

    test.each([[undefined], [[]], [['England', 5]], ['England']])('ignores the countries %j', async countries => {
      mockHttp.get.mockResolvedValue({
        data: { status: 'LEGISLATIVE_COUNTRY_REQUIRED', legislativeCountries: countries },
      });
      await expect(getPropertyEligibility('token', 'LU1 1AB')).resolves.toEqual({
        status: 'LEGISLATIVE_COUNTRY_REQUIRED',
      });
    });

    test('sends the country the claimant chose, whichever it is', async () => {
      mockHttp.get.mockResolvedValue({ data: { status: 'NOT_ENGLAND_OR_WALES' } });
      await getPropertyEligibility('token', 'LU1 1AB', 'Scotland');
      expect(mockHttp.get.mock.calls[0][1].params).toEqual({ postcode: 'LU1 1AB', legislativeCountry: 'Scotland' });
    });

    test('throws on an eligible property without a country it knows', async () => {
      mockHttp.get.mockResolvedValue({ data: { status: 'ELIGIBLE', legislativeCountry: 'Scotland' } });
      await expect(getPropertyEligibility('token', 'LU1 1AB')).rejects.toThrow(
        'Unexpected response from property-eligibility endpoint'
      );
    });

    test('throws on a status it does not know', async () => {
      mockHttp.get.mockResolvedValue({ data: { status: 'MAYBE' } });
      await expect(getPropertyEligibility('token', 'LU1 1AB')).rejects.toThrow(
        'Unexpected response from property-eligibility endpoint'
      );
    });
  });

  describe('getClaimIssueFee', () => {
    test('reads the fee from pcs-api with no user token', async () => {
      mockHttp.get.mockResolvedValue({ data: { amount: '404.00', code: 'FEE0412', version: 4 } });

      await expect(getClaimIssueFee()).resolves.toEqual({ amount: '404.00', code: 'FEE0412', version: 4 });
      expect(mockHttp.get).toHaveBeenCalledWith(`${testApiBase}/fees/claim-issue`);
    });

    test.each([[{}], [{ amount: 404, code: 'FEE0412', version: 4 }], [{ amount: 'free', code: 'FEE0412' }]])(
      'refuses the response %o',
      async data => {
        mockHttp.get.mockResolvedValue({ data });
        await expect(getClaimIssueFee()).rejects.toThrow('Unexpected response from claim-issue fee endpoint');
      }
    );

    test('lets a failed request through', async () => {
      mockHttp.get.mockRejectedValue(new Error('Network error'));
      await expect(getClaimIssueFee()).rejects.toThrow('Network error');
    });
  });
});
