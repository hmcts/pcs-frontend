import {
  UNREADABLE,
  checkedValues,
  dateFromBody,
  readDate,
  toDateParts,
} from '../../../../main/steps/make-a-claim/formValues';

describe('dates', () => {
  it('reads a date from the consolidated field or from its parts', () => {
    expect(dateFromBody({ start: { day: '27', month: '9', year: '2022' } }, 'start')).toBe('2022-09-27');
    expect(dateFromBody({ 'start-day': '27', 'start-month': '9', 'start-year': '2022' }, 'start')).toBe('2022-09-27');
    expect(dateFromBody({ start: { day: '32', month: '9', year: '2022' } }, 'start')).toBeUndefined();
  });

  it('reads no date as nothing and a date that cannot be read as unreadable', () => {
    expect(readDate({ start: { day: '', month: '', year: '' } }, 'start')).toBeUndefined();
    expect(readDate({}, 'start')).toBeUndefined();
    expect(readDate({ start: { day: '31', month: '2', year: '2022' } }, 'start')).toBe(UNREADABLE);
    expect(readDate({ 'start-day': '1', 'start-month': '2', 'start-year': '2022' }, 'start')).toBe('2022-02-01');
  });

  it('shows a saved date as day, month and year', () => {
    expect(toDateParts('2022-09-27')).toEqual({ day: '27', month: '9', year: '2022' });
    expect(toDateParts(undefined)).toBeUndefined();
  });
});

describe('checkedValues', () => {
  it('keeps the allowed values, whether one or several were ticked', () => {
    expect(checkedValues(['A', 'x', 'B'], ['A', 'B'] as const)).toEqual(['A', 'B']);
    expect(checkedValues('A', ['A', 'B'] as const)).toEqual(['A']);
    expect(checkedValues(undefined, ['A'] as const)).toEqual([]);
  });
});
