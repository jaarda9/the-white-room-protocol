/**
 * Military fitness test preparation for the Training Architect.
 *
 *   - Test templates: the events of a test become the program's benchmarks. No official scoring
 *     table is built in (they differ by country, age, sex and year, and a wrong one is worse than
 *     none): the Hunter enters the target for each event from their own official standard.
 *   - Phases planned back from the test date: base, build, peak, and a taper week before the test.
 *   - Running paces from the latest timed run (easy / tempo / interval), and a ruck progression
 *     (start ~10% of body weight, small steps, load and distance never raised in the same week).
 *
 * Pure (tests/fitness-tests.test.ts).
 */
import type { Benchmark, ProgramPhase } from '@/lib/training-architect';

export interface FitnessTestTemplate {
  id: string;
  name: string;
  /** One line: what it is and what it needs. */
  summary: string;
  events: Benchmark[];
  /** Exercise ids the plan should include (the AI is told; they must exist in the library). */
  keyExercises: string[];
  /** Id of the timed-run event, for pace guidance. */
  runEventId?: string;
  /** Distance of that run, in km. */
  runKm?: number;
  /** Id of a load-carriage event, for the ruck progression. */
  ruckEventId?: string;
}

export const FITNESS_TESTS: FitnessTestTemplate[] = [
  {
    id: 'military-entry',
    name: 'Military entry test (common events)',
    summary: 'The events most entry tests share: a timed run, push-ups, sit-ups, pull-ups and a shuttle run. Bodyweight, anywhere.',
    events: [
      { id: 'run-2-4km', name: '2.4 km timed run', unit: 'min', how: 'Flat route or track, best effort, time to the second (e.g. 11.5 = 11:30).', better: 'lower' },
      { id: 'push-ups-2min', name: 'Push-ups in 2 minutes', unit: 'reps', how: 'Chest to fist height, full lockout; rest only in the up position.', better: 'higher' },
      { id: 'sit-ups-2min', name: 'Sit-ups in 2 minutes', unit: 'reps', how: 'Feet held, hands at the ears, elbows to the knees.', better: 'higher' },
      { id: 'pull-ups-max', name: 'Pull-ups (max)', unit: 'reps', how: 'Dead hang to chin over the bar, no kipping.', better: 'higher' },
      { id: 'shuttle-20m', name: '20 m shuttle run (beep test)', unit: 'level', how: 'Run 20 m between lines on each beep until you miss two in a row; record the level.', better: 'higher' },
    ],
    keyExercises: ['easy-run', 'interval-runs', 'tempo-run', 'push-ups-standard', 'hand-release-push-ups', 'shuttle-runs'],
    runEventId: 'run-2-4km',
    runKm: 2.4,
  },
  {
    id: 'us-army-aft',
    name: 'US Army Fitness Test (AFT)',
    summary: 'Five events: 3-rep max deadlift, hand-release push-ups, sprint-drag-carry, plank, 2-mile run. Needs a hex bar, a sled and kettlebells for the full test.',
    events: [
      { id: 'aft-deadlift', name: '3-rep max deadlift', unit: 'kg', how: 'Hex bar, three controlled reps at the heaviest safe weight; build up in warm-up sets.', better: 'higher' },
      { id: 'aft-hrp', name: 'Hand-release push-ups in 2 minutes', unit: 'reps', how: 'Chest to the floor, hands lifted each rep, straight plank on the way up.', better: 'higher' },
      { id: 'aft-sdc', name: 'Sprint-drag-carry', unit: 'sec', how: '5 x 50 m: sprint, sled drag, lateral shuffle, kettlebell carry, sprint. Total time.', better: 'lower' },
      { id: 'aft-plank', name: 'Plank', unit: 'sec', how: 'Forearms down, straight line from head to heels, until form breaks.', better: 'higher' },
      { id: 'aft-2mile', name: '2-mile run (3.2 km)', unit: 'min', how: 'Flat route or track, best effort (e.g. 16.5 = 16:30).', better: 'lower' },
    ],
    keyExercises: ['easy-run', 'interval-runs', 'tempo-run', 'deadlift-conventional', 'hand-release-push-ups', 'sprint-drag-carry', 'weighted-plank'],
    runEventId: 'aft-2mile',
    runKm: 3.2,
  },
  {
    id: 'navy-seal-pst',
    name: 'Navy SEAL Physical Screening Test (PST)',
    summary:
      'In one session: 500 yd swim (breaststroke or sidestroke), push-ups, sit-ups, pull-ups, 1.5-mile run, with rests between events. Needs a pool. Competitive scores sit well above the minimums: check the current official standard (MILPERSMAN 1220-410) and set your targets from it.',
    events: [
      { id: 'pst-swim', name: '500 yd swim (breaststroke / sidestroke)', unit: 'min', how: 'No overhand recovery, no standing or resting on the wall or lane lines. Time it (e.g. 10.5 = 10:30).', better: 'lower' },
      { id: 'pst-push-ups', name: 'Push-ups in 2 minutes', unit: 'reps', how: 'Straight body, chest to fist height, full lockout; rest only in the up position.', better: 'higher' },
      { id: 'pst-sit-ups', name: 'Sit-ups in 2 minutes', unit: 'reps', how: 'Feet held, hands at the ears, elbows to the knees, shoulder blades back to the floor.', better: 'higher' },
      { id: 'pst-pull-ups', name: 'Pull-ups (max, no time limit)', unit: 'reps', how: 'Dead hang, chin over the bar, no kipping; the set ends when you drop.', better: 'higher' },
      { id: 'pst-run', name: '1.5-mile run (2.4 km)', unit: 'min', how: 'Flat route or track, best effort (e.g. 9.5 = 9:30).', better: 'lower' },
    ],
    keyExercises: ['swimming-laps', 'easy-run', 'interval-runs', 'tempo-run', 'push-ups-standard', 'sit-ups', 'weighted-pull-ups'],
    runEventId: 'pst-run',
    runKm: 2.4,
  },
  {
    id: 'sof-selection',
    name: 'Special operations selection prep (universal)',
    summary:
      'What most selection courses share: long loaded marches, distance running, pull-ups, push-ups and a swim. Unit standards differ and change: check your own course\'s official requirements and set your targets from them.',
    events: [
      { id: 'sof-ruck', name: '12 km ruck march (record the load)', unit: 'min', how: 'Fast walk with the same load every test (write it down), no running.', better: 'lower' },
      { id: 'sof-run', name: '8 km run', unit: 'min', how: 'Steady best effort on a known route (e.g. 38.5 = 38:30).', better: 'lower' },
      { id: 'sof-pull-ups', name: 'Pull-ups (max)', unit: 'reps', how: 'Dead hang, chin over the bar, no kipping.', better: 'higher' },
      { id: 'sof-push-ups', name: 'Push-ups in 2 minutes', unit: 'reps', how: 'Chest to fist height, full lockout.', better: 'higher' },
      { id: 'sof-swim', name: '400 m swim (any stroke)', unit: 'min', how: 'Continuous, no resting on the wall. Skip it if your course has no swim.', better: 'lower' },
    ],
    keyExercises: ['rucking', 'easy-run', 'tempo-run', 'interval-runs', 'weighted-pull-ups', 'push-ups-standard', 'farmers-walk', 'swimming-laps'],
    runEventId: 'sof-run',
    runKm: 8,
    ruckEventId: 'sof-ruck',
  },
  {
    id: 'load-carriage',
    name: 'Load-carriage march + run',
    summary: 'For selection courses and infantry entry: a timed ruck march and a timed run. Needs a backpack and some weight.',
    events: [
      { id: 'ruck-6km', name: '6 km ruck march (record the load)', unit: 'min', how: 'Fast walk, no running, same load each test (write it down).', better: 'lower' },
      { id: 'run-3km', name: '3 km timed run', unit: 'min', how: 'Flat route, best effort (e.g. 14.25 = 14:15).', better: 'lower' },
      { id: 'push-ups-2min', name: 'Push-ups in 2 minutes', unit: 'reps', how: 'Chest to fist height, full lockout.', better: 'higher' },
    ],
    keyExercises: ['rucking', 'easy-run', 'interval-runs', 'push-ups-standard', 'suitcase-carry'],
    runEventId: 'run-3km',
    runKm: 3,
    ruckEventId: 'ruck-6km',
  },
];

