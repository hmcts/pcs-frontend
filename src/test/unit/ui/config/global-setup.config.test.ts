import { resolvePlaywrightS2sLeaseUrl } from '../../../ui/config/global-setup.config';

describe('resolvePlaywrightS2sLeaseUrl', () => {
  const originalLease = process.env.S2S_LEASE_URL;
  const originalS2s = process.env.S2S_URL;

  afterEach(() => {
    if (originalLease === undefined) {
      delete process.env.S2S_LEASE_URL;
    } else {
      process.env.S2S_LEASE_URL = originalLease;
    }
    if (originalS2s === undefined) {
      delete process.env.S2S_URL;
    } else {
      process.env.S2S_URL = originalS2s;
    }
  });

  it('prefers S2S_LEASE_URL over S2S_URL', () => {
    process.env.S2S_LEASE_URL = 'http://s2s.example/testing-support/lease';
    process.env.S2S_URL = 'http://localhost:8489';

    expect(resolvePlaywrightS2sLeaseUrl()).toBe('http://s2s.example/testing-support/lease');
  });

  it('falls back to S2S_URL when it is already a lease URL', () => {
    delete process.env.S2S_LEASE_URL;
    process.env.S2S_URL = 'http://s2s.example/testing-support/lease';

    expect(resolvePlaywrightS2sLeaseUrl()).toBe('http://s2s.example/testing-support/lease');
  });

  it('does not treat an app base S2S_URL as a lease URL', () => {
    delete process.env.S2S_LEASE_URL;
    process.env.S2S_URL = 'http://localhost:8489';

    expect(resolvePlaywrightS2sLeaseUrl()).toBeUndefined();
  });
});
