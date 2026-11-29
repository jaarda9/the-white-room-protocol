import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Brain, Eye, Timer, Wind } from 'lucide-react';
import { buildDrill, DECISION_SECONDS, scoreDrill, type DrillQuestion, type DrillResult } from '@/lib/decision-drills';
import { toast } from 'sonner';
import { systemSound } from '@/lib/system-sound';
import { addXP, getTodayKeyLocal, getUserProfile, saveUserProfile } from '@/lib/storage';
import { getMorningBrief } from '@/lib/morning-brief';
import {
  BREATH_PHASES,
  BOX_SECONDS,
  DEFAULT_ROUNDS,
  DRILL_XP,
  MENTAL_SKILLS_EVENT,
  REFRAME_LIMITS,
  REHEARSAL_STEPS,
  THINKING_TRAPS,
  averageStressDrop,
  breathState,
  getDrillLog,
  logDrill,
  mostCommonTrap,
  validateReframe,
  validateRehearsal,
  type DrillKind,
} from '@/lib/mental-skills';

const shell = 'relative bg-[#0a1b2e]/90 border-2 border-white/50 rounded-[4px] p-5 sm:p-6 text-white shadow-[0_0_30px_rgba(0,0,0,0.85)] anime-dropdown';
const field = 'w-full bg-[#061426] border border-white/25 rounded-[2px] px-1.5 py-1 text-white font-mono text-[11px] placeholder:text-white/30';
const label = 'block text-[9px] text-white/45 tracking-widest uppercase mb-0.5 mt-2';
const primaryBtn = 'text-[11px] px-3 py-1 border border-cyan-400 bg-cyan-950/70 text-cyan-200 hover:text-white rounded-[2px] font-bold';

function reward(kind: DrillKind, first: boolean, title: string) {
  if (first) {
    saveUserProfile(addXP(getUserProfile(), DRILL_XP, 'mental'));
    systemSound.playSuccess();
    toast.success(`[${title} LOGGED]`, { description: `+${DRILL_XP} EXP.` });
  } else {
    systemSound.playClick();
    toast(`[${title} LOGGED]`, { description: 'EXP is paid once a day per drill; the practice still counts.' });
  }
}