export const getFitnessTest = (id?: string): FitnessTestTemplate | null => FITNESS_TESTS.find((t) => t.id === id) || null;

const DAY = 86_400_000;

/** Whole weeks from `today` to the test, clamped to a sensible preparation window (4-24). */
export function weeksToTest(today: string, testDate: string): number {
  const a = new Date(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10)).getTime();
  const b = new Date(+testDate.slice(0, 4), +testDate.slice(5, 7) - 1, +testDate.slice(8, 10)).getTime();
  const weeks = Math.floor((b - a) / DAY / 7);
  return Math.max(4, Math.min(24, Number.isFinite(weeks) ? weeks : 8));
}

/** Base -> build -> peak, then one taper week before the test (volume down, sharpness kept). */
export function testPhases(weeks: number): ProgramPhase[] {
  const w = Math.max(4, Math.min(24, Math.round(weeks)));
  const train = w - 1;
  const base = Math.max(1, Math.round(train * 0.4));
  const build = Math.max(1, Math.round(train * 0.4));
  const peak = Math.max(1, train - base - build);
  return [
    { name: 'Base', weeks: base, focus: 'Easy running volume, test-event technique, strength foundation' },
    { name: 'Build', weeks: build, focus: 'Intervals at goal pace, more reps on the test events' },
    { name: 'Peak', weeks: peak, focus: 'Test simulations, event-specific intensity' },
    { name: 'Taper', weeks: 1, focus: 'Half the volume, keep a little speed, sleep: arrive fresh' },
  ];
}

