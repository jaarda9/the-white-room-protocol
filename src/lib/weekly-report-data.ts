/**
 * Gathers one week of the Hunter's own records for the Weekly Report (weekly-report.ts).
 * Read-only: nothing here writes.
 */
import { getDayOutcomes } from '@/lib/day-outcomes';
import { getUserProfile } from '@/lib/storage';
import { getCheckIns } from '@/lib/readiness';
import { getMorningBrief } from '@/lib/morning-brief';
import { getTrainingProgram } from '@/lib/training-architect';
import { getGates } from '@/lib/gates';
import { gateScheduleStatus } from '@/lib/mission-plan';
import { getDrillLog, THINKING_TRAPS } from '@/lib/mental-skills';
import { getRetentionChecks } from '@/lib/retention';
import { addDaysKey } from '@/lib/retention';
import { buildWeeklyReport, type WeekInputs, type WeeklyReport } from '@/lib/weekly-report';

const PHYSICAL_LOGS_KEY = 'whiteroom_physical_quest_logs';

/** Days of this week the Hunter has had an account, counting the day they joined (7 = all). */
function daysSinceJoined(monday: string): number {
  const created = new Date(getUserProfile().createdAt || 0);
  if (Number.isNaN(created.getTime())) return 7;
  const mon = new Date(+monday.slice(0, 4), +monday.slice(5, 7) - 1, +monday.slice(8, 10));
  const joined = new Date(created.getFullYear(), created.getMonth(), created.getDate());
  if (joined <= mon) return 7;
  return Math.max(1, 7 - Math.round((joined.getTime() - mon.getTime()) / 86_400_000));
}

/** Dates with real training logged (a set with reps, or minutes of cardio / mobility). */
function trainingDates(): string[] {
  try {
    const all = JSON.parse(localStorage.getItem(PHYSICAL_LOGS_KEY) || '{}') || {};
    const out: string[] = [];
    for (const entry of Object.values(all) as Array<{ date?: string; rows?: any[] }>) {
      if (typeof entry?.date !== 'string' || !Array.isArray(entry.rows)) continue;
      const trained = entry.rows.some(
        (r) => r?.completed || (Array.isArray(r?.sets) && r.sets.some((s: any) => parseFloat(s?.reps) > 0)) || parseFloat(r?.timeMinutes) > 0
      );
      if (trained) out.push(entry.date);
    }
    return out;
  } catch {
    return [];
  }
}

export function gatherWeek(weekIn: { monday: string; sunday: string; daysElapsed: number }): WeeklyReport {
  // A Hunter who joined mid-week is judged only on the days since they joined.
  const week = { ...weekIn, activeDays: daysSinceJoined(weekIn.monday) };
  const program = getTrainingProgram();
  const latest = program?.results[program.results.length - 1];
  const dates = Array.from({ length: 7 }, (_, i) => addDaysKey(week.monday, i));

  const inputs: WeekInputs = {
    ...week,
    outcomes: getDayOutcomes(),
    checkIns: getCheckIns(),
    briefs: dates.map((d) => getMorningBrief(d)).filter((b): b is NonNullable<typeof b> => Boolean(b)),
    trainingDates: trainingDates(),
    benchmarks: (program?.benchmarks || []).map((b) => ({ name: b.name, unit: b.unit, better: b.better, latest: latest?.values[b.id], target: b.target })),
    gates: getGates()
      .filter((g) => g.origin !== 'theia-chain' && g.status === 'active')
      .map((g) => {
        const s = gateScheduleStatus(g);
        return s ? { title: g.title, state: s.state, delta: s.delta } : null;
      })
      .filter((g): g is NonNullable<typeof g> => Boolean(g)),
    drills: getDrillLog().map((d) => ({
      date: d.date,
      kind: d.kind,
      stressBefore: d.stressBefore,
      stressAfter: d.stressAfter,
      decision: d.decision,
      trapName: d.reframe ? THINKING_TRAPS.find((t) => t.id === d.reframe!.trapId)?.name : undefined,
    })),
    retention: getRetentionChecks().flatMap((c) => c.results.map((r) => ({ date: r.date, passed: r.passed }))),
  };
  return buildWeeklyReport(inputs);
}
