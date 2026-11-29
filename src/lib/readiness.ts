/**
 * Sleep and daily readiness: the fifth domain of military holistic fitness (physical, nutrition,
 * mental, spiritual, sleep). A 20-second morning check-in (bedtime, wake time, sleep quality,
 * soreness) gives the day a readiness level, and training adapts to it instead of the Hunter
 * training through exhaustion:
 *   - GREEN: train as planned;
 *   - AMBER: keep the intensity, trim the volume (~30% fewer sets, shorter cardio);
 *   - RED:   recovery day: the physical directive becomes optional, mobility or an easy walk
 *            is recommended. At most RED_OPTIONAL_PER_WEEK times in 7 days; past that, RED trains
 *            like AMBER, so a bad-sleep log is never a standing way out of training.
 *
 * Pure rules + storage (tests/readiness.test.ts). Kept 30 days, synced.
 */
import { requestSync } from '@/lib/sync-signal';

export const READINESS_KEY = 'wrp_readiness';
export const READINESS_EVENT = 'wrp:readiness-updated';
export const RED_OPTIONAL_PER_WEEK = 2;
export const CHECKIN_XP = 5;
const RETENTION_DAYS = 30;

export type ReadinessLevel = 'green' | 'amber' | 'red';

export interface ReadinessCheckIn {
  date: string;
  /** "HH:MM" bedtime (lights out), the evening before. */
  bedtime: string;
  /** "HH:MM" wake time. */
  wake: string;
  /** 1 (terrible) .. 5 (great). */
  quality: number;
  /** 1 (none) .. 5 (severe). */
  soreness: number;
  sleepHours: number;
  level: ReadinessLevel;
  /** RED that made the physical directive optional (within the weekly allowance). */
  recoveryDay: boolean;
  createdAt: string;
}

