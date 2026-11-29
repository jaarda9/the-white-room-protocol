/**
 * Weekly Report: the After-Action Review of a whole week. Everything the System already records
 * (day outcomes, sleep and readiness, the Morning Brief, training logged, benchmarks against
 * targets, Gates against their phase lines, mental drills, retention checks) in one place, with
 * SUSTAIN / IMPROVE lines written by fixed rules, so the report never depends on the AI. THEIA's
 * weekly analysis (theia-companion.ts) reads the same numbers and adds its own patterns.
 *
 * Pure: the builder takes plain data (gathered by weekly-report-data.ts). Tested in
 * tests/weekly-report.test.ts.
 */

export interface WeekInputs {
  monday: string;
  sunday: string;
  /** Days of the week that have already started (1-7): the current week is partial. */
  daysElapsed: number;
  /** Days of this week the Hunter has had an account (default 7): a mid-week joiner is not nagged. */
  activeDays?: number;
  outcomes: Array<{ date: string; outcome: 'cleared' | 'missed' | 'excused' }>;
  checkIns: Array<{ date: string; sleepHours: number; level: 'green' | 'amber' | 'red' }>;
  briefs: Array<{ date: string; priorities: Array<{ done?: boolean }> }>;
  /** Dates with training logged. */
  trainingDates: string[];
  benchmarks: Array<{ name: string; unit: string; better: 'higher' | 'lower'; latest?: number; target?: number }>;
  gates: Array<{ title: string; state: 'ahead' | 'on-track' | 'behind'; delta: number }>;
  drills: Array<{
    date: string;
    kind: string;
    stressBefore?: number;
    stressAfter?: number;
    decision?: { correct: number; total: number };
    trapName?: string;
  }>;
  retention: Array<{ date: string; passed: boolean }>;
}

export interface WeeklyReport {
  monday: string;
  sunday: string;
  daysElapsed: number;
  days: { cleared: number; missed: number; excused: number };
  sleep: { nights: number; avg: number | null; green: number; amber: number; red: number };
  brief: { days: number; planned: number; done: number };
  training: { sessions: number };
  benchmarks: Array<{ name: string; unit: string; latest?: number; target?: number; gap?: number; met?: boolean }>;
  gates: WeekInputs['gates'];
  drills: { total: number; byKind: Record<string, number>; decisionAccuracy: number | null; stressDrop: number | null; topTrap: string | null };
  retention: { passed: number; failed: number };
  sustain: string[];
  improve: string[];
}

