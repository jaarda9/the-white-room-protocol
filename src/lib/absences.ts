/**
 * Declared Absences — the fair half of missed-day counting (storage.ts applyVitalsRegeneration).
 *
 * A Hunter may tell the System in ADVANCE that they will be away (travel, illness…). Declared days
 * never count toward the missed-quest streak, and api/push.ts stays silent on them. Declared before
 * the day begins it is legitimate; after the fact it would be an excuse — so a declaration can only
 * start tomorrow or later, and can only be withdrawn before it starts.
 *
 * Synced (synced-localstorage-keys.ts) so the server's tick sees the same declarations.
 */
import { scheduleSyncAfterGeneratedContentSave } from '@/lib/sync-manager';

// Local copy of storage.ts's getTodayKeyLocal — storage.ts imports this module, so importing
// back from it would be circular.
const getTodayKeyLocal = (d: Date = new Date()): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const ABSENCES_KEY = 'wrp_declared_absences';
export const ABSENCES_UPDATED_EVENT = 'wrp:absences-updated';

export const MAX_ABSENCE_DAYS = 7;
/** Declaring this far ahead is plenty; prevents parking a permanent "absence" far in the future. */
export const MAX_ABSENCE_LEAD_DAYS = 30;

export type AbsenceReason = 'travel' | 'illness' | 'injury' | 'family' | 'other';

export const ABSENCE_REASON_LABEL: Record<AbsenceReason, string> = {
  travel: 'Travel',
  illness: 'Illness / Recovery',
  injury: 'Injury',
  family: 'Family Matter',
  other: 'Other',
};

/** Reasons a Hunter can give for declaring themselves unfit TODAY (see declareUnfit). */
export type UnfitReason = 'illness' | 'injury';

/** Longest single "unfit for training" declaration. Longer than this is a medical matter. */
export const MAX_UNFIT_DAYS = 3;
/** Unfit days allowed in any rolling 30 days, so the same-day exception cannot become a habit. */
export const UNFIT_DAYS_PER_30 = 4;
/** Days after an unfit period during which training holds instead of progressing. */
export const RETURN_WEEK_DAYS = 7;

export interface DeclaredAbsence {
  id: string;
  /** Local YYYY-MM-DD, inclusive. */
  from: string;
  /** Local YYYY-MM-DD, inclusive. */
  to: string;
  reason: AbsenceReason;
  declaredAt: string;
  /** 'unfit' = declared the same day for illness or injury (declareUnfit); missing = planned. */
  kind?: 'planned' | 'unfit';
}

const addDays = (key: string, n: number): string => {
  const d = new Date(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10));
  d.setDate(d.getDate() + n);
  return getTodayKeyLocal(d);
};

