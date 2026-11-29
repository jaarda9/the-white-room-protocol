/**
 * Training safety rules, enforced in code on every plan the Training Architect produces (THEIA's
 * or the System baseline), the way a military PT programme is bounded by doctrine rather than by
 * whoever writes the week:
 *   - injuries / limits the Hunter states remove the exercises that load that area, before THEIA
 *     ever sees the catalog (so it cannot pick them);
 *   - a session's volume is capped by training level;
 *   - an adjusted plan may not raise weekly strength sets or cardio minutes by more than ~10%
 *     (the classic overuse-injury threshold);
 *   - the same movement pattern is never trained hard on two consecutive days;
 *   - every 4th program week is a deload week (about 40% less volume).
 *
 * Pure functions only: tested in tests/training-safety.test.ts.
 */
import type { CustomDayExercise, CustomDayPlan } from '@/lib/storage';

type Level = 'beginner' | 'intermediate' | 'advanced';

// ---------------------------------------------------------------------------------------------
// Injuries and limits
// ---------------------------------------------------------------------------------------------

/** Words the Hunter may write in "injuries / limits" -> exercise names that load that area. */
const INJURY_RULES: Array<{ area: string; words: RegExp; exclude: RegExp; allow?: RegExp }> = [
  {
    area: 'knee',
    words: /\bknee|acl|mcl|menisc|patell/i,
    exclude: /jump|plyo|lunge|pistol|sprint|burpee|bulgarian|split squat|skater|step-?up|sissy|leg extension|pogo|\bhops?\b|shuttle/i,
    allow: /bike/i,
  },
  {
    area: 'lower back',
    words: /\bback\b|lower back|lumbar|spine|spinal|disc|sciatica/i,
    exclude: /deadlift|good morning|bent[- ]?over|barbell row|back squat|clean|snatch|swing|ruck|sit-?up|russian twist|superman|hyperextension|t-bar|pendlay/i,
  },
  {
    area: 'shoulder',
    words: /shoulder|rotator|labrum|impingement|ac joint/i,
    exclude: /overhead|military|snatch|handstand|\bdips?\b|upright row|behind|pike|arnold|push press|jerk|landmine press|lateral raise/i,
  },
  {
    area: 'wrist',
    words: /wrist|carpal/i,
    exclude: /push-?up|handstand|burpee|clean|front squat|knuckle|planche|wrist curl/i,
  },
  {
    area: 'ankle',
    words: /ankle|achilles|plantar|shin splint/i,
    exclude: /jump|sprint|\brun|\bjog|skip|plyo|step-?up|calf raise|burpee|shuttle|\bhops?\b|shadow boxing/i,
    allow: /bike|seated calf/i,
  },
  {
    area: 'neck',
    words: /\bneck|cervical/i,
    exclude: /shrug|neck|overhead|headstand|back squat/i,
  },
  {
    area: 'hip',
    words: /\bhip\b|hips\b|groin|hip flexor/i,
    exclude: /pistol|lunge|split squat|sprint|cossack|deep squat|leg raise/i,
    allow: /bike/i,
  },
  {
    area: 'elbow',
    words: /elbow|tennis elbow|golfer/i,
    exclude: /curl|skull|tricep extension|close-?grip|\bdips?\b|chin-?up|pull-?up/i,
    allow: /leg curl|hamstring|nordic|slider|stability ball|jefferson/i,
  },
];

/** The injured areas this text names ("bad left knee, lower back pain" -> knee, lower back). */
export function injuredAreas(limits: string): string[] {
  const text = String(limits || '');
  if (/^\s*(none|no|n\/a|-)?\s*$/i.test(text)) return [];
  return INJURY_RULES.filter((r) => r.words.test(text)).map((r) => r.area);
}

/** True when an exercise loads an area the Hunter said is injured. */
export function conflictsWithLimits(exerciseName: string, limits: string): boolean {
  const areas = new Set(injuredAreas(limits));
  return INJURY_RULES.some((r) => areas.has(r.area) && r.exclude.test(exerciseName) && !r.allow?.test(exerciseName));
}

