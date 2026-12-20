import test from 'node:test';
import assert from 'node:assert/strict';
import { mirrorIncomeExclusionSql } from './ledger.js';

test('mirror income exclusion is skipped when asset_yields does not exist', () => {
  assert.equal(mirrorIncomeExclusionSql(false), '');
  assert.match(mirrorIncomeExclusionSql(true), /NOT IN \(SELECT transaction_id FROM asset_yields/);
});

test('mirror income exclusion is on while the legacy table exists', () => {
  assert.match(mirrorIncomeExclusionSql(), /asset_yields/);
});
