import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FITNESS_TESTS, gapToTarget, retestWeeks, ruckForWeek, runPaces, testPhases, weeksToTest } from '../src/lib/fitness-tests';
import { getExerciseById } from '../src/lib/exercise-library';

test('every key exercise of every test exists in the library', () => {
  for (const t of FITNESS_TESTS) for (const id of t.keyExercises) assert.ok(getExerciseById(id), `${t.id}: ${id}`);
});

test('every test names its run event and its events have unique ids', () => {
  for (const t of FITNESS_TESTS) {
    const ids = t.events.map((e) => e.id);
    assert.equal(new Set(ids).size, ids.length);
    if (t.runEventId) assert.ok(ids.includes(t.runEventId));
    if (t.ruckEventId) assert.ok(ids.includes(t.ruckEventId));
  }
});

test('weeks to the test are clamped to a 4-24 week preparation', () => {
  assert.equal(weeksToTest('2026-11-29', '2027-02-07'), 10);
  assert.equal(weeksToTest('2026-11-29', '2026-12-05'), 4);
  assert.equal(weeksToTest('2026-11-29', '2028-01-01'), 24);
});

test('phases fill the preparation exactly and end with one taper week', () => {
  for (const w of [4, 7, 10, 16, 24]) {
    const p = testPhases(w);
    assert.equal(p.reduce((s, x) => s + x.weeks, 0), w, `weeks ${w}`);
    assert.equal(p[p.length - 1].name, 'Taper');
    assert.equal(p[p.length - 1].weeks, 1);
    assert.ok(p.every((x) => x.weeks >= 1));
  }
  assert.equal(retestWeeks(6), 2);
  assert.equal(retestWeeks(12), 3);
});

test('run paces come from the timed run', () => {
  const p = runPaces(12, 2.4)!; // 5:00/km
  assert.equal(p.testPace, '5:00/km');
  assert.equal(p.easy, '6:15/km');
  assert.equal(p.tempo, '5:24/km');
  assert.equal(runPaces(12, 2.4, 10.8)!.interval, '4:30/km'); // goal 10:48
  assert.equal(runPaces(0, 2.4), null);
});

test('the ruck adds load or distance, never both, with caps and deloads', () => {
  const w = (n: number) => ruckForWeek(80, n);
  assert.deepEqual(w(1), { loadKg: 8, km: 3 });
  assert.deepEqual(w(2), { loadKg: 10, km: 3 });
  assert.deepEqual(w(3), { loadKg: 10, km: 3.5 });
  assert.deepEqual(w(4), w(3)); // deload week holds
  for (let i = 1; i < 40; i++) {
    const a = w(i);
    const b = w(i + 1);
    assert.ok(!(b.loadKg > a.loadKg && b.km > a.km), `week ${i + 1} raised both`);
    assert.ok(b.loadKg <= 24 && b.km <= 12);
  }
});

test('gap to target follows the event direction', () => {
  assert.deepEqual(gapToTarget(40, 50, 'higher'), { met: false, gap: 10 });
  assert.deepEqual(gapToTarget(11.5, 11, 'lower'), { met: false, gap: 0.5 });
  assert.deepEqual(gapToTarget(10.5, 11, 'lower'), { met: true, gap: 0 });
  assert.equal(gapToTarget(undefined, 11, 'lower'), null);
});