function StressScale({ value, onChange }: { value: number | null; onChange: (v: number) => void }) {
  return (
    <div className="flex gap-1 flex-wrap">
      {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
        <button
          key={n}
          onClick={() => onChange(n)}
          className={`w-7 h-7 text-[11px] border rounded-[2px] ${value === n ? 'border-cyan-300 bg-cyan-900/50 text-white' : 'border-white/20 text-white/60 hover:border-white/50'}`}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

/** Tactical breathing: rate stress, breathe the box, rate again. */
function BreathingDrill() {
  const [stage, setStage] = useState<'before' | 'breathing' | 'after'>('before');
  const [before, setBefore] = useState<number | null>(null);
  const [after, setAfter] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const started = useRef(0);

  useEffect(() => {
    if (stage !== 'breathing') return;
    started.current = Date.now();
    const t = window.setInterval(() => {
      const s = (Date.now() - started.current) / 1000;
      setElapsed(s);
      if (breathState(s).done) setStage('after');
    }, 200);
    return () => window.clearInterval(t);
  }, [stage]);

  const state = breathState(elapsed);
  // The square fills while breathing in, stays full on the hold, empties out, stays empty.
  const progress = (BOX_SECONDS - state.secondsLeft + 1) / BOX_SECONDS;
  const scale = state.phase === 0 ? 0.55 + 0.45 * progress : state.phase === 1 ? 1 : state.phase === 2 ? 1 - 0.45 * progress : 0.55;

  const finish = () => {
    if (before === null || after === null) return;
    const first = logDrill({ date: getTodayKeyLocal(), kind: 'breathing', stressBefore: before, stressAfter: after });
    reward('breathing', first, 'TACTICAL BREATHING');
    setStage('before');
    setBefore(null);
    setAfter(null);
    setElapsed(0);
  };

  return (
    <div className="space-y-2 text-xs">
      <p className="text-white/60 text-[11px]">
        Before a test, after bad news, when your heart is racing: {DEFAULT_ROUNDS} rounds of box breathing, about{' '}
        {Math.round((DEFAULT_ROUNDS * BOX_SECONDS * 4) / 60)} minutes.
      </p>
      {stage === 'before' && (
        <>
          <div className={label}>Stress right now (1 calm, 10 maximum)</div>
          <StressScale value={before} onChange={setBefore} />
          <div className="flex justify-end">
            <button disabled={before === null} onClick={() => setStage('breathing')} className={`${primaryBtn} disabled:opacity-40`}>
              [ START BREATHING ]
            </button>
          </div>
        </>
      )}
      {stage === 'breathing' && (
        <div className="flex flex-col items-center py-4 gap-3">
          <div className="w-36 h-36 flex items-center justify-center">
            <div
              className="w-36 h-36 border-2 border-cyan-300 bg-cyan-400/10 shadow-[0_0_24px_rgba(0,212,255,0.35)] transition-transform duration-200 ease-linear"
              style={{ transform: `scale(${scale})` }}
            />
          </div>
          <div className="text-lg font-bold tracking-widest text-cyan-100">{state.label.toUpperCase()}</div>
          <div className="text-3xl font-bold text-white">{state.secondsLeft}</div>
          <div className="text-[10px] text-white/50">
            Round {state.round} of {DEFAULT_ROUNDS} · {BREATH_PHASES.join(' · ')}
          </div>
          <button onClick={() => setStage('after')} className="text-[10px] text-white/40 hover:text-white">
            [ END EARLY ]
          </button>
        </div>
      )}
      {stage === 'after' && (
        <>
          <div className={label}>Stress now</div>
          <StressScale value={after} onChange={setAfter} />
          <div className="flex justify-end">
            <button disabled={after === null} onClick={finish} className={`${primaryBtn} disabled:opacity-40`}>
              [ LOG DRILL ]
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Thought check: event, belief, consequence, the trap, the replacement. */
function ReframeDrill() {
  const [draft, setDraft] = useState({ event: '', thought: '', consequence: '', trapId: '', replacement: '' });
  const trap = THINKING_TRAPS.find((t) => t.id === draft.trapId);
  const set = (k: keyof typeof draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));

  const submit = () => {
    const res = validateReframe(draft);
    if ('error' in res) {
      toast.error('[SYSTEM] THOUGHT CHECK INCOMPLETE', { description: res.error });
      return;
    }
    const first = logDrill({ date: getTodayKeyLocal(), kind: 'reframe', reframe: res.entry });
    reward('reframe', first, 'THOUGHT CHECK');
    setDraft({ event: '', thought: '', consequence: '', trapId: '', replacement: '' });
  };

  return (
    <div className="text-xs">
      <p className="text-white/60 text-[11px]">
        Events don&apos;t decide how you react; what you tell yourself about them does. Catch the thought, name the trap, replace it.
      </p>
      <label className={label}>Event: what happened (facts only)</label>
      <input value={draft.event} maxLength={REFRAME_LIMITS.line} onChange={set('event')} placeholder="I failed the practice quiz." className={field} />
      <label className={label}>Thought: what you told yourself</label>
      <input value={draft.thought} maxLength={REFRAME_LIMITS.line} onChange={set('thought')} placeholder="I'm just not smart enough for this." className={field} />
      <label className={label}>Consequence: what it made you feel or do</label>
      <input value={draft.consequence} maxLength={REFRAME_LIMITS.line} onChange={set('consequence')} placeholder="Closed the book and scrolled for an hour." className={field} />
      <label className={label}>The thinking trap</label>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
        {THINKING_TRAPS.map((t) => (
          <button
            key={t.id}
            onClick={() => setDraft((d) => ({ ...d, trapId: t.id }))}
            className={`text-left p-1.5 border rounded-[2px] ${draft.trapId === t.id ? 'border-cyan-300 bg-cyan-900/40' : 'border-white/15 bg-black/30 hover:border-white/35'}`}
          >
            <div className="text-[11px] text-white">{t.name}</div>
            <div className="text-[10px] text-white/45">{t.sounds}</div>
          </button>
        ))}
      </div>
      {trap && <p className="mt-1.5 text-[10px] text-amber-200/90">Challenge it: {trap.challenge}</p>}
      <label className={label}>Replacement: what you will do next (instructional, not a pep talk)</label>
      <input
        value={draft.replacement}
        maxLength={REFRAME_LIMITS.line}
        onChange={set('replacement')}
        placeholder="One quiz is data. Review the 3 questions I missed, then retake it tomorrow."
        className={field}
      />
      <div className="flex justify-end mt-2">
        <button onClick={submit} className={primaryBtn}>
          [ LOG THOUGHT CHECK ]
        </button>
      </div>
    </div>
  );
}

/** Mental rehearsal: five guided steps, then write down the problem and the response. */
function RehearsalDrill() {
  const brief = getMorningBrief(getTodayKeyLocal());
  const [event, setEvent] = useState(() => brief?.priorities.find((p) => !p.done)?.text || '');
  const [step, setStep] = useState(-1);
  const [problem, setProblem] = useState('');
  const [response, setResponse] = useState('');

  const submit = () => {
    const res = validateRehearsal({ event, problem, response });
    if ('error' in res) {
      toast.error('[SYSTEM] REHEARSAL INCOMPLETE', { description: res.error });
      return;
    }
    const first = logDrill({ date: getTodayKeyLocal(), kind: 'rehearsal', rehearsal: res.entry });
    reward('rehearsal', first, 'MENTAL REHEARSAL');
    setStep(-1);
    setProblem('');
    setResponse('');
  };

  return (
    <div className="text-xs">
      <p className="text-white/60 text-[11px]">
        Rehearse it before you do it, including the part that goes wrong, so the first time it happens isn&apos;t the first time.
      </p>
      <label className={label}>Event to rehearse</label>
      <input value={event} maxLength={REFRAME_LIMITS.line} onChange={(e) => setEvent(e.target.value)} placeholder="Tomorrow's interview, the exam, a hard conversation" className={field} />
      {step < 0 && (
        <div className="flex justify-end mt-2">
          <button disabled={!event.trim()} onClick={() => setStep(0)} className={`${primaryBtn} disabled:opacity-40`}>
            [ BEGIN REHEARSAL ]
          </button>
        </div>
      )}
      {step >= 0 && step < REHEARSAL_STEPS.length && (
        <div className="mt-3 p-3 border border-cyan-400/30 bg-black/30 rounded-[2px]">
          <div className="text-[10px] text-cyan-300/80 tracking-widest">
            STEP {step + 1} / {REHEARSAL_STEPS.length} · {REHEARSAL_STEPS[step].title.toUpperCase()}
          </div>
          <p className="text-[12px] text-white/90 mt-1 leading-relaxed">{REHEARSAL_STEPS[step].prompt}</p>
          <p className="text-[10px] text-white/40 mt-1">Take 30-60 seconds on this step, then continue.</p>
          <div className="flex justify-end mt-2">
            <button onClick={() => setStep((s) => s + 1)} className={primaryBtn}>
              [ NEXT ]
            </button>
          </div>
        </div>
      )}
      {step >= REHEARSAL_STEPS.length && (
        <>
          <label className={label}>The problem you rehearsed</label>
          <input value={problem} maxLength={REFRAME_LIMITS.line} onChange={(e) => setProblem(e.target.value)} placeholder="My mind goes blank on the first question." className={field} />
          <label className={label}>Your response to it</label>
          <input value={response} maxLength={REFRAME_LIMITS.line} onChange={(e) => setResponse(e.target.value)} placeholder="Pause, one slow breath, restate the question, answer the part I know." className={field} />
          <div className="flex justify-end mt-2">
            <button onClick={submit} className={primaryBtn}>
              [ LOG REHEARSAL ]
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Decision Drill: five timed scenarios, the principle after each answer. */
function DecisionDrillPanel() {
  const [drill, setDrill] = useState<DrillQuestion[] | null>(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Array<number | null>>([]);
  const [seconds, setSeconds] = useState<number[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [left, setLeft] = useState(DECISION_SECONDS);
  const startedAt = useRef(0);
  // One answer per question, even if the clock fires again before React re-renders.
  const answered = useRef(false);
  const [result, setResult] = useState<DrillResult | null>(null);

  const q = drill?.[index];

  const answer = (choice: number | null) => {
    if (!drill || revealed || answered.current) return;
    answered.current = true;
    const took = (Date.now() - startedAt.current) / 1000;
    setAnswers((a) => [...a, choice]);
    setSeconds((s) => [...s, took]);
    setRevealed(true);
    if (choice === q!.answer) systemSound.playSuccess();
    else systemSound.playClick();
  };

  // The clock: a timeout counts as no answer.
  useEffect(() => {
    if (!drill || revealed) return;
    answered.current = false;
    startedAt.current = Date.now();
    setLeft(DECISION_SECONDS);
    const t = window.setInterval(() => {
      const remaining = DECISION_SECONDS - Math.floor((Date.now() - startedAt.current) / 1000);
      setLeft(Math.max(0, remaining));
      if (remaining <= 0) answer(null);
    }, 250);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drill, index, revealed]);

  const start = () => {
    systemSound.playClick();
    setDrill(buildDrill(Date.now() % 2147483647));
    setIndex(0);
    setAnswers([]);
    setSeconds([]);
    setRevealed(false);
    setResult(null);
  };

  const next = () => {
    if (!drill) return;
    if (index + 1 < drill.length) {
      setIndex((i) => i + 1);
      setRevealed(false);
      return;
    }
    const r = scoreDrill(drill, answers, seconds);
    setResult(r);
    setDrill(null);
    const first = logDrill({ date: getTodayKeyLocal(), kind: 'decision', decision: r });
    reward('decision', first, 'DECISION DRILL');
  };

  if (!drill) {
    return (
      <div className="text-xs">
        <p className="text-white/60 text-[11px]">
          Observe, orient, decide, act. Five short situations, {DECISION_SECONDS} seconds each: pick the best first action, then
          learn the principle. Safety and first-aid basics are not a substitute for a first-aid course.
        </p>
        {result && (
          <div className="mt-2 p-2 border border-white/15 bg-black/30 rounded-[2px] text-[11px]">
            Last drill: <span className="text-white font-bold">{result.correct}/{result.total}</span> correct · average{' '}
            {result.avgSeconds}s per decision
          </div>
        )}
        <div className="flex justify-end mt-2">
          <button onClick={start} className={primaryBtn}>
            [ {result ? 'RUN AGAIN' : 'START DRILL'} ]
          </button>
        </div>
      </div>
    );
  }

  const chosen = answers[index];
  return (
    <div className="text-xs">
      <div className="flex items-center justify-between text-[10px] text-white/50">
        <span>
          {index + 1} / {drill.length} · {q!.scenario.domain.toUpperCase()}
        </span>
        {!revealed && <span className={left <= 5 ? 'text-rose-300 font-bold' : 'text-cyan-200'}>{left}s</span>}
      </div>
      <p className="text-[12px] text-white mt-1.5 leading-relaxed">{q!.scenario.situation}</p>
      <div className="grid gap-1 mt-2">
        {q!.options.map((opt, i) => {
          const isAnswer = i === q!.answer;
          const style = !revealed
            ? 'border-white/20 bg-black/30 hover:border-cyan-300 text-white/85'
            : isAnswer
              ? 'border-emerald-400 bg-emerald-950/30 text-emerald-100'
              : i === chosen
                ? 'border-rose-400 bg-rose-950/30 text-rose-100'
                : 'border-white/10 text-white/40';
          return (
            <button key={opt} disabled={revealed} onClick={() => answer(i)} className={`text-left text-[11px] p-2 border rounded-[2px] transition-all ${style}`}>
              {opt}
            </button>
          );
        })}
      </div>
      {revealed && (
        <>
          <p className={`mt-2 text-[11px] font-bold ${chosen === q!.answer ? 'text-emerald-300' : 'text-rose-300'}`}>
            {chosen === q!.answer ? 'GO' : chosen === null ? 'NO-GO · time ran out' : 'NO-GO'}
          </p>
          <p className="text-[11px] text-white/75 leading-relaxed">{q!.scenario.why}</p>
          <div className="flex justify-end mt-2">
            <button onClick={next} className={primaryBtn}>
              [ {index + 1 < drill.length ? 'NEXT' : 'FINISH'} ]
            </button>
          </div>
        </>
      )}
    </div>
  );
}

const DRILLS: Array<{ kind: DrillKind; title: string; icon: typeof Wind; when: string }> = [
  { kind: 'breathing', title: 'Tactical Breathing', icon: Wind, when: 'Arousal control' },
  { kind: 'reframe', title: 'Thought Check', icon: Brain, when: 'Self-talk' },
  { kind: 'rehearsal', title: 'Mental Rehearsal', icon: Eye, when: 'Visualization' },
  { kind: 'decision', title: 'Decision Drill', icon: Timer, when: 'Decisions under pressure' },
];

/** /mental-skills: the three drills, today's progress, and what the log says about the Hunter. */
export default function MentalSkills() {
  const navigate = useNavigate();
  const [open, setOpen] = useState<DrillKind>('breathing');
  const [log, setLog] = useState(() => getDrillLog());

  useEffect(() => {
    const reread = () => setLog(getDrillLog());
    window.addEventListener(MENTAL_SKILLS_EVENT, reread);
    return () => window.removeEventListener(MENTAL_SKILLS_EVENT, reread);
  }, []);

  const today = getTodayKeyLocal();
  const doneToday = new Set(log.filter((d) => d.date === today).map((d) => d.kind));
  const drop = averageStressDrop(log);
  const trap = mostCommonTrap(log);

  return (
    <div className="min-h-screen pt-6 pb-36 sm:pb-40 bg-[#071322] text-[#e5ecf4] flex flex-col system-blueprint-bg font-mono">
      <main className="max-w-2xl mx-auto w-full px-4 py-8 flex-1 space-y-4">
        <div className="flex items-center justify-between">
          <button
            onClick={() => {
              systemSound.playClick();
              navigate('/mental-lab');
            }}
            className="flex items-center gap-2 px-3 py-1.5 border border-white/50 bg-[#061426]/80 text-[#9fd3ff] text-xs hover:bg-white/10 transition-all"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>[ MENTAL LAB ]</span>
          </button>
          <span className="text-xs text-cyan-300 border border-white/30 px-2 py-1 bg-black/40">MENTAL SKILLS TRAINING</span>
        </div>

        <div className={`${shell} text-center`}>
          <h2 className="text-lg sm:text-xl font-bold tracking-[0.2em] anime-glow-text">MENTAL SKILLS TRAINING</h2>
          <p className="text-[11px] text-white/65 mt-1">
            The skills militaries train for performance under pressure: control your arousal, control your thoughts, rehearse before you act.
            Goal-setting lives in your Morning Brief and Gates.
          </p>
          <div className="flex justify-center gap-3 mt-3 text-[10px] text-white/55 flex-wrap">
            <span>TODAY {doneToday.size}/{DRILLS.length}</span>
            {drop !== null && (
              <span>
                · STRESS {drop >= 0 ? '−' : '+'}
                {Math.abs(drop)} ON AVERAGE AFTER BREATHING
              </span>
            )}
            {trap && <span>· YOUR MOST COMMON TRAP: {trap.name.toUpperCase()}</span>}
          </div>
        </div>

        {DRILLS.map((d) => {
          const Icon = d.icon;
          const isOpen = open === d.kind;
          return (
            <div key={d.kind} className={shell}>
              <button
                onClick={() => {
                  systemSound.playClick();
                  setOpen(d.kind);
                }}
                className="w-full flex items-center justify-between gap-2 text-left"
              >
                <span className="flex items-center gap-2">
                  <Icon className="w-4 h-4 text-cyan-300" />
                  <span className="text-sm font-bold tracking-wider">{d.title.toUpperCase()}</span>
                  <span className="text-[10px] text-white/40">{d.when}</span>
                </span>
                <span className={`text-[10px] ${doneToday.has(d.kind) ? 'text-emerald-300' : 'text-white/40'}`}>
                  {doneToday.has(d.kind) ? 'DONE TODAY' : `+${DRILL_XP} EXP`}
                </span>
              </button>
              {isOpen && (
                <div className="mt-3 pt-3 border-t border-white/15">
                  {d.kind === 'breathing' && <BreathingDrill />}
                  {d.kind === 'reframe' && <ReframeDrill />}
                  {d.kind === 'rehearsal' && <RehearsalDrill />}
                  {d.kind === 'decision' && <DecisionDrillPanel />}
                </div>
              )}
            </div>
          );
        })}
      </main>
    </div>
  );
}