export const getDeclaredAbsences = (): DeclaredAbsence[] => {
  try {
    const raw = localStorage.getItem(ABSENCES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const saveDeclaredAbsences = (list: DeclaredAbsence[]): void => {
  // Old, finished absences carry no information the streak logic still needs after a while.
  const cutoff = addDays(getTodayKeyLocal(), -MAX_ABSENCE_LEAD_DAYS);
  const kept = list.filter((a) => a.to >= cutoff).sort((a, b) => a.from.localeCompare(b.from));
  localStorage.setItem(ABSENCES_KEY, JSON.stringify(kept));
  window.dispatchEvent(new CustomEvent(ABSENCES_UPDATED_EVENT));
  scheduleSyncAfterGeneratedContentSave(); // the push tick reads declarations from the synced blob
};

export const isDeclaredAbsentOn = (dateKey: string, list: DeclaredAbsence[] = getDeclaredAbsences()): boolean =>
  list.some((a) => a.from <= dateKey && dateKey <= a.to);

/** Upcoming or ongoing declarations, soonest first. */
export const getActiveAbsences = (): DeclaredAbsence[] => {
  const today = getTodayKeyLocal();
  return getDeclaredAbsences().filter((a) => a.to >= today);
};

export const declareAbsence = (from: string, days: number, reason: AbsenceReason): DeclaredAbsence => {
  const today = getTodayKeyLocal();
  const tomorrow = addDays(today, 1);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || from < tomorrow) {
    throw new Error('An absence must be declared in advance — it can start tomorrow at the earliest.');
  }
  if (from > addDays(today, MAX_ABSENCE_LEAD_DAYS)) {
    throw new Error(`An absence can be declared at most ${MAX_ABSENCE_LEAD_DAYS} days ahead.`);
  }
  const length = Math.max(1, Math.min(MAX_ABSENCE_DAYS, Math.floor(days)));
  const to = addDays(from, length - 1);

  const list = getDeclaredAbsences();
  if (list.some((a) => a.from <= to && from <= a.to)) {
    throw new Error('This period overlaps an absence already declared.');
  }

  const absence: DeclaredAbsence = {
    id: `abs-${Date.now()}`,
    from,
    to,
    reason,
    declaredAt: new Date().toISOString(),
  };
  saveDeclaredAbsences([...list, absence]);
  return absence;
};

/** Only before it begins — once the absence has started, it stands. */
export const withdrawAbsence = (id: string): void => {
  const today = getTodayKeyLocal();
  const list = getDeclaredAbsences();
  const target = list.find((a) => a.id === id);
  if (!target) return;
  if (target.from <= today) throw new Error('An absence already in effect cannot be withdrawn.');
  saveDeclaredAbsences(list.filter((a) => a.id !== id));
};

const daysInclusive = (from: string, to: string): number => {
  let n = 0;
  for (let k = from; k <= to && n < 400; k = addDays(k, 1)) n++;
  return n;
};

/** Unfit days already used in the 30 days ending today (counting only days up to today). */
export const unfitDaysUsed = (list: DeclaredAbsence[] = getDeclaredAbsences(), today = getTodayKeyLocal()): number => {
  const windowStart = addDays(today, -29);
  return list
    .filter((a) => a.kind === 'unfit')
    .reduce((sum, a) => {
      const from = a.from > windowStart ? a.from : windowStart;
      const to = a.to < today ? a.to : today;
      return from <= to ? sum + daysInclusive(from, to) : sum;
    }, 0);
};

/** Unfit days the Hunter could still declare starting today. */
export const unfitDaysAvailable = (list: DeclaredAbsence[] = getDeclaredAbsences(), today = getTodayKeyLocal()): number =>
  Math.max(0, Math.min(MAX_UNFIT_DAYS, UNFIT_DAYS_PER_30 - unfitDaysUsed(list, today)));

/**
 * "Unfit for training" (sick call): the one declaration allowed to start TODAY, because illness
 * and injury do not announce themselves in advance. Declared days never count as failures, the
 * physical directive becomes optional (rank-load.ts), and physical Penalty tasks are waived (the
 * caller runs waivePhysicalPenaltyTasks: penalty-system.ts depends on storage.ts, which depends
 * on this file).
 */
export const declareUnfit = (days: number, reason: UnfitReason): DeclaredAbsence => {
  const today = getTodayKeyLocal();
  const list = getDeclaredAbsences();
  const length = Math.max(1, Math.min(MAX_UNFIT_DAYS, Math.floor(days)));
  const to = addDays(today, length - 1);
  if (list.some((a) => a.from <= to && today <= a.to)) {
    throw new Error('These days overlap an absence already declared.');
  }
  const available = unfitDaysAvailable(list, today);
  if (length > available) {
    throw new Error(
      available === 0
        ? `The limit of ${UNFIT_DAYS_PER_30} unfit days in 30 is reached. If you are still unwell, see a doctor.`
        : `Only ${available} unfit day${available === 1 ? '' : 's'} left in this 30-day window.`
    );
  }
  const absence: DeclaredAbsence = {
    id: `unfit-${Date.now()}`,
    from: today,
    to,
    reason: reason === 'injury' ? 'injury' : 'illness',
    declaredAt: new Date().toISOString(),
    kind: 'unfit',
  };
  saveDeclaredAbsences([...list, absence]);
  return absence;
};

/** Recovered early: an unfit declaration ends today, and the days after it are given back. */
export const endUnfitEarly = (id: string): void => {
  const today = getTodayKeyLocal();
  const list = getDeclaredAbsences();
  const target = list.find((a) => a.id === id && a.kind === 'unfit');
  if (!target || target.to <= today) return;
  saveDeclaredAbsences(list.map((a) => (a.id === id ? { ...a, to: today } : a)));
};

export const isUnfitOn = (dateKey: string, list: DeclaredAbsence[] = getDeclaredAbsences()): boolean =>
  list.some((a) => a.kind === 'unfit' && a.from <= dateKey && dateKey <= a.to);

/**
 * Return-to-training week: for RETURN_WEEK_DAYS after an unfit period, training holds at the last
 * level instead of progressing (overload.ts), the standard way back from illness or injury.
 */
export const isReturnWeek = (dateKey: string, list: DeclaredAbsence[] = getDeclaredAbsences()): boolean =>
  !isUnfitOn(dateKey, list) &&
  list.some((a) => a.kind === 'unfit' && a.to < dateKey && dateKey <= addDays(a.to, RETURN_WEEK_DAYS));

export const getTomorrowKey =(): string => addDays(getTodayKeyLocal(), 1);
export const getAbsenceEndKey = (from: string, days: number): string =>
  addDays(from, Math.max(1, Math.min(MAX_ABSENCE_DAYS, Math.floor(days))) - 1);
