import test from 'node:test';
import assert from 'node:assert/strict';
import { impact, cases, run } from '../frontend/src/lab/engine.ts';
test('database failures propagate to checkout, not inventory', () => {
  assert.deepEqual(impact('postgres').sort(), [
    'gateway',
    'orders',
    'payments',
    'postgres',
    'store',
  ]);
});
test('failed verification requires a new job', () => {
  assert.equal(run('running', true), 'failed');
  assert.equal(run('failed'), 'running');
  assert.equal(run('running'), 'healthy');
});
test('all incidents include a fault and rollback reaching the storefront', () => {
  for (const [id, , , , , before, after] of cases) {
    assert.notEqual(before, after);
    assert.ok(impact(id).includes('store'));
  }
});
