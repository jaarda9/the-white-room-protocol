/**
 * Day outcomes: one line per past day (cleared / missed / excused), recorded at the day reset in
 * storage.ts from the same rule that assigns penalties. The Weekly Report counts them; nothing
 * else depends on it. Kept 90 days, synced; recording the same date again overwrites it.
 */
import { requestSync } from '@/lib/sync-signal';

export const DAY_OUTCOMES_KEY = 'wrp_day_outcomes';
const KEEP = 90;

export type DayOutcomeKind = 'cleared' | 'missed' | 'excused';

export interface DayOutcome {
  date: string;
  outcome: DayOutcomeKind;
}

export function getDayOutcomes(): DayOutcome[] {
  try {
    const v = JSON.parse(localStorage.getItem(DAY_OUTCOMES_KEY) || '[]');
    return Array.isArray(v) ? v.filter((o) => o && typeof o.date === 'string' && typeof o.outcome === 'string') : [];
  } catch {
    return [];
  }
}

export function recordDayOutcomes(entries: DayOutcome[]): void {
  if (entries.length === 0) return;
  const byDate = new Map(getDayOutcomes().map((o) => [o.date, o]));
  for (const e of entries) byDate.set(e.date, e);
  const list = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-KEEP);
  try {
    localStorage.setItem(DAY_OUTCOMES_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
  requestSync();
}
