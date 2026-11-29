/**
 * Retention checks: spaced retrieval after a THEIA subject directive is cleared. Militaries
 * re-test perishable knowledge on a schedule (the sustainment cycle) because what is not
 * recalled is lost; spacing the recalls out (3, 7, then 21 days) is what makes it stick.
 *
 *   - pass: the next check is further out; after the last one the knowledge counts as retained;
 *   - fail: retry in 2 days at the same step (forgetting is expected, not punished: the check
 *     costs a little skill proficiency and comes back sooner).
 *
 * Scheduling is pure (tests/retention.test.ts); the quiz itself runs in RetentionCheckCard.
 */
import { requestSync } from '@/lib/sync-signal';
import type { HunterRank } from '@/lib/types';

export const RETENTION_KEY = 'wrp_retention_checks';
export const RETENTION_EVENT = 'wrp:retention-updated';
/** Days from the clear (then from each passed check) to the next check. */
export const RETENTION_INTERVALS = [3, 7, 21];
export const RETRY_DAYS = 2;
export const PASS_MARK = 60;
export const RETENTION_XP = 20;
/** Skill proficiency moved by a check (skill-ledger.ts reinforceSkill). */
export const PASS_PROFICIENCY = 3;
export const FAIL_PROFICIENCY = -5;
const MAX_KEPT = 30;

export interface RetentionResult {
  date: string;
  passed: boolean;
  score: number;
}

export interface RetentionCheck {
  id: string;
  gateId: string;
  title: string;
  /** The directive's sub-topics (its day labels). */
  topics: string[];
  rank: HunterRank;
  /** The Skill Ledger entry this knowledge lives in, if known. */
  skillId?: string;
  /** Index into RETENTION_INTERVALS of the check that is due next. */
  step: number;
  /** Local YYYY-MM-DD the next check is due. */
  dueDate: string;
  results: RetentionResult[];
  done?: boolean;
}

export const addDaysKey = (key: string, n: number): string => {
  const d = new Date(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10) + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The first check, RETENTION_INTERVALS[0] days after the clear. */
export function newRetentionCheck(
  gate: { id: string; title: string; rank: HunterRank; topics: string[] },
  today: string,
  skillId?: string
): RetentionCheck {
  return {
    id: `ret-${gate.id}`,
    gateId: gate.id,
    title: gate.title,
    topics: gate.topics.filter(Boolean).slice(0, 6),
    rank: gate.rank,
    skillId,
    step: 0,
    dueDate: addDaysKey(today, RETENTION_INTERVALS[0]),
    results: [],
  };
}

/** The check after a result: further out on a pass, sooner (same step) on a fail. */
export function applyRetentionResult(check: RetentionCheck, score: number, today: string): RetentionCheck {
  const passed = score >= PASS_MARK;
  const results = [...check.results, { date: today, passed, score }].slice(-10);
  if (!passed) return { ...check, results, dueDate: addDaysKey(today, RETRY_DAYS) };
  const step = check.step + 1;
  if (step >= RETENTION_INTERVALS.length) return { ...check, results, step, done: true };
  return { ...check, results, step, dueDate: addDaysKey(today, RETENTION_INTERVALS[step]) };
}

export const dueRetentionChecks = (list: RetentionCheck[], today: string): RetentionCheck[] =>
  list.filter((c) => !c.done && c.dueDate <= today).sort((a, b) => a.dueDate.localeCompare(b.dueDate));

// ---------------------------------------------------------------------------------------------
// Storage (synced)
// ---------------------------------------------------------------------------------------------

export function getRetentionChecks(): RetentionCheck[] {
  try {
    const v = JSON.parse(localStorage.getItem(RETENTION_KEY) || '[]');
    return Array.isArray(v) ? v.filter((c) => c && typeof c.id === 'string' && typeof c.dueDate === 'string') : [];
  } catch {
    return [];
  }
}

function saveRetentionChecks(list: RetentionCheck[]): void {
  // Open checks are always kept; finished ones only up to the cap (newest last).
  const open = list.filter((c) => !c.done);
  const done = list.filter((c) => c.done).slice(-Math.max(0, MAX_KEPT - open.length));
  try {
    localStorage.setItem(RETENTION_KEY, JSON.stringify([...done, ...open]));
  } catch {
    // ignore
  }
  requestSync();
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(RETENTION_EVENT));
}

/** Schedules the checks for a cleared directive (once per Gate). */
export function scheduleRetention(check: RetentionCheck): void {
  const list = getRetentionChecks();
  if (list.some((c) => c.gateId === check.gateId)) return;
  saveRetentionChecks([...list, check]);
}

export function recordRetentionResult(checkId: string, score: number, today: string): RetentionCheck | null {
  const list = getRetentionChecks();
  const check = list.find((c) => c.id === checkId);
  if (!check) return null;
  const next = applyRetentionResult(check, score, today);
  saveRetentionChecks(list.map((c) => (c.id === checkId ? next : c)));
  return next;
}
