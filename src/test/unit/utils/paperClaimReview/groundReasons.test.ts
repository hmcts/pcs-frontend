import { assignReasons, groundNumber, reasonsToSend } from '@utils/paperClaimReview/groundReasons';

const g8 = { value: 'ASSURED_GROUND_8', label: 'Serious rent arrears (ground 8)' };
const g10 = { value: 'ASSURED_GROUND_10', label: 'Some rent arrears (ground 10)' };
const other = { value: 'OTHER', label: 'Other' };

describe('groundNumber', () => {
  it('reads the number from the label', () => {
    expect(groundNumber('Serious rent arrears (ground 8)')).toBe('8');
    expect(groundNumber('Antisocial behaviour (ground 14a)')).toBe('14A');
    expect(groundNumber('Breach (section 157)')).toBe('157');
    expect(groundNumber('Ground 1 - landlord wants to live there')).toBe('1');
    expect(groundNumber('Other')).toBeUndefined();
  });
});

describe('assignReasons', () => {
  it('gives each chosen ground the reasons with its number and leaves the rest for the case note', () => {
    const result = assignReasons(
      [{ ground: '8', reason: 'Owes rent.' }, { ground: '14', reason: 'Noise.' }, { reason: 'General.' }],
      [g8, g10]
    );
    expect(result.byGround).toEqual({ ASSURED_GROUND_8: 'Owes rent.' });
    expect(result.leftover).toEqual([{ ground: '14', reason: 'Noise.' }, { reason: 'General.' }]);
  });

  it('joins the reasons for a ground with a blank line', () => {
    const result = assignReasons(
      [
        { ground: '8', reason: 'One.' },
        { ground: '8', reason: 'Two.' },
      ],
      [g8]
    );
    expect(result.byGround.ASSURED_GROUND_8).toBe('One.\n\nTwo.');
  });

  it('gives all the reasons to the first chosen ground when none is for a chosen ground', () => {
    const result = assignReasons([{ reason: 'One.' }, { ground: '14', reason: 'Two.' }], [other, g8]);
    expect(result.byGround).toEqual({ OTHER: 'One.\n\nTwo.' });
    expect(result.leftover).toEqual([]);
  });

  it('leaves everything for the case note when no ground is chosen', () => {
    const result = assignReasons([{ reason: 'One.' }], []);
    expect(result.byGround).toEqual({});
    expect(result.leftover).toEqual([{ reason: 'One.' }]);
  });
});

describe('reasonsToSend', () => {
  it('sends a reason for each ground with text, by number where it has one, once, with the leftover', () => {
    expect(
      reasonsToSend(
        [
          { ...g8, text: ' Owes rent. ' },
          { ...g10, text: '' },
          { ...other, text: 'Other reason' },
          { ...other, value: 'OTHER_2', text: 'Other reason' },
        ],
        [{ reason: 'Left over.' }]
      )
    ).toEqual([{ ground: '8', reason: 'Owes rent.' }, { reason: 'Other reason' }, { reason: 'Left over.' }]);
  });
});
