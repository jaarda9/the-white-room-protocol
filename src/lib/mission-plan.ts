/**
 * Mission planning for Gates, after the military planning cycle:
 *   - Intent: WHY the mission matters and what done looks like, so the plan can change without
 *     losing the point (the Boss Condition is the end state; the intent is the purpose).
 *   - Phase lines: each Wave gets a date, planned backwards from the deadline, so "behind
 *     schedule" is visible weeks before the deadline instead of on it.
 *   - Risks: what could stop the mission, each with a mitigation decided in advance.
 *   - PACE: Primary, Alternate, Contingency, Emergency: four ways to keep moving, from the plan
 *     to the bare minimum that still counts, so a bad week degrades the plan instead of ending it.
 *   - After-Action Review when the Gate is cleared or breached, and a re-plan after a breach.
 *
 * Pure: types and calculations only (tested in tests/mission-plan.test.ts). Saving lives in
 * gates.ts next to the rest of the Gate storage.
 */

export interface MissionRisk {
  risk: string;
  mitigation: string;
}

export interface PacePlan {
  /** The plan as written. */
  primary: string;
  /** If the primary fails: a different way to the same result. */
  alternate: string;
  /** If both fail: a reduced version that still moves the mission. */
  contingency: string;
  /** The bare minimum on the worst day, so the chain is never fully broken. */
  emergency: string;
}

export interface MissionPlan {
  intent: string;
  risks: MissionRisk[];
  pace: PacePlan;
  updatedAt: string;
}

export interface GateAAR {
  outcome: 'cleared' | 'breached';
  date: string;
  sustain: string;
  gapCause: string;
  improve: string;
}

export const PLAN_LIMITS = { intent: 240, risk: 120, mitigation: 160, pace: 160, aar: 300 } as const;
export const MAX_RISKS = 3;
export const PLAN_XP = 20;
export const AAR_XP = 20;
/** Furthest a breached Gate can be re-planned. */
export const MAX_REPLAN_DAYS = 365;

const clean = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Cleans a draft plan; an error when it is not a real plan yet (intent + primary + emergency). */
export function validateMissionPlan(draft: {
  intent: string;
  risks: MissionRisk[];
  pace: PacePlan;
}): { plan: MissionPlan } | { error: string } {
  const intent = clean(draft.intent, PLAN_LIMITS.intent);
  if (intent.length < 8) return { error: 'Write the intent: why this mission matters, in one or two sentences.' };
  const pace: PacePlan = {
    primary: clean(draft.pace?.primary, PLAN_LIMITS.pace),
    alternate: clean(draft.pace?.alternate, PLAN_LIMITS.pace),
    contingency: clean(draft.pace?.contingency, PLAN_LIMITS.pace),
    emergency: clean(draft.pace?.emergency, PLAN_LIMITS.pace),
  };
  if (!pace.primary) return { error: 'Write the Primary plan: how you normally move this forward.' };
  if (!pace.emergency) return { error: 'Write the Emergency plan: the bare minimum that still counts on your worst day.' };
  const risks = (draft.risks || [])
    .map((r) => ({ risk: clean(r?.risk, PLAN_LIMITS.risk), mitigation: clean(r?.mitigation, PLAN_LIMITS.mitigation) }))
    .filter((r) => r.risk)
    .slice(0, MAX_RISKS);
  if (risks.some((r) => !r.mitigation)) return { error: 'Every risk needs a mitigation: what you will do when it happens.' };
  return { plan: { intent, risks, pace, updatedAt: new Date().toISOString() } };
}

export function validateAAR(outcome: GateAAR['outcome'], date: string, draft: { sustain: string; gapCause: string; improve: string }): { aar: GateAAR } | { error: string } {
  const sustain = clean(draft.sustain, PLAN_LIMITS.aar);
  const gapCause = clean(draft.gapCause, PLAN_LIMITS.aar);
  const improve = clean(draft.improve, PLAN_LIMITS.aar);
  if (!sustain || !gapCause || !improve) return { error: 'All three lines: what to sustain, the gap and its cause, what to improve.' };
  return { aar: { outcome, date, sustain, gapCause, improve } };
}

const DAY = 86_400_000;

/**
 * Phase lines: the date each Wave should be done by, spacing the Waves evenly from the Gate's
 * creation to its deadline (the last Wave's line is the deadline itself).
 */
export function phaseLines(createdAt: string, targetDate: string, waveCount: number): Date[] {
  const start = new Date(createdAt).getTime();
  const end = new Date(targetDate).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || waveCount <= 0) return [];
  const span = end - start;
  return Array.from({ length: waveCount }, (_, i) => new Date(start + (span * (i + 1)) / waveCount));
}

export interface ScheduleStatus {
  /** Waves that should be done by now. */
  expected: number;
  done: number;
  /** done - expected: negative = behind. */
  delta: number;
  state: 'ahead' | 'on-track' | 'behind';
  /** The next phase line still ahead, if any. */
  nextLine?: Date;
}

export function scheduleStatus(createdAt: string, targetDate: string, wavesDone: boolean[], now = Date.now()): ScheduleStatus | null {
  const lines = phaseLines(createdAt, targetDate, wavesDone.length);
  if (lines.length === 0) return null;
  const expected = lines.filter((d) => d.getTime() <= now).length;
  const done = wavesDone.filter(Boolean).length;
  const delta = done - expected;
  const nextLine = lines.find((d, i) => d.getTime() > now && !wavesDone[i]);
  return { expected, done, delta, state: delta > 0 ? 'ahead' : delta < 0 ? 'behind' : 'on-track', nextLine };
}

/**
 * Phase line per Wave index for a Gate (null for Waves before the plan's start). After a re-plan,
 * the Waves still open at that moment are spread from the re-plan date to the new deadline;
 * otherwise every Wave is spread from creation.
 */
export function gatePhaseLines(gate: {
  createdAt: string;
  targetDate: string;
  milestones: Array<{ completed: boolean }>;
  replannedAt?: string;
  wavesDoneAtReplan?: number;
}): Array<Date | null> {
  const offset = gate.replannedAt ? Math.min(gate.milestones.length, gate.wavesDoneAtReplan || 0) : 0;
  const lines = phaseLines(gate.replannedAt || gate.createdAt, gate.targetDate, gate.milestones.length - offset);
  return gate.milestones.map((_, i) => (i < offset ? null : lines[i - offset] || null));
}

/** Schedule status for a Gate, re-plan aware (see gatePhaseLines). */
export function gateScheduleStatus(
  gate: Parameters<typeof gatePhaseLines>[0],
  now = Date.now()
): ScheduleStatus | null {
  const offset = gate.replannedAt ? Math.min(gate.milestones.length, gate.wavesDoneAtReplan || 0) : 0;
  return scheduleStatus(gate.replannedAt || gate.createdAt, gate.targetDate, gate.milestones.slice(offset).map((m) => m.completed), now);
}

/** A new deadline for a breached Gate: after today, at most MAX_REPLAN_DAYS away. */
export function validateReplanDate(dateKey: string, now = Date.now()): { target: Date } | { error: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return { error: 'Pick a new deadline.' };
  const [y, m, d] = dateKey.split('-').map(Number);
  // End of that local day, like the original deadline counting "today included".
  const target = new Date(y, m - 1, d, 23, 59, 0);
  if (target.getTime() <= now) return { error: 'The new deadline must be after today.' };
  if (target.getTime() - now > MAX_REPLAN_DAYS * DAY) return { error: `At most ${MAX_REPLAN_DAYS} days out.` };
  return { target };
}
