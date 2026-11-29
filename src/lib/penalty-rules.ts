/**
 * Penalty rules: what a Penalty Quest actually asks of the Hunter, built in code and never by the AI.
 *
 * The model is military remedial training, not punishment: the debt is paid by doing what was
 * missed (or its minimum dose), an After-Action Review, and, at higher Ranks, a harder DISCIPLINE
 * task. Rank never scales physical work. A missed day is often fatigue or illness, which is exactly
 * when extra exercise volume is dangerous, so the physical part is always capped at a fraction of
 * the Hunter's own normal session, with normal rest allowed and an explicit stop-if-unwell line.
 *
 * Pure functions only (no storage, no AI), so the safety rules are easy to test and to trust.
 * The AI may write a penalty's title and narration (penalty-system.ts), never its tasks.
 */
import type { DirectiveKey } from '@/lib/quest-content';
import type { HunterRank } from '@/lib/types';

export type PenaltyTaskDomain = 'physical' | 'mental' | 'review';

export interface PenaltyTaskSpec {
  label: string;
  domain: PenaltyTaskDomain;
  /** Real-world minutes the task takes (0 = a short written task). */
  minutes: number;
}

/** Default "normal session" when the Hunter has no training program. */
export const DEFAULT_SESSION_MINUTES = 30;

/** Remedial physical work is at most half a normal session, never under 15 or over 30 minutes. */
export const remedialPhysicalMinutes = (sessionMinutes: number): number => {
  const session = Number.isFinite(sessionMinutes) && sessionMinutes > 0 ? sessionMinutes : DEFAULT_SESSION_MINUTES;
  return Math.max(15, Math.min(30, Math.round(session / 2 / 5) * 5));
};

/** Rank scales the discipline (focus) work only. */
export const FOCUS_MINUTES_BY_RANK: Record<HunterRank, number> = { E: 25, D: 30, C: 40, B: 45, A: 60, S: 75 };

const READING_MINUTES_BY_RANK: Record<HunterRank, number> = { E: 15, D: 15, C: 20, B: 20, A: 25, S: 30 };

const SAFETY_LINE = 'Rest between sets as you normally would; stop if you feel pain, dizziness or unwell.';

export const AFTER_ACTION_REVIEW: PenaltyTaskSpec = {
  label:
    'After-Action Review: write four lines. What was planned? What actually happened? Why? What will you do differently today?',
  domain: 'review',
  minutes: 5,
};

const focusBlock = (minutes: number, what = 'the task you have been avoiding most'): PenaltyTaskSpec => ({
  label: `Remedial focus block: ${minutes} minutes on ${what}. Phone in another room, one task, no switching.`,
  domain: 'mental',
  minutes,
});

const remedialPhysical = (minutes: number): PenaltyTaskSpec => ({
  label: `Remedial training: ${minutes} minutes of the movements you missed, at your normal effort. ${SAFETY_LINE}`,
  domain: 'physical',
  minutes,
});

const tacticalBreathing: PenaltyTaskSpec = {
  label: 'Tactical breathing: 5 rounds of box breathing (in 4 s, hold 4 s, out 4 s, hold 4 s), then 5 minutes of stillness.',
  domain: 'mental',
  minutes: 8,
};

const readingMakeUp = (minutes: number): PenaltyTaskSpec => ({
  label: `Archive make-up: ${minutes} minutes of reading in your current book, notes on one idea worth keeping.`,
  domain: 'mental',
  minutes,
});

const reportIn: PenaltyTaskSpec = {
  label: "Report in: write when you will do each of today's directives (a time for each), before you start any of them.",
  domain: 'review',
  minutes: 5,
};

const FOCUS_DIRECTIVES: DirectiveKey[] = ['work1', 'work2', 'work3', 'work4', 'study', 'intel', 'geography', 'history'];

/**
 * A single missed day (or a short silence): remedial work for what was missed, then the AAR.
 * `missed` empty means the Hunter did not open the System at all: they report in instead.
 */
