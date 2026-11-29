import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Brain, ClipboardCheck, Dumbbell, Flag, Moon, Target } from 'lucide-react';
import { systemSound } from '@/lib/system-sound';
import { weekOf, type WeeklyReport as Report } from '@/lib/weekly-report';
import { gatherWeek } from '@/lib/weekly-report-data';
import { getWeeklyAnalysis } from '@/lib/theia-companion';

const shell = 'relative bg-[#0a1b2e]/90 border-2 border-white/40 rounded-[4px] p-4 sm:p-5 text-white shadow-[0_0_24px_rgba(0,0,0,0.8)] anime-dropdown';
const head = 'flex items-center gap-1.5 text-[10px] font-bold tracking-[0.2em] text-[#9fd3ff] mb-2';
const fmt = (key: string) => new Date(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

function Stat({ label, value, tone = 'text-white' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="p-2 border border-white/15 bg-black/30 rounded-[2px] text-center">
      <div className={`text-base font-bold ${tone}`}>{value}</div>
      <div className="text-[9px] text-white/45 tracking-widest uppercase">{label}</div>
    </div>
  );
}

const DRILL_NAMES: Record<string, string> = { breathing: 'breathing', reframe: 'thought check', rehearsal: 'rehearsal', decision: 'decision' };

/**
 * /weekly-report: the week's After-Action Review (weekly-report.ts). This week so far, or last
 * week in full, with THEIA's weekly analysis when it has run for that week.
 */
export default function WeeklyReport() {
  const navigate = useNavigate();
  const [which, setWhich] = useState<'this' | 'last'>(() => (new Date().getDay() === 1 ? 'last' : 'this'));

  const report: Report = useMemo(() => {
    const now = new Date();
    const anchor = which === 'this' ? now : new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
    return gatherWeek(weekOf(anchor, now));
  }, [which]);
  const analysis = getWeeklyAnalysis();
  const theia = analysis && analysis.week === report.monday && !analysis.skipped ? analysis : null;

  const r = report;
  const judged = r.days.cleared + r.days.missed + r.days.excused;

  return (
    <div className="min-h-screen pt-6 pb-36 sm:pb-40 bg-[#071322] text-[#e5ecf4] flex flex-col system-blueprint-bg font-mono">
      <main className="max-w-2xl mx-auto w-full px-4 py-8 flex-1 space-y-4">
        <div className="flex items-center justify-between">
          <button
            onClick={() => {
              systemSound.playClick();
              navigate('/');
            }}
            className="flex items-center gap-2 px-3 py-1.5 border border-white/50 bg-[#061426]/80 text-[#9fd3ff] text-xs hover:bg-white/10 transition-all"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>[ STATUS ]</span>
          </button>
          <div className="flex gap-1">
            {(['this', 'last'] as const).map((w) => (
              <button
                key={w}
                onClick={() => {
                  systemSound.playClick();
                  setWhich(w);
                }}
                className={`px-2 py-1 text-[10px] border rounded-[2px] ${which === w ? 'border-cyan-300 bg-cyan-900/40 text-white' : 'border-white/25 text-white/55 hover:text-white'}`}
              >
                {w === 'this' ? 'THIS WEEK' : 'LAST WEEK'}
              </button>
            ))}
          </div>
        </div>

        <div className={`${shell} text-center`}>
          <h2 className="text-lg sm:text-xl font-bold tracking-[0.2em] anime-glow-text flex items-center justify-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-cyan-300" /> WEEKLY REPORT
          </h2>
          <p className="text-[11px] text-white/55 mt-1">
            {fmt(r.monday)} – {fmt(r.sunday)}
            {r.daysElapsed < 7 ? ` · day ${r.daysElapsed} of 7, so far` : ''}
          </p>
        </div>

        {/* SUSTAIN / IMPROVE: the After-Action Review of the week */}
        <div className={shell}>
          <div className={head}>
            <Flag className="w-3.5 h-3.5" /> AFTER-ACTION REVIEW
          </div>
          {r.sustain.length === 0 && r.improve.length === 0 ? (
            <p className="text-[11px] text-white/50">Not enough recorded yet. Check in, write the brief, and log your training; the review fills itself.</p>
          ) : (
            <div className="space-y-1.5 text-[11px]">
              {r.sustain.map((l) => (
                <div key={l}>
                  <span className="text-emerald-300 font-bold">SUSTAIN · </span>
                  <span className="text-white/85">{l}</span>
                </div>
              ))}
              {r.improve.map((l) => (
                <div key={l}>
                  <span className="text-amber-300 font-bold">IMPROVE · </span>
                  <span className="text-white/85">{l}</span>
                </div>
              ))}
            </div>
          )}
          {theia && (
            <div className="mt-3 pt-3 border-t border-white/10 text-[11px] space-y-1">
              <div className="text-[10px] text-cyan-300/80 tracking-widest">THEIA&apos;S ANALYSIS</div>
              {theia.patterns.map((p) => (
                <div key={p} className="text-white/80">• {p}</div>
              ))}
              <div className="text-white">
                <span className="text-rose-300 font-bold">ORDER · </span>
                {theia.order}
              </div>
            </div>
          )}
        </div>

        <div className={shell}>
          <div className={head}>
            <Target className="w-3.5 h-3.5" /> DAILY QUEST
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Stat label="cleared" value={String(r.days.cleared)} tone="text-emerald-300" />
            <Stat label="missed" value={String(r.days.missed)} tone={r.days.missed ? 'text-rose-300' : 'text-white'} />
            <Stat label="excused" value={String(r.days.excused)} />
          </div>
          {judged === 0 && <p className="text-[10px] text-white/40 mt-2">Days are judged at each day&apos;s reset; today shows up tomorrow.</p>}
          <div className="grid grid-cols-2 gap-2 mt-2">
            <Stat label="morning briefs" value={String(r.brief.days)} />
            <Stat label="priorities done" value={r.brief.planned ? `${r.brief.done}/${r.brief.planned}` : '—'} />
          </div>
        </div>

        <div className={shell}>
          <div className={head}>
            <Moon className="w-3.5 h-3.5" /> SLEEP & READINESS
          </div>
          <div className="grid grid-cols-4 gap-2">
            <Stat label="avg sleep" value={r.sleep.avg !== null ? `${r.sleep.avg} h` : '—'} tone={r.sleep.avg !== null && r.sleep.avg < 7 ? 'text-amber-300' : 'text-white'} />
            <Stat label="green" value={String(r.sleep.green)} tone="text-emerald-300" />
            <Stat label="amber" value={String(r.sleep.amber)} tone="text-amber-300" />
            <Stat label="red" value={String(r.sleep.red)} tone="text-rose-300" />
          </div>
        </div>

        <div className={shell}>
          <div className={head}>
            <Dumbbell className="w-3.5 h-3.5" /> TRAINING
          </div>
          <Stat label="sessions logged" value={String(r.training.sessions)} />
          {r.benchmarks.length > 0 && (
            <div className="mt-2 space-y-1 text-[11px]">
              {r.benchmarks.map((b) => (
                <div key={b.name} className="flex justify-between gap-2">
                  <span className="text-white/80">{b.name}</span>
                  <span className="text-white/55 shrink-0">
                    {b.latest !== undefined ? `${b.latest} ${b.unit}` : 'not tested'}
                    {b.target !== undefined && (b.met ? <span className="text-emerald-300"> · MET</span> : b.gap !== undefined ? <span className="text-amber-200"> · {b.gap} to go</span> : <span> · target {b.target}</span>)}
                  </span>
                </div>
              ))}
            </div>
          )}
          {r.gates.length > 0 && (
            <div className="mt-2 pt-2 border-t border-white/10 space-y-1 text-[11px]">
              {r.gates.map((g) => (
                <div key={g.title} className="flex justify-between gap-2">
                  <span className="text-white/80 truncate">{g.title}</span>
                  <span className={`shrink-0 ${g.state === 'behind' ? 'text-amber-300' : 'text-emerald-300'}`}>
                    {g.state === 'behind' ? `BEHIND ${-g.delta}` : g.state === 'ahead' ? `AHEAD ${g.delta}` : 'ON SCHEDULE'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={shell}>
          <div className={head}>
            <Brain className="w-3.5 h-3.5" /> MIND
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Stat label="drills" value={String(r.drills.total)} />
            <Stat label="decisions" value={r.drills.decisionAccuracy !== null ? `${r.drills.decisionAccuracy}%` : '—'} />
            <Stat label="retention" value={r.retention.passed + r.retention.failed ? `${r.retention.passed}/${r.retention.passed + r.retention.failed}` : '—'} />
          </div>
          {r.drills.total > 0 && (
            <p className="text-[10px] text-white/50 mt-2">
              {Object.entries(r.drills.byKind)
                .map(([k, n]) => `${n} ${DRILL_NAMES[k] || k}`)
                .join(' · ')}
              {r.drills.stressDrop !== null ? ` · stress ${r.drills.stressDrop >= 0 ? '−' : '+'}${Math.abs(r.drills.stressDrop)} after breathing` : ''}
              {r.drills.topTrap ? ` · most common trap: ${r.drills.topTrap}` : ''}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