/** Benchmark retest interval: every 2 weeks for a short preparation, else 3. */
export const retestWeeks = (weeks: number): number => (weeks < 8 ? 2 : 3);

const fmtPace = (minPerKm: number): string => {
  const total = Math.round(minPerKm * 60);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}/km`;
};

export interface RunPaces {
  testPace: string;
  easy: string;
  tempo: string;
  interval: string;
}

/**
 * Training paces from a timed run: easy ~25% slower than test pace, tempo ~8% slower, intervals at
 * (or a touch under) the goal pace. `goalMinutes` (the target) sets the interval pace when given.
 */
export function runPaces(runMinutes: number, km: number, goalMinutes?: number): RunPaces | null {
  if (!(runMinutes > 0) || !(km > 0)) return null;
  const pace = runMinutes / km;
  const goal = goalMinutes && goalMinutes > 0 ? goalMinutes / km : pace * 0.97;
  return { testPace: fmtPace(pace), easy: fmtPace(pace * 1.25), tempo: fmtPace(pace * 1.08), interval: fmtPace(Math.min(goal, pace)) };
}

export interface RuckStep {
  loadKg: number;
  km: number;
}

/**
 * The ruck for program week `week` (1-based): start at ~10% of body weight for 3 km, then add
 * either 2 kg (even weeks) or 0.5 km (odd weeks), never both, capped at 30% of body weight
 * (max 25 kg) and 12 km. Every 4th week (deload) drops back one step.
 */
export function ruckForWeek(bodyKg: number, week: number): RuckStep {
  const bw = bodyKg > 30 && bodyKg < 250 ? bodyKg : 75;
  const maxLoad = Math.min(25, Math.round(bw * 0.3));
  // Progression steps count only non-deload weeks, so a deload holds and the week after it takes
  // exactly one step: steps alternate load (odd) and distance (even).
  const w = Math.max(1, Math.floor(week) || 1);
  const steps = Math.max(0, w - Math.floor(w / 4) - 1);
  const loadSteps = Math.ceil(steps / 2);
  const distSteps = Math.floor(steps / 2);
  return {
    loadKg: Math.min(maxLoad, Math.round(bw * 0.1) + loadSteps * 2),
    km: Math.min(12, 3 + distSteps * 0.5),
  };
}

/** How far the latest result is from the target, in the event's own direction. */
export function gapToTarget(result: number | undefined, target: number | undefined, better: 'higher' | 'lower'): { met: boolean; gap: number } | null {
  if (result === undefined || target === undefined || !Number.isFinite(result) || !Number.isFinite(target)) return null;
  const gap = Math.round((better === 'higher' ? target - result : result - target) * 100) / 100;
  return { met: gap <= 0, gap: Math.max(0, gap) };
}
