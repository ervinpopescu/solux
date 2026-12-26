import { describe, expect, it } from 'vitest';
import { minutesToText, parseTimeText } from './timeText';

describe('parseTimeText', () => {
  it.each([
    ['7:05', 425],
    ['07:05', 425],
    ['0705', 425],
    ['705', 425],
    [' 18:30 ', 1110],
    ['00:00', 0],
    ['23:59', 1439],
  ])('%s -> %i', (text, minutes) => expect(parseTimeText(text)).toBe(minutes));

  it.each(['24:00', '12:60', '', 'abc', '12', '12:5', '-1:00'])('rejects "%s"', (text) =>
    expect(parseTimeText(text)).toBeNull(),
  );
});

it('minutesToText pads both parts', () => {
  expect(minutesToText(425)).toBe('07:05');
  expect(minutesToText(1439)).toBe('23:59');
});