// ---------------------------------------------------------------------------------------------
// Volume
// ---------------------------------------------------------------------------------------------

/** Most strength sets in one session, by level. */
export const MAX_SETS_PER_SESSION: Record<Level, number> = { beginner: 16, intermediate: 22, advanced: 28 };
/** Week-to-week growth allowed when a plan is adjusted. */
export const MAX_WEEKLY_INCREASE = 0.1;

export interface WeeklyLoad {
  /** Strength sets in the week. */
  sets: number;
  /** Cardio minutes in the week (minutes x sets). */
  cardioMinutes: number;
}

const setsOf = (e: CustomDayExercise) => Math.max(1, Number(e.targetSets) || 1);

export function weeklyLoad(split: Record<number, CustomDayPlan>): WeeklyLoad {
  let sets = 0;
  let cardioMinutes = 0;
  for (const day of Object.values(split)) {
    if (!day || day.isRestDay) continue;
    for (const e of day.exercises || []) {
      if (e.kind === 'strength') sets += setsOf(e);
      else if (e.kind === 'cardio') cardioMinutes += (Number(e.targetMinutes) || 0) * setsOf(e);
    }
  }
  return { sets, cardioMinutes };
}

const cloneSplit = (split: Record<number, CustomDayPlan>): Record<number, CustomDayPlan> => {
  const out: Record<number, CustomDayPlan> = {};
  for (const [k, d] of Object.entries(split)) out[Number(k)] = { ...d, exercises: (d.exercises || []).map((e) => ({ ...e })) };
  return out;
};

/** Removes strength sets one at a time from the biggest exercises (never below 1 set each). */
function trimSets(exercises: CustomDayExercise[], toRemove: number): number {
  let left = toRemove;
  while (left > 0) {
    const strength = exercises.filter((e) => e.kind === 'strength' && setsOf(e) > 1);
    if (strength.length === 0) break;
    const biggest = strength.reduce((a, b) => (setsOf(b) > setsOf(a) ? b : a));
    biggest.targetSets = setsOf(biggest) - 1;
    left--;
  }
  return toRemove - left;
}

/** Caps each session's strength sets for the Hunter's level. */
export function capSessionVolume(split: Record<number, CustomDayPlan>, level: Level): Record<number, CustomDayPlan> {
  const out = cloneSplit(split);
  const cap = MAX_SETS_PER_SESSION[level] ?? MAX_SETS_PER_SESSION.beginner;
  for (const day of Object.values(out)) {
    if (day.isRestDay) continue;
    const sets = day.exercises.filter((e) => e.kind === 'strength').reduce((s, e) => s + setsOf(e), 0);
    if (sets > cap) trimSets(day.exercises, sets - cap);
  }
  return out;
}

/**
 * An adjusted plan may grow by at most ~10% a week: strength sets (at least +2 allowed, so small
 * plans can still progress) and cardio minutes (at least +5).
 */
