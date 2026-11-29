import { test } from 'node:test';
import assert from 'node:assert/strict';
import { averageSleep, buildCheckIn, readinessLevel, sleepHours, trainingAdjustment, trimExercises, type ReadinessCheckIn } from '../src/lib/readiness';

test('sleep hours cross midnight', () => {
  assert.equal(sleepHours('23:30', '07:00'), 7.5);
  assert.equal(sleepHours('01:00', '06:00'), 5);
  assert.equal(sleepHours('22:00', '22:00'), 0);
  assert.equal(sleepHours('25:00', '07:00'), null);
});

test('readiness levels', () => {
  assert.equal(readinessLevel(8, 4, 2), 'green');
  assert.equal(readinessLevel(6, 4, 2), 'amber'); // short night
  assert.equal(readinessLevel(8, 4, 4), 'amber'); // sore
  assert.equal(readinessLevel(8, 2, 1), 'amber'); // poor quality
  assert.equal(readinessLevel(7, 4, 1, [6, 6]), 'amber'); // three-night debt
  assert.equal(readinessLevel(4.5, 4, 1), 'red');
  assert.equal(readinessLevel(8, 4, 5), 'red');
  assert.equal(readinessLevel(5.5, 1, 1), 'red');
});

const red = (date: string, recoveryDay: boolean): ReadinessCheckIn => ({
  date,
  bedtime: '03:00',
  wake: '07:00',
  quality: 2,
  soreness: 2,
  sleepHours: 4,
  level: 'red',
  recoveryDay,
  createdAt: '',
});

test('a RED day is a recovery day at most twice in 7 days, then it trains trimmed', () => {
  const input = { bedtime: '03:00', wake: '07:00', quality: 2, soreness: 2 };
  const first = buildCheckIn('2026-11-29', input, []);
  assert.ok('checkIn' in first && first.checkIn.recoveryDay);
  const history = [red('2026-11-25', true), red('2026-11-27', true)];
  const third = buildCheckIn('2026-11-29', input, history);
  assert.ok('checkIn' in third);
  if (!('checkIn' in third)) return;
  assert.equal(third.checkIn.level, 'red');
  assert.equal(third.checkIn.recoveryDay, false);
  assert.equal(trainingAdjustment(third.checkIn), 'trim');
  // A recovery day 7+ days ago no longer counts.
  const later = buildCheckIn('2026-12-04', input, history);
  assert.ok('checkIn' in later && later.checkIn.recoveryDay);
});

test('invalid check-ins are rejected', () => {
  assert.ok('error' in buildCheckIn('2026-11-29', { bedtime: '', wake: '07:00', quality: 3, soreness: 2 }, []));
  assert.ok('error' in buildCheckIn('2026-11-29', { bedtime: '07:00', wake: '07:30', quality: 3, soreness: 2 }, []));
  assert.ok('error' in buildCheckIn('2026-11-29', { bedtime: '23:00', wake: '07:00', quality: 0, soreness: 2 }, []));
});

test('trim keeps every exercise with ~30% less volume, never zero', () => {
  const out = trimExercises([
    { targetSets: 4, kind: 'strength' },
    { targetSets: 1, kind: 'strength' },
    { targetSets: 1, targetMinutes: 30, kind: 'cardio' },
  ]);
  assert.deepEqual(out.map((e) => e.targetSets), [3, 1, 1]);
  assert.equal(out[2].targetMinutes, 21);
});

test('average sleep uses the latest nights', () => {
  const c = (date: string, h: number) => ({ ...red(date, false), sleepHours: h });
  assert.equal(averageSleep([c('2026-11-20', 4), c('2026-11-28', 8), c('2026-11-29', 7)], 2), 7.5);
  assert.equal(averageSleep([]), null);
});
