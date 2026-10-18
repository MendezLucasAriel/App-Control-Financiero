import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateInstallmentStartMonth } from '../../client/src/utils/format.js';

test('Installments autofill: standard Argentine cycle (due_day < closing_day)', () => {
  const card = { closing_day: 24, due_day: 5 };

  // Purchase well before closing -> bill in next month (M+1)
  assert.equal(
    calculateInstallmentStartMonth(card, '2026-10-10'),
    '2026-11',
    'Purchase before closing day should bill next month'
  );

  // Purchase on closing day -> included in current month's closing -> bill in next month (M+1)
  assert.equal(
    calculateInstallmentStartMonth(card, '2026-10-24'),
    '2026-11',
    'Purchase on closing day should bill next month'
  );

  // Purchase after closing day -> included in next month's closing -> bill in two months (M+2)
  assert.equal(
    calculateInstallmentStartMonth(card, '2026-10-25'),
    '2026-12',
    'Purchase after closing day should bill in two months'
  );

  // Year turnover across December
  assert.equal(
    calculateInstallmentStartMonth(card, '2026-12-28'),
    '2027-02',
    'Purchase after December closing should bill in February of next year'
  );
});

test('Installments autofill: same-month billing cycle (due_day >= closing_day)', () => {
  const card = { closing_day: 10, due_day: 20 };

  // Purchase before or on closing day -> due in current month (M)
  assert.equal(
    calculateInstallmentStartMonth(card, '2026-10-05'),
    '2026-10',
    'Purchase before closing day should bill in current month'
  );
  assert.equal(
    calculateInstallmentStartMonth(card, '2026-10-10'),
    '2026-10',
    'Purchase on closing day should bill in current month'
  );

  // Purchase after closing day -> due in next month (M+1)
  assert.equal(
    calculateInstallmentStartMonth(card, '2026-10-12'),
    '2026-11',
    'Purchase after closing day should bill in next month'
  );
});

test('Installments autofill: fallback when closing_day is not specified or card is null', () => {
  // Card without closing_day
  assert.equal(
    calculateInstallmentStartMonth({ due_day: 10 }, '2026-10-18'),
    '2026-11',
    'Card without closing_day should default to next month M+1'
  );

  // null card (e.g. "__other__" entity)
  assert.equal(
    calculateInstallmentStartMonth(null, '2026-10-18'),
    '2026-11',
    'Null card should default to next month M+1'
  );

  // Year turnover with null card
  assert.equal(
    calculateInstallmentStartMonth(null, '2026-12-15'),
    '2027-01',
    'Null card in December should rollover to January next year'
  );
});

test('Installments autofill: supports Date instances and defaults to valid YYYY-MM', () => {
  const card = { closing_day: 24, due_day: 5 };

  // Date instance
  const dateBeforeClosing = new Date(2026, 9, 18); // Oct 18, 2026
  assert.equal(calculateInstallmentStartMonth(card, dateBeforeClosing), '2026-11');

  const dateAfterClosing = new Date(2026, 9, 26); // Oct 26, 2026
  assert.equal(calculateInstallmentStartMonth(card, dateAfterClosing), '2026-12');

  // Default referenceDate
  const currentCalc = calculateInstallmentStartMonth(card);
  assert.match(currentCalc, /^\d{4}-\d{2}$/);
});