export function buildPenaltyTasks(missed: DirectiveKey[], rank: HunterRank, sessionMinutes: number): PenaltyTaskSpec[] {
  const tasks: PenaltyTaskSpec[] = [];
  const set = new Set(missed);
  if (set.size === 0) tasks.push(reportIn);
  if (set.has('physical')) tasks.push(remedialPhysical(remedialPhysicalMinutes(sessionMinutes)));
  // Every missed focus directive is repaid by ONE block: stacking one per directive would turn a
  // bad day into a lost evening and block today's quests for hours.
  if (set.size === 0 || FOCUS_DIRECTIVES.some((k) => set.has(k))) tasks.push(focusBlock(FOCUS_MINUTES_BY_RANK[rank]));
  if (set.has('reading')) tasks.push(readingMakeUp(READING_MINUTES_BY_RANK[rank]));
  if (set.has('meditation')) tasks.push(tacticalBreathing);
  tasks.push(AFTER_ACTION_REVIEW);
  return tasks;
}

export type DetoxTier = 'low' | 'mid' | 'high';
export const DETOX_TIER_BY_RANK: Record<HunterRank, DetoxTier> = { E: 'low', D: 'low', C: 'mid', B: 'mid', A: 'high', S: 'high' };
export const DETOX_BY_TIER: Record<DetoxTier, { curfewHours: number; focusMinutes: number; walkMinutes: number; deadlineMinutes: number }> = {
  low: { curfewHours: 2, focusMinutes: 30, walkMinutes: 20, deadlineMinutes: 180 },
  mid: { curfewHours: 3, focusMinutes: 45, walkMinutes: 25, deadlineMinutes: 270 },
  high: { curfewHours: 4, focusMinutes: 60, walkMinutes: 30, deadlineMinutes: 360 },
};

/** Three or more missed days in a row: a reset of the routine, not a harder workout. */
export function buildDetoxTasks(rank: HunterRank): PenaltyTaskSpec[] {
  const t = DETOX_BY_TIER[DETOX_TIER_BY_RANK[rank]];
  return [
    {
      label: `Digital curfew: no phone or social media for ${t.curfewHours} continuous hours (calls from people who need you are allowed).`,
      domain: 'mental',
      minutes: 0,
    },
    focusBlock(t.focusMinutes, 'one single task'),
    {
      label: `Reset walk: ${t.walkMinutes} minutes at an easy pace you could hold a conversation at, outdoors if you can.`,
      domain: 'physical',
      minutes: t.walkMinutes,
    },
    {
      label: 'After-Action Review: what caused the slide (3-5 sentences), and the one change that starts tomorrow.',
      domain: 'review',
      minutes: 10,
    },
    {
      label: 'Battle plan: write tomorrow’s first three directives and the exact time you will start each one.',
      domain: 'review',
      minutes: 5,
    },
  ];
}

/** A Seal slip: understand the cue, re-arm the plan, and one discipline block. Never physical. */
export function buildSealSlipTasks(threatRank: HunterRank): PenaltyTaskSpec[] {
  return [
    {
      label: 'Seal debrief: name the cue that fired (time, place, what you felt) and what you did instead of your plan.',
      domain: 'review',
      minutes: 5,
    },
    {
      label: "Re-arm the Seal: rewrite your if-then plan for that cue: 'When [cue], I will [replacement].'",
      domain: 'review',
      minutes: 5,
    },
    focusBlock(FOCUS_MINUTES_BY_RANK[threatRank], 'something that matters to you'),
  ];
}

/** Time allowed before the penalty counts as overdue: the work itself plus an hour of slack. */
export const penaltyDeadlineMinutes = (tasks: PenaltyTaskSpec[]): number =>
  tasks.reduce((sum, t) => sum + t.minutes, 0) + 60;

/** The remedial label used while the Hunter is declared unfit: replaces any physical task. */
export const UNFIT_RELIEF_LABEL = 'Physical task waived: declared unfit for training. Rest and recover.';