const toMinutes = (hhmm: string): number | null => {
  const m = String(hhmm || '').match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Hours between bedtime and wake time, across midnight. Null when either time is invalid. */
export function sleepHours(bedtime: string, wake: string): number | null {
  const b = toMinutes(bedtime);
  const w = toMinutes(wake);
  if (b === null || w === null) return null;
  const minutes = (w - b + 24 * 60) % (24 * 60);
  return Math.round((minutes / 60) * 10) / 10;
}

/**
 * Readiness from last night and the recent trend. `recentHours` = the previous nights (newest
 * first), used for accumulated sleep debt.
 */
export function readinessLevel(hours: number, quality: number, soreness: number, recentHours: number[] = []): ReadinessLevel {
  if (hours < 5 || soreness >= 5 || (quality <= 1 && hours < 6)) return 'red';
  const lastThree = [hours, ...recentHours.slice(0, 2)];
  const avg = lastThree.reduce((s, h) => s + h, 0) / lastThree.length;
  if (hours < 6.5 || soreness >= 4 || quality <= 2 || (lastThree.length === 3 && avg < 6.5)) return 'amber';
  return 'green';
}

const dayNumber = (ymd: string) => Math.round(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 86_400_000);

/** Recovery days (RED, physical optional) already used in the 7 days before `date`. */
export const recoveryDaysUsed = (list: ReadinessCheckIn[], date: string): number =>
  list.filter((c) => c.recoveryDay && c.date !== date && dayNumber(date) - dayNumber(c.date) < 7 && dayNumber(c.date) < dayNumber(date)).length;

/** Builds the check-in, or an error the form can show. */
export function buildCheckIn(
  date: string,
  input: { bedtime: string; wake: string; quality: number; soreness: number },
  history: ReadinessCheckIn[]
): { checkIn: ReadinessCheckIn } | { error: string } {
  const hours = sleepHours(input.bedtime, input.wake);
  if (hours === null) return { error: 'Enter when you went to sleep and when you woke up.' };
  if (hours < 1 || hours > 16) return { error: 'Those times give an unusual night. Check AM / PM.' };
  const quality = Math.round(Number(input.quality));
  const soreness = Math.round(Number(input.soreness));
  if (!(quality >= 1 && quality <= 5) || !(soreness >= 1 && soreness <= 5)) return { error: 'Rate sleep quality and soreness.' };
  const before = history
    .filter((c) => c.date < date)
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((c) => c.sleepHours);
  const level = readinessLevel(hours, quality, soreness, before);
  const recoveryDay = level === 'red' && recoveryDaysUsed(history, date) < RED_OPTIONAL_PER_WEEK;
  return {
    checkIn: { date, bedtime: input.bedtime, wake: input.wake, quality, soreness, sleepHours: hours, level, recoveryDay, createdAt: new Date().toISOString() },
  };
}

/** Average sleep over the last `nights` check-ins, or null. */
export function averageSleep(list: ReadinessCheckIn[], nights = 7): number | null {
  const recent = [...list].sort((a, b) => b.date.localeCompare(a.date)).slice(0, nights);
  if (recent.length === 0) return null;
  return Math.round((recent.reduce((s, c) => s + c.sleepHours, 0) / recent.length) * 10) / 10;
}

/** What the level does to today's training, for the day's plan (storage.ts). */
export function trainingAdjustment(c: ReadinessCheckIn | null): 'none' | 'trim' | 'recovery' {
  if (!c) return 'none';
  if (c.level === 'red') return c.recoveryDay ? 'recovery' : 'trim';
  return c.level === 'amber' ? 'trim' : 'none';
}

/** ~30% less volume, same intensity (AMBER, or RED past the weekly allowance). */
export function trimExercises<T extends { targetSets?: number; targetMinutes?: number; kind?: string }>(exercises: T[]): T[] {
  return exercises.map((e) => ({
    ...e,
    targetSets: e.targetSets ? Math.max(1, Math.round(e.targetSets * 0.7)) : e.targetSets,
    targetMinutes: e.targetMinutes && e.kind === 'cardio' ? Math.max(5, Math.round(e.targetMinutes * 0.7)) : e.targetMinutes,
  }));
}

// ---------------------------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------------------------

export function getCheckIns(): ReadinessCheckIn[] {
  try {
    const v = JSON.parse(localStorage.getItem(READINESS_KEY) || '[]');
    return Array.isArray(v) ? v.filter((c) => c && typeof c.date === 'string' && Number.isFinite(c.sleepHours)) : [];
  } catch {
    return [];
  }
}

export const getCheckIn = (date: string): ReadinessCheckIn | null => getCheckIns().find((c) => c.date === date) || null;

/** Saves today's check-in. Returns true the first time today (EXP due). */
export function saveCheckIn(c: ReadinessCheckIn): boolean {
  const all = getCheckIns();
  const first = !all.some((x) => x.date === c.date);
  const cutoff = dayNumber(c.date) - RETENTION_DAYS;
  const next = [...all.filter((x) => x.date !== c.date && dayNumber(x.date) >= cutoff), c].sort((a, b) => a.date.localeCompare(b.date));
  try {
    localStorage.setItem(READINESS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  requestSync();
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(READINESS_EVENT));
  return first;
}

// ---------------------------------------------------------------------------------------------
// Sharing with the Party (opt-in, levels only: api/push.ts sharedReadiness)
// ---------------------------------------------------------------------------------------------

export const SHARE_READINESS_KEY = 'wrp_share_readiness';

export const isReadinessShared = (): boolean => {
  try {
    return JSON.parse(localStorage.getItem(SHARE_READINESS_KEY) || 'false') === true;
  } catch {
    return false;
  }
};

export function setReadinessShared(on: boolean): void {
  try {
    localStorage.setItem(SHARE_READINESS_KEY, JSON.stringify(on));
  } catch {
    // ignore
  }
  requestSync();
}

/** One line for THEIA's evening review. */
export function describeReadiness(c: ReadinessCheckIn | null, avg: number | null): string {
  if (!c) return 'no readiness check-in today';
  return `${c.level.toUpperCase()} (slept ${c.sleepHours} h, quality ${c.quality}/5, soreness ${c.soreness}/5${avg !== null ? `, 7-night average ${avg} h` : ''})`;
}
