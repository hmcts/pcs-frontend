import type { Request } from 'express';

jest.mock('@utils/getLaunchDarklyFlag', () => ({
  getLaunchDarklyFlag: jest.fn(),
}));

import { ENABLE_UNCATEGORISED_DOCUMENTS } from '@utils/featureFlags';
import { getLaunchDarklyFlag } from '@utils/getLaunchDarklyFlag';
import { isUncategorisedDocumentsEnabled } from '@utils/isUncategorisedDocumentsEnabled';

const mockGetLaunchDarklyFlag = getLaunchDarklyFlag as jest.MockedFunction<typeof getLaunchDarklyFlag>;

const makeReq = (): Request => ({ session: { user: { uid: 'user-1' } } }) as unknown as Request;

describe('isUncategorisedDocumentsEnabled', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('is enabled when the journey flag is on', async () => {
    mockGetLaunchDarklyFlag.mockResolvedValue(true);

    const req = makeReq();
    const result = await isUncategorisedDocumentsEnabled(req);

    expect(result).toBe(true);
    expect(mockGetLaunchDarklyFlag).toHaveBeenCalledWith(req, ENABLE_UNCATEGORISED_DOCUMENTS, false);
  });

  it('is disabled when the journey flag is off', async () => {
    mockGetLaunchDarklyFlag.mockResolvedValue(false);

    const result = await isUncategorisedDocumentsEnabled(makeReq());

    expect(result).toBe(false);
  });
});
