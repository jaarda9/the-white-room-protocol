import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDrill, DECISION_SCENARIOS, DECISION_SECONDS, scoreDrill } from '../src/lib/decision-drills';

test('every scenario has a unique id, four distinct options and a principle', () => {
  const ids = DECISION_SCENARIOS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const s of DECISION_SCENARIOS) {
    assert.equal(new Set(s.options).size, 4, s.id);
    assert.ok(s.why.length > 20, s.id);
  }
});

test('a drill has different scenarios and the answer index points to the best option', () => {
  for (const seed of [1, 2, 42, 2026]) {
    const drill = buildDrill(seed);
    assert.equal(drill.length, 5);
    assert.equal(new Set(drill.map((q) => q.scenario.id)).size, 5);
    for (const q of drill) assert.equal(q.options[q.answer], q.scenario.options[0]);
  }
  // Same seed, same drill; the best answer is not always in the same slot.
  assert.deepEqual(buildDrill(7), buildDrill(7));
  const slots = new Set(Array.from({ length: 20 }, (_, s) => buildDrill(s).map((q) => q.answer)).flat());
  assert.ok(slots.size > 1);
});

test('scoring counts correct answers, and a timeout costs the full time', () => {
  const drill = buildDrill(3, 3);
  const r = scoreDrill(drill, [drill[0].answer, null, (drill[2].answer + 1) % 4], [4, 99, 6]);
  assert.equal(r.correct, 1);
  assert.equal(r.total, 3);
  assert.equal(r.avgSeconds, Math.round(((4 + DECISION_SECONDS + 6) / 3) * 10) / 10);
});
