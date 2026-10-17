import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { db, isTestRuntime } from '../db.js';

test('Security invariant: active database in tests is never data/finanzas.db', () => {
  assert.equal(isTestRuntime(), true, 'isTestRuntime should be true during test execution');

  // Verify currently connected DB file is NOT data/finanzas.db
  const activePath = path.resolve(process.env.FINANZAS_DB_PATH || '');
  const prodPath = path.resolve('data/finanzas.db');
  assert.notEqual(activePath, prodPath, 'Active DB in tests must not point to data/finanzas.db');
  assert.equal(activePath.includes('finanzas.db') && !activePath.includes('test'), false);
});

test('Security invariant: running node --test directly without FINANZAS_DB_PATH uses a disposable tmp DB', () => {
  // Spawn a child process running a small test without FINANZAS_DB_PATH
  const code = `
    import assert from 'node:assert/strict';
    import path from 'node:path';
    import { db, isTestRuntime } from './server/db.js';

    assert.equal(isTestRuntime(), true);
    const usedPath = path.resolve(process.env.FINANZAS_DB_PATH || '');
    const prodPath = path.resolve('data/finanzas.db');
    assert.notEqual(usedPath, prodPath, 'Must not use data/finanzas.db');
    assert.match(usedPath, /finanzas\\.test-.*\\.db/);
    console.log('SAFETY_CHECK_PASSED');
  `;

  // Explicitly remove FINANZAS_DB_PATH from child env
  const childEnv = { ...process.env };
  delete childEnv.FINANZAS_DB_PATH;
  delete childEnv.NODE_ENV;

  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    env: childEnv,
    encoding: 'utf8'
  });

  assert.equal(result.status, 0, `Child process failed: ${result.stderr || result.stdout}`);
  assert.match(result.stdout, /SAFETY_CHECK_PASSED/);
});

test('Security invariant: attempting to force FINANZAS_DB_PATH to prod DB in test mode throws', () => {
  const code = `
    process.env.NODE_ENV = 'test';
    process.env.FINANZAS_DB_PATH = 'data/finanzas.db';
    import('./server/db.js')
      .then(() => { process.exit(1); })
      .catch((err) => {
        if (err.message.includes('[SECURITY]')) {
          console.log('SECURITY_EXCEPTION_CAUGHT');
          process.exit(0);
        }
        process.exit(2);
      });
  `;

  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    encoding: 'utf8'
  });

  assert.equal(result.status, 0, `Child did not catch security violation: ${result.stderr}`);
  assert.match(result.stdout, /SECURITY_EXCEPTION_CAUGHT/);
});
