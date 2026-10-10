import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonths,
  getMonthDifference,
  getPreviousMonth,
  getLocalDate,
  getLocalTime
} from './dates.js';

test('Dates utils: addMonths correctly handles month arithmetic across years', () => {
  assert.equal(addMonths('2026-01', 1), '2026-02');
  assert.equal(addMonths('2026-11', 2), '2027-01');
  assert.equal(addMonths('2026-03', -1), '2026-02');
  assert.equal(addMonths('2026-01', -1), '2025-12');
});

test('Dates utils: getMonthDifference computes delta correctly', () => {
  assert.equal(getMonthDifference('2026-01', '2026-05'), 4);
  assert.equal(getMonthDifference('2025-12', '2026-02'), 2);
  assert.equal(getMonthDifference('2026-05', '2026-01'), -4);
  assert.equal(getMonthDifference('2026-05', '2026-05'), 0);
});

test('Dates utils: getPreviousMonth returns previous YYYY-MM string', () => {
  assert.equal(getPreviousMonth('2026-10'), '2026-09');
  assert.equal(getPreviousMonth('2026-01'), '2025-12');
});

test('Dates utils: getLocalDate and getLocalTime format in America/Argentina/Buenos_Aires', () => {
  // 12:13:38 UTC is 09:13:38 ART (UTC-3)
  const d1 = new Date('2026-10-10T12:13:38Z');
  assert.equal(getLocalDate(d1), '2026-10-10');
  assert.equal(getLocalTime(d1), '09:13');

  // 01:30:00 UTC on 2026-10-11 is 22:30:00 ART on 2026-10-10 (prevents next-day date jump)
  const d2 = new Date('2026-10-11T01:30:00Z');
  assert.equal(getLocalDate(d2), '2026-10-10');
  assert.equal(getLocalTime(d2), '22:30');

  // Default calls should return valid YYYY-MM-DD and HH:MM
  const nowLocalDate = getLocalDate();
  const nowLocalTime = getLocalTime();
  assert.match(nowLocalDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(nowLocalTime, /^\d{2}:\d{2}$/);
});
