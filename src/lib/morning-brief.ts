/**
 * Morning Brief: the first half of the military battle rhythm (brief in the morning, After-Action
 * Review in the evening). Before the day starts, the Hunter writes:
 *   - the intent: one line, "today is a success if...", the purpose behind the day's work
 *     (commander's intent, so the day can adapt when plans break without losing the point);
 *   - up to three priorities, each with the time it starts (a task without a time is a wish).
 *
 * The evening review (theia-evening.ts) and the AAR (field-notes.ts) read it back, so the day is
 * judged against its own plan. Kept 14 days, synced.
 */
import { requestSync } from '@/lib/sync-signal';

export const MORNING_BRIEF_KEY = 'wrp_morning_brief';
export const MORNING_BRIEF_EVENT = 'wrp:morning-brief-updated';
export const MAX_PRIORITIES = 3;
export const BRIEF_LIMITS = { intent: 140, priority: 80 } as const;
export const BRIEF_XP = 15;
const RETENTION = 14;

export interface BriefPriority {
  text: string;
  /** "HH:MM" (24 h), or '' when not set. */
  time: string;
  done?: boolean;
}

export interface MorningBrief {
  date: string;
  intent: string;
  priorities: BriefPriority[];
  createdAt: string;
  /** Set once the brief's EXP was granted (once per day, edits never re-grant it). */
  rewarded?: boolean;
}

const clean = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanTime = (v: unknown) => {
  const m = String(v ?? '').match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
};

/**
 * Validates a draft. Returns the clean brief, or an error the UI can show: a brief needs an intent
 * and at least one priority, and every priority needs a start time.
 */
export function validateBrief(
  date: string,
  intent: string,
  priorities: Array<{ text: string; time: string; done?: boolean }>
): { brief: MorningBrief } | { error: string } {
  const i = clean(intent, BRIEF_LIMITS.intent);
  if (i.length < 3) return { error: 'Write the intent: today is a success if...' };
  const list = priorities
    .map((p) => ({ text: clean(p.text, BRIEF_LIMITS.priority), time: cleanTime(p.time), done: Boolean(p.done) }))
    .filter((p) => p.text.length > 0)
    .slice(0, MAX_PRIORITIES);
  if (list.length === 0) return { error: 'Name at least one priority.' };
  if (list.some((p) => !p.time)) return { error: 'Every priority needs a start time. A task without a time is a wish.' };
  list.sort((a, b) => a.time.localeCompare(b.time));
  return { brief: { date, intent: i, priorities: list, createdAt: new Date().toISOString() } };
}

function readAll(): MorningBrief[] {
  try {
    const v = JSON.parse(localStorage.getItem(MORNING_BRIEF_KEY) || '[]');
    return Array.isArray(v) ? v.filter((b) => b && typeof b.date === 'string' && Array.isArray(b.priorities)) : [];
  } catch {
    return [];
  }
}

export function getMorningBrief(date: string): MorningBrief | null {
  return readAll().find((b) => b.date === date) || null;
}

/** Saves the brief for its date. Returns true when this is the first save of that day (EXP due). */
export function saveMorningBrief(brief: MorningBrief): boolean {
  const all = readAll();
  const existing = all.find((b) => b.date === brief.date);
  const firstToday = !existing?.rewarded;
  const next: MorningBrief = { ...brief, createdAt: existing?.createdAt || brief.createdAt, rewarded: true };
  const list = [...all.filter((b) => b.date !== brief.date), next].sort((a, b) => a.date.localeCompare(b.date)).slice(-RETENTION);
  try {
    localStorage.setItem(MORNING_BRIEF_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
  requestSync();
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(MORNING_BRIEF_EVENT));
  return firstToday;
}

/** Ticks one priority done / not done. */
export function togglePriority(date: string, index: number): MorningBrief | null {
  const brief = getMorningBrief(date);
  if (!brief || !brief.priorities[index]) return brief;
  const next = { ...brief, priorities: brief.priorities.map((p, i) => (i === index ? { ...p, done: !p.done } : p)) };
  saveMorningBrief(next);
  return next;
}

/** One line for THEIA's prompts and the AAR: the plan the day is judged against. */
export function describeBrief(b: MorningBrief | null): string {
  if (!b) return 'no morning brief was written';
  const list = b.priorities.map((p) => `${p.time} ${p.text}${p.done ? ' (done)' : ' (not done)'}`).join('; ');
  return `intent "${b.intent}"; priorities: ${list}`;
}