export function capWeeklyIncrease(split: Record<number, CustomDayPlan>, previous: WeeklyLoad): Record<number, CustomDayPlan> {
  const out = cloneSplit(split);
  const now = weeklyLoad(out);
  const maxSets = Math.max(previous.sets + 2, Math.floor(previous.sets * (1 + MAX_WEEKLY_INCREASE)));
  const maxCardio = Math.max(previous.cardioMinutes + 5, Math.floor(previous.cardioMinutes * (1 + MAX_WEEKLY_INCREASE)));

  if (previous.sets > 0 && now.sets > maxSets) {
    let excess = now.sets - maxSets;
    const days = Object.values(out).filter((d) => !d.isRestDay);
    // Spread the cut across days, biggest day first, one set per pass.
    while (excess > 0) {
      const removable = days
        .map((d) => ({ d, sets: d.exercises.filter((e) => e.kind === 'strength').reduce((s, e) => s + setsOf(e), 0) }))
        .sort((a, b) => b.sets - a.sets);
      const removed = removable.some(({ d }) => trimSets(d.exercises, 1) === 1);
      if (!removed) break;
      excess--;
    }
  }

  if (previous.cardioMinutes > 0 && now.cardioMinutes > maxCardio) {
    const factor = maxCardio / now.cardioMinutes;
    for (const d of Object.values(out)) {
      for (const e of d.exercises) {
        if (e.kind === 'cardio' && e.targetMinutes) e.targetMinutes = Math.max(1, Math.floor(e.targetMinutes * factor));
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Spacing
// ---------------------------------------------------------------------------------------------

const PATTERNS: Record<string, string> = {
  Quads: 'lower',
  Hamstrings: 'lower',
  Glutes: 'lower',
  Chest: 'push',
  Shoulders: 'push',
  Triceps: 'push',
  Back: 'pull',
  Biceps: 'pull',
};
/** Strength sets of one pattern in a session that count as "hard" for it. */
export const HARD_PATTERN_SETS = 8;
/** What the second of two consecutive days may keep for that pattern. */
export const LIGHT_PATTERN_SETS = 4;

const patternSets = (day: CustomDayPlan, pattern: string) =>
  day.exercises.filter((e) => e.kind === 'strength' && PATTERNS[e.category || ''] === pattern).reduce((s, e) => s + setsOf(e), 0);

/**
 * The same movement pattern (lower body, push, pull) is never hard on two consecutive days: the
 * second day keeps it light. Sunday follows Saturday (the week repeats).
 */
export function spreadPatterns(split: Record<number, CustomDayPlan>): Record<number, CustomDayPlan> {
  const out = cloneSplit(split);
  for (let d = 0; d < 7; d++) {
    const today = out[d];
    const tomorrow = out[(d + 1) % 7];
    if (!today || !tomorrow || today.isRestDay || tomorrow.isRestDay) continue;
    for (const pattern of ['lower', 'push', 'pull']) {
      if (patternSets(today, pattern) < HARD_PATTERN_SETS) continue;
      let excess = patternSets(tomorrow, pattern) - LIGHT_PATTERN_SETS;
      while (excess > 0) {
        const pool = tomorrow.exercises.filter((e) => e.kind === 'strength' && PATTERNS[e.category || ''] === pattern && setsOf(e) > 1);
        if (pool.length === 0) break;
        const biggest = pool.reduce((a, b) => (setsOf(b) > setsOf(a) ? b : a));
        biggest.targetSets = setsOf(biggest) - 1;
        excess--;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Deload
// ---------------------------------------------------------------------------------------------

/** Every 4th week of a program is a deload week. */
export const DELOAD_EVERY_WEEKS = 4;

export const isDeloadWeek = (programWeek: number): boolean => programWeek > 0 && programWeek % DELOAD_EVERY_WEEKS === 0;

/** About 40% less volume: fewer sets (never under 1), shorter cardio. Intensity stays. */
export function deloadExercises(exercises: CustomDayExercise[]): CustomDayExercise[] {
  return exercises.map((e) => ({
    ...e,
    targetSets: e.targetSets ? Math.max(1, Math.round(e.targetSets * 0.6)) : e.targetSets,
    targetMinutes: e.targetMinutes && e.kind === 'cardio' ? Math.max(5, Math.round(e.targetMinutes * 0.6)) : e.targetMinutes,
  }));
}

/** All the rules at once, for a new plan (`previous` = the plan it adjusts, if any). */
export function enforceTrainingSafety(
  split: Record<number, CustomDayPlan>,
  level: Level,
  previous?: Record<number, CustomDayPlan>
): Record<number, CustomDayPlan> {
  let out = capSessionVolume(split, level);
  out = spreadPatterns(out);
  if (previous) out = capWeeklyIncrease(out, weeklyLoad(previous));
  return out;
}
