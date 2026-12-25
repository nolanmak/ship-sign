import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewPlan } from '../scripts/review-plan.mjs';

const plan = (...changes) => ({ resource_changes: changes.map(([address, ...actions]) => ({ address, mode: 'managed', change: { actions } })) });

test('a deploy that only adds or updates is allowed, and says what changes', () => {
  assert.deepEqual(reviewPlan(plan(['a', 'no-op'], ['fn', 'update'], ['new', 'create'], ['d', 'read'])), { changes: ['update fn', 'create new'], removed: [] });
});

test('deleting or replacing anything is flagged', () => {
  assert.deepEqual(reviewPlan(plan(['bucket', 'delete'], ['domain', 'delete', 'create'], ['cert', 'create', 'delete'], ['x', 'forget'])).removed, ['bucket', 'domain', 'cert', 'x']);
});

test('an empty plan is fine', () => assert.deepEqual(reviewPlan({}), { changes: [], removed: [] }));
