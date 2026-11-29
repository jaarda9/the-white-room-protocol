import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  capSessionVolume,
  capWeeklyIncrease,
  conflictsWithLimits,
  deloadExercises,
  enforceTrainingSafety,
  injuredAreas,
  isDeloadWeek,
  MAX_SETS_PER_SESSION,
  spreadPatterns,
  weeklyLoad,
} from '../src/lib/training-safety';
import type { CustomDayExercise, CustomDayPlan } from '../src/lib/storage';

const ex = (name: string, category: string, sets: number, kind: 'strength' | 'cardio' = 'strength', minutes?: number): CustomDayExercise => ({
  name,
  category,
  kind,
  targetSets: sets,
  targetMinutes: minutes,
});
const day = (dayIndex: number, exercises: CustomDayExercise[]): CustomDayPlan => ({ dayIndex, dayName: `D${dayIndex}`, focus: 'x', isRestDay: exercises.length === 0, exercises });
const week = (days: Record<number, CustomDayExercise[]>): Record<number, CustomDayPlan> => {
  const out: Record<number, CustomDayPlan> = {};
  for (let d = 0; d < 7; d++) out[d] = day(d, days[d] || []);
  return out;
};

test('injury words map to areas, and "none" maps to nothing', () => {
  assert.deepEqual(injuredAreas('bad left knee and lower back pain'), ['knee', 'lower back']);
  assert.deepEqual(injuredAreas('none'), []);
  assert.deepEqual(injuredAreas(''), []);
});

test('an injured area removes the exercises that load it, and only those', () => {
  assert.ok(conflictsWithLimits('Box Jumps', 'knee surgery last year'));
  assert.ok(conflictsWithLimits('Conventional Deadlift', 'herniated disc'));
  assert.ok(conflictsWithLimits('Overhead Press', 'rotator cuff'));
  assert.ok(!conflictsWithLimits('Seated Cable Row', 'knee surgery last year'));
  assert.ok(!conflictsWithLimits('Box Jumps', 'none'));
});

test('a session never exceeds the level cap', () => {
  const split = week({ 1: [ex('a', 'Chest', 6), ex('b', 'Back', 6), ex('c', 'Quads', 6), ex('d', 'Core', 6)] });
  const capped = capSessionVolume(split, 'beginner');
  assert.equal(weeklyLoad(capped).sets, MAX_SETS_PER_SESSION.beginner);
  assert.ok(capped[1].exercises.every((e) => (e.targetSets || 0) >= 1));
});

test('an adjusted plan grows by at most 10% (sets) and the cardio cap', () => {
  const previous = week({ 1: [ex('a', 'Chest', 10), ex('b', 'Back', 10)], 3: [ex('c', 'Quads', 10), ex('r', 'Cardio', 1, 'cardio', 40)] });
  const next = week({ 1: [ex('a', 'Chest', 15), ex('b', 'Back', 15)], 3: [ex('c', 'Quads', 15), ex('r', 'Cardio', 1, 'cardio', 80)] });
  const capped = capWeeklyIncrease(next, weeklyLoad(previous));
  const load = weeklyLoad(capped);
  assert.ok(load.sets <= 33, `sets ${load.sets}`); // 30 * 1.1
  assert.ok(load.cardioMinutes <= 45, `cardio ${load.cardioMinutes}`); // max(40 + 5, 44)
});

test('a small plan can still progress by 2 sets', () => {
  const previous = week({ 1: [ex('a', 'Chest', 3)] });
  const next = week({ 1: [ex('a', 'Chest', 5)] });
  assert.equal(weeklyLoad(capWeeklyIncrease(next, weeklyLoad(previous))).sets, 5);
});

test('the same pattern is never hard on two consecutive days', () => {
  const split = week({
    1: [ex('squat', 'Quads', 5), ex('rdl', 'Hamstrings', 4)],
    2: [ex('lunge', 'Quads', 4), ex('leg curl', 'Hamstrings', 4), ex('row', 'Back', 4)],
  });
  const spread = spreadPatterns(split);
  const lowerTuesday = spread[2].exercises.filter((e) => e.category !== 'Back').reduce((s, e) => s + (e.targetSets || 0), 0);
  assert.ok(lowerTuesday <= 4, `lower on day 2: ${lowerTuesday}`);
  assert.equal(spread[2].exercises.find((e) => e.name === 'row')!.targetSets, 4); // other patterns untouched
});

test('every 4th week is a deload: ~40% fewer sets, shorter cardio, never zero', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 8].map(isDeloadWeek), [false, false, false, true, false, true]);
  const out = deloadExercises([ex('a', 'Chest', 5), ex('b', 'Back', 1), ex('r', 'Cardio', 1, 'cardio', 40)]);
  assert.deepEqual(out.map((e) => e.targetSets), [3, 1, 1]);
  assert.equal(out[2].targetMinutes, 24);
});

test('enforcing the rules does not mutate the input plan', () => {
  const split = week({ 1: [ex('a', 'Chest', 30)] });
  enforceTrainingSafety(split, 'beginner');
  assert.equal(split[1].exercises[0].targetSets, 30);
});
