/**
 * Mental Skills Training: the performance and resilience skills military programmes teach
 * (arousal control, self-talk / cognitive reframing, mental rehearsal; goal-setting already lives
 * in the Morning Brief and Gates). Built in code, no AI: the content is fixed and reviewed.
 *
 *   - Tactical breathing: box breathing (in 4, hold 4, out 4, hold 4), the standard drill to bring
 *     arousal down before or after stress. Stress is rated before and after, so the effect shows.
 *   - Thought check: Event -> Belief (the thought) -> Consequence, then name the thinking trap and
 *     replace the thought with an instructional one (what to do next, not how to feel).
 *   - Mental rehearsal: walk an upcoming event through in detail, including one thing going wrong
 *     and the response to it, so the first time it happens is not the first time.
 *
 * Each drill pays a little EXP once a day. Log kept 60 days, synced.
 */
import { requestSync } from '@/lib/sync-signal';

export const MENTAL_SKILLS_KEY = 'wrp_mental_skills_log';
export const MENTAL_SKILLS_EVENT = 'wrp:mental-skills-updated';
export const DRILL_XP = 10;
const RETENTION_DAYS = 60;

export type DrillKind = 'breathing' | 'reframe' | 'rehearsal' | 'decision';

// ---------------------------------------------------------------------------------------------
// Tactical breathing
// ---------------------------------------------------------------------------------------------

export const BOX_SECONDS = 4;
export const BREATH_PHASES = ['Breathe in', 'Hold', 'Breathe out', 'Hold'] as const;
export const DEFAULT_ROUNDS = 6;

export interface BreathState {
  /** 0-3, into BREATH_PHASES. */
  phase: number;
  label: (typeof BREATH_PHASES)[number];
  /** Whole seconds left in this phase (4..1). */
  secondsLeft: number;
  /** 1-based round. */
  round: number;
  done: boolean;
}

/** Where a box-breathing drill is after `elapsed` seconds of `rounds` rounds. */
export function breathState(elapsedSeconds: number, rounds = DEFAULT_ROUNDS): BreathState {
  const roundLength = BOX_SECONDS * BREATH_PHASES.length;
  const total = roundLength * rounds;
  const t = Math.max(0, Math.floor(elapsedSeconds));
  if (t >= total) return { phase: 3, label: BREATH_PHASES[3], secondsLeft: 0, round: rounds, done: true };
  const inRound = t % roundLength;
  const phase = Math.floor(inRound / BOX_SECONDS);
  return {
    phase,
    label: BREATH_PHASES[phase],
    secondsLeft: BOX_SECONDS - (inRound % BOX_SECONDS),
    round: Math.floor(t / roundLength) + 1,
    done: false,
  };
}

// ---------------------------------------------------------------------------------------------
// Thought check
// ---------------------------------------------------------------------------------------------

export interface ThinkingTrap {
  id: string;
  name: string;
  /** What it sounds like. */
  sounds: string;
  /** The question that breaks it. */
  challenge: string;
}

export const THINKING_TRAPS: ThinkingTrap[] = [
  { id: 'catastrophizing', name: 'Catastrophizing', sounds: '"This will ruin everything."', challenge: 'What is the most likely outcome, not the worst?' },
  { id: 'all-or-nothing', name: 'All-or-nothing', sounds: '"I missed one day, so the week is wasted."', challenge: 'What part of it still counts?' },
  { id: 'mind-reading', name: 'Mind reading', sounds: '"They think I am useless."', challenge: 'What do you actually know, and what are you guessing?' },
  { id: 'overgeneralizing', name: 'Overgeneralizing', sounds: '"I always fail at this."', challenge: 'Always? Name one time it went differently.' },
  { id: 'should', name: '"Should" statements', sounds: '"I should be further along by now."', challenge: 'Says who? What would you tell a friend in your place?' },
  { id: 'personalizing', name: 'Personalizing / blaming', sounds: '"It is all my fault." or "It is all their fault."', challenge: 'What else contributed? What part is yours to fix?' },
  { id: 'emotional-reasoning', name: 'Emotional reasoning', sounds: '"I feel like a failure, so I am one."', challenge: 'What would the facts say if you set the feeling aside?' },
];

export const REFRAME_LIMITS = { line: 200 } as const;

export interface ReframeEntry {
  event: string;
  thought: string;
  consequence: string;
  trapId: string;
  replacement: string;
}

