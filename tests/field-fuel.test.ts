import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effortPlan, validateEffortDay } from '../src/lib/field-fuel';

test('extra energy scales with duration, intensity and load', () => {
  const steady = effortPlan({ hours: 4, intensity: 'moderate', heat: false, loaded: false }, 80);
  const hard = effortPlan({ hours: 4, intensity: 'hard', heat: false, loaded: false }, 80);
  const loaded = effortPlan({ hours: 4, intensity: 'hard', heat: false, loaded: true }, 80);
  assert.equal(steady.extraKcal, 950); // (5 - 1.5) x 80 x 4 x 0.85 moving = 952 -> nearest 50
  assert.ok(hard.extraKcal > steady.extraKcal && loaded.extraKcal > hard.extraKcal);
  assert.ok(steady.extraCarbs * 4 <= steady.extraKcal); // carbs are a share of the extra, not more
});

test('a 6 h hard loaded march stays in a realistic range', () => {
  const p = effortPlan({ hours: 6, intensity: 'hard', heat: true, loaded: true }, 75);
  assert.equal(p.extraKcal, 2500); // (8 - 1.5) x 75 x 6 x 0.85 = 2486
  // Base ~4-5 g/kg + this extra stays under ~12 g/kg, the top of extreme-day guidance.
  assert.ok(p.extraCarbs / 75 < 6.5, `extra carbs ${p.extraCarbs} g`);
});

test('fluids are capped at 1 L an hour, even hard, loaded and hot', () => {
  const p = effortPlan({ hours: 10, intensity: 'hard', heat: true, loaded: true }, 90);
  assert.ok(p.fluidPerHour <= 1);
  assert.ok(p.warnings.some((w) => /1 L an hour/.test(w)));
  assert.ok(p.warnings.some((w) => /Heat/.test(w)));
  assert.ok(p.electrolytes);
});

test('carbohydrate during the effort follows its length', () => {
  const at = (hours: number) => effortPlan({ hours, intensity: 'moderate', heat: false, loaded: false }, 70).carbsPerHour;
  assert.deepEqual(at(1), [0, 0]);
  assert.deepEqual(at(2), [30, 60]);
  assert.deepEqual(at(3), [60, 90]);
  assert.match(effortPlan({ hours: 1, intensity: 'moderate', heat: false, loaded: false }, 70).during, /No food needed/);
});

test('effort days need a date and 1-16 hours', () => {
  assert.ok('error' in validateEffortDay({ date: '2026-11-30', hours: 0.5 }));
  assert.ok('error' in validateEffortDay({ date: '2026-11-30', hours: 20 }));
  assert.ok('error' in validateEffortDay({ date: 'tomorrow', hours: 4 }));
  const ok = validateEffortDay({ date: '2026-11-30', hours: 4.3, intensity: 'hard' });
  assert.ok('day' in ok && ok.day.hours === 4.5 && ok.day.intensity === 'hard' && !ok.day.heat);
});
