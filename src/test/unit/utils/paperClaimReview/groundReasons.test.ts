import {
  addedTo,
  groundNumber,
  groundsSharingANumber,
  keyReasons,
  reasonForNote,
  reasonState,
  withoutGroundPrefix,
} from '@utils/paperClaimReview/groundReasons';

const g8 = { value: 'GROUND_8', label: 'Serious rent arrears (ground 8)' };
const g10 = { value: 'GROUND_10', label: 'Some rent arrears (ground 10)' };
const g14 = { value: 'GROUND_14', label: 'Nuisance (ground 14)' };
const other = { value: 'OTHER', label: 'Other' };
const grounds = [g8, g10, g14, other];

describe('groundNumber', () => {
  it('reads the number from the label', () => {
    expect(groundNumber('Serious rent arrears (ground 8)')).toBe('8');
    expect(groundNumber('Antisocial behaviour (ground 14a)')).toBe('14A');
    expect(groundNumber('Breach (section 157)')).toBe('157');
    expect(groundNumber('Ground 1 - landlord wants to live there')).toBe('1');
    expect(groundNumber('Other')).toBeUndefined();
  });
});

describe('keyReasons', () => {
  it('keys the reasons written for a number to every chosen ground with that number', () => {
    const state = keyReasons(
      {
        groundReasons: [
          { ground: '8', reason: 'Owes rent.' },
          { ground: '14', reason: 'Noise.' },
          { reason: 'General.' },
        ],
      },
      [g8, g10],
      grounds
    );
    expect(state.byGround).toEqual({ GROUND_8: 'Owes rent.' });
    expect(state.leftover).toEqual(['Ground 14: Noise.', 'General.']);
  });

  it('gives each of two grounds that share a number the reason for it', () => {
    const one = { value: 'RENT', label: 'Rent arrears (ground 1)' };
    const two = { value: 'BREACH', label: 'Breach of the tenancy (ground 1)' };
    const state = keyReasons({ groundReasons: [{ ground: '1', reason: 'Both.' }] }, [one, two], [one, two]);
    expect(state.byGround).toEqual({ RENT: 'Both.', BREACH: 'Both.' });
  });

  it('gives all the reasons to the first chosen ground when none is for a chosen ground', () => {
    const state = keyReasons(
      { groundReasons: [{ reason: 'One.' }, { ground: '14', reason: 'Two.' }] },
      [other, g8],
      grounds
    );
    expect(state.byGround).toEqual({ OTHER: 'One.\n\nTwo.' });
    expect(state.leftover).toEqual([]);
  });

  it('leaves everything for the case note when no ground is chosen', () => {
    expect(keyReasons({ groundReasons: [{ reason: 'One.' }] }, [], grounds)).toEqual({
      byGround: {},
      leftover: ['One.'],
    });
  });

  it('keeps a reason keyed by the value of a ground, with those of grounds not chosen and the unassigned ones left over', () => {
    const state = keyReasons(
      {
        groundReasons: [
          { ground: 'GROUND_10', reason: 'Some arrears.' },
          { ground: 'GROUND_14', reason: 'Noise.' },
        ],
        unassignedReasons: ['The claimants rely on grounds 8 and 10.'],
      },
      [g10],
      grounds
    );
    expect(state.byGround).toEqual({ GROUND_10: 'Some arrears.' });
    expect(state.leftover).toEqual(['Ground 14: Noise.', 'The claimants rely on grounds 8 and 10.']);
  });
});

describe('reasonState', () => {
  const form = (change: object = {}) => ({ groundReasons: {}, reasonsKeyed: true, unassignedReasons: [], ...change });

  it('keys the reasons read from the scan until the page has done it', () => {
    const read = { groundReasons: [{ ground: '8', reason: 'Owes rent.' }] };
    expect(reasonState(form({ reasonsKeyed: false }), read, [g8], grounds).byGround).toEqual({
      GROUND_8: 'Owes rent.',
    });
  });

  it('takes the boxes as they are once keyed, and moves the reason of a ground no longer chosen to the leftovers', () => {
    const state = reasonState(form({ groundReasons: { GROUND_8: 'Mine.', GROUND_14: 'Noise.' } }), {}, [g8], grounds);
    expect(state.byGround).toEqual({ GROUND_8: 'Mine.' });
    expect(state.leftover).toEqual(['Ground 14: Noise.']);
  });

  it('adds a leftover to the ground chosen for it and keeps the others', () => {
    const state = reasonState(
      form({
        groundReasons: { GROUND_8: 'Mine.' },
        unassignedReasons: [
          { text: 'Ground 14: Noise.', for: 'GROUND_8' },
          { text: 'Keep me.', for: '' },
        ],
      }),
      {},
      [g8],
      grounds
    );
    expect(state.byGround).toEqual({ GROUND_8: 'Mine.\n\nNoise.' });
    expect(state.leftover).toEqual(['Keep me.']);
  });
});

describe('helpers', () => {
  it('writes a reason for the case note by its number or label', () => {
    expect(reasonForNote(g14.label, 'Noise.')).toBe('Ground 14: Noise.');
    expect(reasonForNote('Other', 'Text.')).toBe('Other: Text.');
    expect(withoutGroundPrefix('Ground 14A: Noise.')).toBe('Noise.');
    expect(addedTo(' ', 'A')).toBe('A');
    expect(addedTo('A', 'B')).toBe('A\n\nB');
  });

  it('finds the chosen grounds that share a number', () => {
    const two = { value: 'B', label: 'Breach (ground 8)' };
    expect(groundsSharingANumber([g8, g10, two])).toEqual([[g8, two]]);
  });
});