/** All five parts, a known trap, and a replacement that differs from the original thought. */
export function validateReframe(e: ReframeEntry): { entry: ReframeEntry } | { error: string } {
  const clean = (v: string) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, REFRAME_LIMITS.line);
  const entry: ReframeEntry = {
    event: clean(e.event),
    thought: clean(e.thought),
    consequence: clean(e.consequence),
    trapId: e.trapId,
    replacement: clean(e.replacement),
  };
  if (!entry.event) return { error: 'What happened? Just the facts.' };
  if (!entry.thought) return { error: 'What did you tell yourself about it?' };
  if (!entry.consequence) return { error: 'What did that thought make you feel or do?' };
  if (!THINKING_TRAPS.some((t) => t.id === entry.trapId)) return { error: 'Name the thinking trap.' };
  if (entry.replacement.length < 8) return { error: 'Write the replacement thought: what you will do next.' };
  if (entry.replacement.toLowerCase() === entry.thought.toLowerCase()) return { error: 'The replacement has to differ from the original thought.' };
  return { entry };
}

// ---------------------------------------------------------------------------------------------
// Mental rehearsal
// ---------------------------------------------------------------------------------------------

export const REHEARSAL_STEPS: Array<{ title: string; prompt: string }> = [
  { title: 'Set the scene', prompt: 'Eyes closed. See where it happens: the room, the light, who is there, what you are wearing.' },
  { title: 'The start', prompt: 'Run the first minute in detail. Your first words or first movement, done calmly and well.' },
  { title: 'The middle', prompt: 'Move through it at real speed. Feel the effort, keep your breathing slow.' },
  { title: 'Something goes wrong', prompt: 'Pick the most likely problem. See it happen. Watch yourself pause, breathe, and take the next right action.' },
  { title: 'The finish', prompt: 'See the end done to your standard. Notice what it feels like. Then open your eyes.' },
];

export interface RehearsalEntry {
  event: string;
  problem: string;
  response: string;
}

export function validateRehearsal(e: RehearsalEntry): { entry: RehearsalEntry } | { error: string } {
  const clean = (v: string) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, REFRAME_LIMITS.line);
  const entry = { event: clean(e.event), problem: clean(e.problem), response: clean(e.response) };
  if (!entry.event) return { error: 'Name the event you are rehearsing.' };
  if (!entry.problem || !entry.response) return { error: 'Write the problem you rehearsed and your response to it.' };
  return { entry };
}

// ---------------------------------------------------------------------------------------------
// Log
// ---------------------------------------------------------------------------------------------

export interface DrillLog {
  id: string;
  date: string;
  kind: DrillKind;
  createdAt: string;
  /** Breathing: stress 1-10 before and after. */
  stressBefore?: number;
  stressAfter?: number;
  reframe?: ReframeEntry;
  rehearsal?: RehearsalEntry;
  /** Decision Drill (decision-drills.ts): score and average decision time. */
  decision?: { correct: number; total: number; avgSeconds: number };
}

export function getDrillLog(): DrillLog[] {
  try {
    const v = JSON.parse(localStorage.getItem(MENTAL_SKILLS_KEY) || '[]');
    return Array.isArray(v) ? v.filter((d) => d && typeof d.date === 'string' && typeof d.kind === 'string') : [];
  } catch {
    return [];
  }
}

const dayNumber = (ymd: string) => Math.round(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 86_400_000);

/** Logs a drill. Returns true when it is the first of its kind today (EXP due). */
export function logDrill(entry: Omit<DrillLog, 'id' | 'createdAt'>): boolean {
  const all = getDrillLog();
  const first = !all.some((d) => d.date === entry.date && d.kind === entry.kind);
  const cutoff = dayNumber(entry.date) - RETENTION_DAYS;
  const next = [...all.filter((d) => dayNumber(d.date) >= cutoff), { ...entry, id: `drill-${Date.now()}`, createdAt: new Date().toISOString() }].slice(-300);
  try {
    localStorage.setItem(MENTAL_SKILLS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  requestSync();
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(MENTAL_SKILLS_EVENT));
  return first;
}

/** Average stress drop over the last breathing drills (positive = calmer after), or null. */
export function averageStressDrop(log: DrillLog[], last = 10): number | null {
  const rated = log
    .filter((d) => d.kind === 'breathing' && Number.isFinite(d.stressBefore) && Number.isFinite(d.stressAfter))
    .slice(-last);
  if (rated.length === 0) return null;
  return Math.round((rated.reduce((s, d) => s + (d.stressBefore! - d.stressAfter!), 0) / rated.length) * 10) / 10;
}

/** The trap this Hunter falls into most (from their thought checks), or null. */
export function mostCommonTrap(log: DrillLog[]): ThinkingTrap | null {
  const counts = new Map<string, number>();
  for (const d of log) if (d.reframe) counts.set(d.reframe.trapId, (counts.get(d.reframe.trapId) || 0) + 1);
  let best: string | null = null;
  for (const [id, n] of counts) if (!best || n > (counts.get(best) || 0)) best = id;
  return THINKING_TRAPS.find((t) => t.id === best) || null;
}
