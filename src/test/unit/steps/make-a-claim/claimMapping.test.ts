import type { Request } from 'express';

import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
import { claimMappings, propertyAddressOf } from '../../../../main/steps/make-a-claim/claimMapping';

const CASE = '1777027600017761';
const PROPERTY = { AddressLine1: '15 Garden Drive', PostTown: 'Luton', PostCode: 'LU1 1AB' };

function request(citizenPossessionClaim: CitizenPossessionClaim = {}): Request {
  return {
    res: { locals: { validatedCase: { id: CASE, data: { propertyAddress: PROPERTY, citizenPossessionClaim } } } },
  } as unknown as Request;
}

function roundTrip(step: string, body: Record<string, unknown>, claim: CitizenPossessionClaim = {}, req = request()) {
  const mapping = claimMappings[step];
  const saved = structuredClone(claim);
  mapping.fromForm!(saved, body, req);
  return {
    saved,
    form: mapping.toForm ? mapping.toForm(saved, req) : undefined,
    answered: mapping.isAnswered?.(saved, req),
  };
}

describe('claim mappings', () => {
  it('saves the claimant type and reads it back', () => {
    const { saved, form, answered } = roundTrip('individual-or-organisation', {
      individualOrOrganisation: 'INDIVIDUAL',
    });
    expect(saved).toEqual({ claimant: { individualOrOrganisation: 'INDIVIDUAL' } });
    expect(form).toEqual({ individualOrOrganisation: 'INDIVIDUAL' });
    expect(answered).toBe(true);
  });

  it('ignores a claimant type it does not know', () => {
    const { saved, answered } = roundTrip('individual-or-organisation', { individualOrOrganisation: 'TRUST' });
    expect(saved).toEqual({ claimant: { individualOrOrganisation: undefined } });
    expect(answered).toBe(false);
  });

  it('keeps the other claimant answers when one page changes', () => {
    const { saved, form, answered } = roundTrip(
      'claimant-name',
      { firstName: ' Billy ', lastName: 'Wright' },
      { claimant: { individualOrOrganisation: 'INDIVIDUAL' } }
    );
    expect(saved.claimant).toEqual({ individualOrOrganisation: 'INDIVIDUAL', firstName: 'Billy', lastName: 'Wright' });
    expect(form).toEqual({ firstName: 'Billy', lastName: 'Wright' });
    expect(answered).toBe(true);
  });

  it('clears a name left empty, and counts the name as answered only with both parts', () => {
    const { saved, answered } = roundTrip(
      'claimant-name',
      { firstName: '  ', lastName: 'Wright' },
      { claimant: { firstName: 'Billy', lastName: 'Wright' } }
    );
    expect(saved.claimant).toEqual({ firstName: undefined, lastName: 'Wright' });
    expect(answered).toBe(false);
  });

  it('saves a registered company’s name and reads it back', () => {
    const { saved, form, answered } = roundTrip(
      'organisation-name',
      { organisationName: ' Acme Lettings Ltd ' },
      { claimant: { individualOrOrganisation: 'ORGANISATION' } }
    );
    expect(saved.claimant).toEqual({ individualOrOrganisation: 'ORGANISATION', organisationName: 'Acme Lettings Ltd' });
    expect(form).toEqual({ organisationName: 'Acme Lettings Ltd' });
    expect(answered).toBe(true);
  });

  it('clears a company name left empty, and does not count it as answered', () => {
    const { saved, answered } = roundTrip(
      'organisation-name',
      { organisationName: '  ' },
      { claimant: { individualOrOrganisation: 'ORGANISATION', organisationName: 'Acme Lettings Ltd' } }
    );
    expect(saved.claimant).toEqual({ individualOrOrganisation: 'ORGANISATION', organisationName: undefined });
    expect(answered).toBe(false);
  });
});

describe('propertyAddressOf', () => {
  it('reads the claim’s property address, or else the case’s', () => {
    expect(propertyAddressOf(request({ propertyAddress: { AddressLine1: '1 Claim Street' } }))).toEqual({
      AddressLine1: '1 Claim Street',
    });
    expect(propertyAddressOf(request())).toEqual(PROPERTY);
  });
});
