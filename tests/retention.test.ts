import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDaysKey, applyRetentionResult, dueRetentionChecks, newRetentionCheck, RETENTION_INTERVALS } from '../src/lib/retention';

const gate = { id: 'g1', title: 'First Aid Essentials', rank: 'D' as const, topics: ['Day 1: Bleeding', 'Day 2: CPR', ''] };

test('dates roll over months and years', () => {
  assert.equal(addDaysKey('2026-12-30', 3), '2027-01-02');
  assert.equal(addDaysKey('2026-02-27', 2), '2026-03-01');
});

test('the first check is 3 days after the clear, with the empty topics dropped', () => {
  const c = newRetentionCheck(gate, '2026-11-29', 'skill-1');
  assert.equal(c.dueDate, '2026-12-02');
  assert.equal(c.step, 0);
  assert.deepEqual(c.topics, ['Day 1: Bleeding', 'Day 2: CPR']);
  assert.equal(c.skillId, 'skill-1');
});

test('passing walks the 3 / 7 / 21 day schedule, then the knowledge counts as retained', () => {
  assert.deepEqual(RETENTION_INTERVALS, [3, 7, 21]);
  let c = newRetentionCheck(gate, '2026-11-29');
  c = applyRetentionResult(c, 75, '2026-12-02');
  assert.equal(c.dueDate, '2026-12-09');
  c = applyRetentionResult(c, 100, '2026-12-09');
  assert.equal(c.dueDate, '2026-12-30');
  c = applyRetentionResult(c, 60, '2026-12-30');
  assert.equal(c.done, true);
  assert.equal(c.results.length, 3);
});

test('failing retries in 2 days at the same step', () => {
  const c = applyRetentionResult(newRetentionCheck(gate, '2026-11-29'), 50, '2026-12-02');
  assert.equal(c.step, 0);
  assert.equal(c.dueDate, '2026-12-04');
  assert.equal(c.results[0].passed, false);
});

test('only open checks due today or earlier are listed, oldest first', () => {
  const a = { ...newRetentionCheck(gate, '2026-11-20'), id: 'a' }; // due 11-23
  const b = { ...newRetentionCheck(gate, '2026-11-25'), id: 'b' }; // due 11-28
  const c = { ...newRetentionCheck(gate, '2026-11-29'), id: 'c' }; // due 12-02
  const d = { ...a, id: 'd', done: true };
  assert.deepEqual(dueRetentionChecks([c, b, d, a], '2026-11-29').map((x) => x.id), ['a', 'b']);
});