const inWeek = (date: string, i: Pick<WeekInputs, 'monday' | 'sunday'>) => date >= i.monday && date <= i.sunday;
const round1 = (n: number) => Math.round(n * 10) / 10;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function buildWeeklyReport(i: WeekInputs): WeeklyReport {
  const outcomes = i.outcomes.filter((o) => inWeek(o.date, i));
  const days = {
    cleared: outcomes.filter((o) => o.outcome === 'cleared').length,
    missed: outcomes.filter((o) => o.outcome === 'missed').length,
    excused: outcomes.filter((o) => o.outcome === 'excused').length,
  };

  const nights = i.checkIns.filter((c) => inWeek(c.date, i));
  const sleep = {
    nights: nights.length,
    avg: nights.length ? round1(nights.reduce((s, c) => s + c.sleepHours, 0) / nights.length) : null,
    green: nights.filter((c) => c.level === 'green').length,
    amber: nights.filter((c) => c.level === 'amber').length,
    red: nights.filter((c) => c.level === 'red').length,
  };

  const briefs = i.briefs.filter((b) => inWeek(b.date, i));
  const brief = {
    days: briefs.length,
    planned: briefs.reduce((s, b) => s + b.priorities.length, 0),
    done: briefs.reduce((s, b) => s + b.priorities.filter((p) => p.done).length, 0),
  };

  const training = { sessions: new Set(i.trainingDates.filter((d) => inWeek(d, i))).size };

  const benchmarks = i.benchmarks.map((b) => {
    if (b.latest === undefined || b.target === undefined) return { name: b.name, unit: b.unit, latest: b.latest, target: b.target };
    const gap = round1(b.better === 'higher' ? b.target - b.latest : b.latest - b.target);
    return { name: b.name, unit: b.unit, latest: b.latest, target: b.target, gap: Math.max(0, gap), met: gap <= 0 };
  });

  const drillsWeek = i.drills.filter((d) => inWeek(d.date, i));
  const byKind: Record<string, number> = {};
  for (const d of drillsWeek) byKind[d.kind] = (byKind[d.kind] || 0) + 1;
  const decisions = drillsWeek.filter((d) => d.decision && d.decision.total > 0);
  const decisionAccuracy = decisions.length
    ? Math.round((decisions.reduce((s, d) => s + d.decision!.correct, 0) / decisions.reduce((s, d) => s + d.decision!.total, 0)) * 100)
    : null;
  const breaths = drillsWeek.filter((d) => Number.isFinite(d.stressBefore) && Number.isFinite(d.stressAfter));
  const stressDrop = breaths.length ? round1(breaths.reduce((s, d) => s + (d.stressBefore! - d.stressAfter!), 0) / breaths.length) : null;
  const trapCounts = new Map<string, number>();
  for (const d of drillsWeek) if (d.trapName) trapCounts.set(d.trapName, (trapCounts.get(d.trapName) || 0) + 1);
  const topTrap = [...trapCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;

  const retentionWeek = i.retention.filter((r) => inWeek(r.date, i));
  const retention = { passed: retentionWeek.filter((r) => r.passed).length, failed: retentionWeek.filter((r) => !r.passed).length };

  // --- SUSTAIN / IMPROVE, by fixed rules (at most 3 each, most important first) ---------------
  // Each line carries a priority (lower = more important); only the top 3 of each are kept.
  const sustainP: Array<[number, string]> = [];
  const improveP: Array<[number, string]> = [];
  const sustain = { push: (text: string, p = 5) => sustainP.push([p, text]) };
  const improve = { push: (text: string, p = 5) => improveP.push([p, text]) };
  const activeDays = Math.min(i.daysElapsed, i.activeDays ?? 7);
  const enoughDays = activeDays >= 3;

  if (days.missed >= 2) improve.push(`${plural(days.missed, 'day')} missed: put the hardest directive first in each Morning Brief.`, 1);
  else if (days.cleared >= 4 && days.missed === 0) sustain.push(`${plural(days.cleared, 'day')} cleared, none missed.`, 1);

  const behind = i.gates.filter((g) => g.state === 'behind').sort((a, b) => a.delta - b.delta)[0];
  if (behind) improve.push(`"${behind.title}" is behind by ${plural(-behind.delta, 'Wave')}: switch to its Alternate plan.`, 2);
  else if (i.gates.length > 0) sustain.push(`Every Gate on or ahead of schedule.`, 4);

  if (sleep.nights >= 3 && sleep.avg !== null) {
    if (sleep.avg < 7) improve.push(`Sleep averaged ${sleep.avg} h: aim for 7+. Fix the lights-out time first.`, 3);
    else sustain.push(`Sleep averaged ${sleep.avg} h.`, 2);
  }
  if (sleep.red >= 2) improve.push(`${sleep.red} RED readiness days: recovery is part of the plan, but find the cause.`, 4);

  const met = benchmarks.filter((b) => b.met);
  const gaps = benchmarks.filter((b) => b.met === false).sort((a, b) => (b.gap || 0) - (a.gap || 0));
  if (met.length) sustain.push(`Target met: ${met.map((b) => b.name).join(', ')}.`, 2);
  if (gaps.length) improve.push(`Furthest from target: ${gaps[0].name} (${gaps[0].gap} ${gaps[0].unit} to go).`, 4);

  if (training.sessions >= 3) sustain.push(`${training.sessions} training sessions logged.`, 3);
  else if (enoughDays && training.sessions === 0) improve.push('No training logged this week: log every session, even a short one.', 3);

  if (brief.planned >= 3) {
    const ratio = brief.done / brief.planned;
    if (ratio >= 0.8) sustain.push(`${brief.done} of ${brief.planned} Morning Brief priorities done.`, 3);
    else if (ratio < 0.6) improve.push(`${brief.done} of ${brief.planned} priorities done: plan fewer, and finish them.`, 5);
  } else if (enoughDays && brief.days < Math.min(3, activeDays)) {
    improve.push(`Morning Brief written on ${plural(brief.days, 'day')}: write it before anything else.`, 6);
  }

  if (decisionAccuracy !== null && decisionAccuracy >= 80) sustain.push(`Decision drills: ${decisionAccuracy}% correct.`, 5);
  if (topTrap) improve.push(`Most common thinking trap: ${topTrap}. Have its challenge question ready.`, 6);
  if (retention.failed > retention.passed && retention.failed > 0) improve.push('More retention checks failed than passed: review before each check.', 6);
  if (enoughDays && drillsWeek.length === 0) improve.push('No mental skills drill this week: two minutes of tactical breathing counts.', 7);

  const top = (list: Array<[number, string]>) => list.sort((a, b) => a[0] - b[0]).slice(0, 3).map(([, t]) => t);

  return {
    monday: i.monday,
    sunday: i.sunday,
    daysElapsed: i.daysElapsed,
    days,
    sleep,
    brief,
    training,
    benchmarks,
    gates: i.gates,
    drills: { total: drillsWeek.length, byKind, decisionAccuracy, stressDrop, topTrap },
    retention,
    sustain: top(sustainP),
    improve: top(improveP),
  };
}

/** The report as plain lines, for THEIA's weekly analysis prompt. */
export function describeWeeklyReport(r: WeeklyReport): string {
  const lines = [
    `Days: ${r.days.cleared} cleared, ${r.days.missed} missed, ${r.days.excused} excused.`,
    r.sleep.nights ? `Sleep: ${r.sleep.nights} nights logged, average ${r.sleep.avg} h; readiness ${r.sleep.green} green, ${r.sleep.amber} amber, ${r.sleep.red} red.` : 'Sleep: not logged.',
    r.brief.days ? `Morning Brief: ${r.brief.days} days, ${r.brief.done}/${r.brief.planned} priorities done.` : 'Morning Brief: not written.',
    `Training sessions logged: ${r.training.sessions}.`,
    ...r.benchmarks
      .filter((b) => b.target !== undefined)
      .map((b) => `Benchmark ${b.name}: latest ${b.latest ?? 'none'} ${b.unit}, target ${b.target} ${b.unit}${b.met ? ' (met)' : b.gap !== undefined ? ` (${b.gap} to go)` : ''}.`),
    ...r.gates.map((g) => `Gate "${g.title}": ${g.state}${g.delta ? ` (${g.delta > 0 ? '+' : ''}${g.delta} Waves)` : ''}.`),
    `Mental drills: ${r.drills.total}${r.drills.decisionAccuracy !== null ? `, decision accuracy ${r.drills.decisionAccuracy}%` : ''}${r.drills.topTrap ? `, most common trap ${r.drills.topTrap}` : ''}.`,
  ];
  return lines.join('\n');
}

/** Monday and Sunday (YYYY-MM-DD) of the week containing `d`, plus days elapsed so far. */
export function weekOf(d: Date, now: Date = d): { monday: string; sunday: string; daysElapsed: number } {
  const ymd = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const offset = (d.getDay() + 6) % 7;
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const elapsed = Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - monday.getTime()) / 86_400_000) + 1;
  return { monday: ymd(monday), sunday: ymd(sunday), daysElapsed: Math.max(0, Math.min(7, elapsed)) };
}
