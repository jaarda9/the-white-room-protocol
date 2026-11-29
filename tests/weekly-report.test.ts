import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWeeklyReport, describeWeeklyReport, weekOf, type WeekInputs } from '../src/lib/weekly-report';

const base = (over: Partial<WeekInputs> = {}): WeekInputs => ({
  monday: '2026-11-23',
  sunday: '2026-11-29',
  daysElapsed: 7,
  outcomes: [],
  checkIns: [],
  briefs: [],
  trainingDates: [],
  benchmarks: [],
  gates: [],
  drills: [],
  retention: [],
  ...over,
});

test('weekOf finds Monday-Sunday and the days elapsed', () => {
  assert.deepEqual(weekOf(new Date(2026, 10, 29)), { monday: '2026-11-23', sunday: '2026-11-29', daysElapsed: 7 });
  assert.deepEqual(weekOf(new Date(2026, 11, 2)), { monday: '2026-11-30', sunday: '2026-12-06', daysElapsed: 3 });
  // Last week, seen from this week: complete.
  assert.equal(weekOf(new Date(2026, 10, 25), new Date(2026, 11, 2)).daysElapsed, 7);
});

test('only this week counts', () => {
  const r = buildWeeklyReport(
    base({
      outcomes: [
        { date: '2026-11-22', outcome: 'missed' },
        { date: '2026-11-23', outcome: 'cleared' },
        { date: '2026-11-24', outcome: 'missed' },
        { date: '2026-11-25', outcome: 'excused' },
      ],
      trainingDates: ['2026-11-20', '2026-11-24', '2026-11-24', '2026-11-26'],
    })
  );
  assert.deepEqual(r.days, { cleared: 1, missed: 1, excused: 1 });
  assert.equal(r.training.sessions, 2);
});

test('short sleep, missed days and a Gate behind are named in IMPROVE', () => {
  const r = buildWeeklyReport(
    base({
      outcomes: [
        { date: '2026-11-23', outcome: 'missed' },
        { date: '2026-11-24', outcome: 'missed' },
      ],
      checkIns: ['2026-11-23', '2026-11-24', '2026-11-25'].map((date) => ({ date, sleepHours: 6, level: 'amber' as const })),
      gates: [{ title: 'Enlist', state: 'behind', delta: -2 }],
    })
  );
  assert.equal(r.sleep.avg, 6);
  assert.ok(r.improve.some((l) => l.startsWith('2 days missed')));
  assert.ok(r.improve.some((l) => /Sleep averaged 6 h/.test(l)));
  assert.ok(r.improve.some((l) => /"Enlist" is behind by 2 Waves/.test(l)));
  assert.ok(r.improve.length <= 3);
});

test('a strong week lands in SUSTAIN', () => {
  const r = buildWeeklyReport(
    base({
      outcomes: ['23', '24', '25', '26', '27'].map((d) => ({ date: `2026-11-${d}`, outcome: 'cleared' as const })),
      checkIns: ['23', '24', '25'].map((d) => ({ date: `2026-11-${d}`, sleepHours: 7.5, level: 'green' as const })),
      briefs: [{ date: '2026-11-23', priorities: [{ done: true }, { done: true }, { done: true }] }],
      trainingDates: ['2026-11-23', '2026-11-25', '2026-11-27'],
    })
  );
  assert.ok(r.sustain.some((l) => l.startsWith('5 days cleared')));
  assert.ok(r.sustain.some((l) => /7.5 h/.test(l)));
  assert.ok(r.sustain.length <= 3);
});

test('benchmarks show met targets and the biggest gap', () => {
  const r = buildWeeklyReport(
    base({
      benchmarks: [
        { name: '2.4 km run', unit: 'min', better: 'lower', latest: 12.5, target: 11 },
        { name: 'Push-ups', unit: 'reps', better: 'higher', latest: 42, target: 40 },
        { name: 'Pull-ups', unit: 'reps', better: 'higher' },
      ],
    })
  );
  assert.equal(r.benchmarks[0].gap, 1.5);
  assert.equal(r.benchmarks[1].met, true);
  assert.equal(r.benchmarks[2].met, undefined);
  assert.ok(r.improve.some((l) => /2.4 km run \(1.5 min to go\)/.test(l)));
  assert.ok(r.sustain.some((l) => /Target met: Push-ups/.test(l)));
});

test('a Hunter who joined on Sunday is not nagged about the rest of the week', () => {
  assert.deepEqual(buildWeeklyReport(base({ daysElapsed: 7, activeDays: 1 })).improve, []);
  assert.ok(buildWeeklyReport(base({ daysElapsed: 7, activeDays: 4 })).improve.length > 0);
});

test('nothing logged early in the week does not nag', () => {
  const r = buildWeeklyReport(base({ daysElapsed: 1 }));
  assert.deepEqual(r.improve, []);
  assert.match(describeWeeklyReport(r), /Sleep: not logged/);
});
