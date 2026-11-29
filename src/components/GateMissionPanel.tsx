import { useState } from 'react';
import { ClipboardList, Flag, Pencil, RotateCcw, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { systemSound } from '@/lib/system-sound';
import { getTodayKeyLocal } from '@/lib/storage';
import { replanGate, saveGateAAR, saveMissionPlan, type Gate } from '@/lib/gates';
import {
  AAR_XP,
  MAX_RISKS,
  PLAN_LIMITS,
  PLAN_XP,
  scheduleStatus,
  validateAAR,
  validateMissionPlan,
  validateReplanDate,
  type MissionRisk,
  type PacePlan,
} from '@/lib/mission-plan';

const fmt = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const field =
  'w-full bg-[#061426] border border-white/25 rounded-[2px] px-1.5 py-1 text-white font-mono text-[11px] placeholder:text-white/30';
const label = 'block text-[9px] text-white/45 tracking-widest uppercase mb-0.5 mt-1.5';
const box = 'border rounded-[2px] p-3 mb-4';

const PACE_FIELDS: Array<{ key: keyof PacePlan; name: string; hint: string }> = [
  { key: 'primary', name: 'P · Primary', hint: 'How you normally move this forward (when, where, how often)' },
  { key: 'alternate', name: 'A · Alternate', hint: 'If the primary fails: another way to the same result' },
  { key: 'contingency', name: 'C · Contingency', hint: 'If both fail: a reduced version that still counts' },
  { key: 'emergency', name: 'E · Emergency', hint: 'The bare minimum on your worst day (e.g. 10 minutes)' },
];

const emptyRisks = (): MissionRisk[] => Array.from({ length: MAX_RISKS }, () => ({ risk: '', mitigation: '' }));

/**
 * Gate page: the mission plan (intent, PACE, risks), the schedule against phase lines, and the
 * After-Action Review when the Gate is cleared or breached (mission-plan.ts). Player Gates only.
 */
export default function GateMissionPanel({ gate }: { gate: Gate }) {
  const plan = gate.missionPlan;
  const [editing, setEditing] = useState(false);
  const [intent, setIntent] = useState('');
  const [pace, setPace] = useState<PacePlan>({ primary: '', alternate: '', contingency: '', emergency: '' });
  const [risks, setRisks] = useState<MissionRisk[]>(emptyRisks);
  const [aarDraft, setAarDraft] = useState({ sustain: '', gapCause: '', improve: '' });
  const [replanDate, setReplanDate] = useState('');

  const status = gate.status === 'active' ? scheduleStatus(gate.createdAt, gate.targetDate, gate.milestones.map((m) => m.completed)) : null;

  // An AAR is due once the Gate is cleared, or breached (again) since the last AAR.
  const aarDue =
    gate.status === 'cleared'
      ? gate.aar?.outcome !== 'cleared'
      : gate.status === 'breached'
        ? !gate.aar || gate.aar.outcome !== 'breached' || (gate.breachedAt ? gate.aar.date < gate.breachedAt : false)
        : false;

  const startEdit = () => {
    systemSound.playClick();
    setIntent(plan?.intent || '');
    setPace(plan?.pace || { primary: '', alternate: '', contingency: '', emergency: '' });
    setRisks([...(plan?.risks || []), ...emptyRisks()].slice(0, MAX_RISKS));
    setEditing(true);
  };

  const submitPlan = () => {
    const res = validateMissionPlan({ intent, pace, risks });
    if ('error' in res) {
      toast.error('[SYSTEM] PLAN INCOMPLETE', { description: res.error });
      return;
    }
    const saved = saveMissionPlan(gate.id, res.plan);
    if (!saved) return;
    setEditing(false);
    systemSound.playSuccess();
    toast.success('[MISSION PLAN LOGGED]', { description: saved.xp ? `+${saved.xp} EXP. A plan with a fallback survives a bad week.` : 'Plan updated.' });
  };

  const submitAAR = () => {
    const res = validateAAR(gate.status === 'cleared' ? 'cleared' : 'breached', new Date().toISOString(), aarDraft);
    if ('error' in res) {
      toast.error('[SYSTEM] REVIEW INCOMPLETE', { description: res.error });
      return;
    }
    const saved = saveGateAAR(gate.id, res.aar);
    if (!saved) return;
    systemSound.playSuccess();
    setAarDraft({ sustain: '', gapCause: '', improve: '' });
    toast.success('[AFTER-ACTION REVIEW LOGGED]', { description: saved.xp ? `+${saved.xp} EXP.` : 'Review recorded.' });
  };

  const submitReplan = () => {
    const res = validateReplanDate(replanDate);
    if ('error' in res) {
      toast.error('[SYSTEM] RE-PLAN REJECTED', { description: res.error });
      return;
    }
    replanGate(gate.id, res.target);
    systemSound.playClick();
    toast('[SYSTEM] MISSION RE-PLANNED', { description: `New deadline ${fmt(res.target)}. The breach stays on the record.` });
  };

  return (
    <>
      {/* Schedule against the phase lines */}
      {status && (
        <div
          className={`${box} text-[10px] flex items-center gap-2 flex-wrap ${
            status.state === 'behind' ? 'border-amber-400/50 bg-amber-950/20 text-amber-200' : 'border-white/20 bg-black/30 text-white/70'
          }`}
        >
          <Flag className="w-3.5 h-3.5 shrink-0" />
          <span className="font-bold tracking-wider">
            {status.state === 'behind'
              ? `BEHIND SCHEDULE BY ${-status.delta} WAVE${status.delta === -1 ? '' : 'S'}`
              : status.state === 'ahead'
                ? `AHEAD OF SCHEDULE BY ${status.delta} WAVE${status.delta === 1 ? '' : 'S'}`
                : 'ON SCHEDULE'}
          </span>
          {status.nextLine && <span className="text-white/50">· next phase line {fmt(status.nextLine)}</span>}
          {status.state === 'behind' && plan && <span className="text-amber-200/80">· switch to your Alternate or Contingency plan</span>}
        </div>
      )}

      {/* Mission plan */}
      <div className={`${box} border-white/25 bg-[#07172b]/70`}>
        <div className="flex items-center justify-between gap-2">
          <div className="text-[10px] tracking-[0.2em] text-cyan-300/80 flex items-center gap-1.5">
            <ClipboardList className="w-3.5 h-3.5" />
            <span>MISSION PLAN</span>
          </div>
          {plan && !editing && (
            <button onClick={startEdit} className="text-white/40 hover:text-white" aria-label="Edit the mission plan">
              <Pencil className="w-3 h-3" />
            </button>
          )}
        </div>

        {!plan && !editing && (
          <div className="mt-1.5 flex items-center justify-between gap-2 flex-wrap">
            <p className="text-[10px] text-white/55 leading-relaxed flex-1 min-w-[180px]">
              Why this matters, what could stop it, and four ways to keep moving when the plan breaks.
            </p>
            <button
              onClick={startEdit}
              className="text-[10px] px-2 py-0.5 border border-cyan-400 bg-cyan-950/70 text-cyan-200 hover:text-white rounded-[2px] font-bold"
            >
              [ PLAN THIS MISSION ] +{PLAN_XP} EXP
            </button>
          </div>
        )}

        {plan && !editing && (
          <div className="mt-1.5 space-y-2 text-[11px]">
            <p className="text-white/85">
              <span className="text-white/45">INTENT · </span>
              {plan.intent}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
              {PACE_FIELDS.map((f) =>
                plan.pace[f.key] ? (
                  <div key={f.key} className="p-1.5 bg-black/30 border border-white/10 rounded-[2px]">
                    <div className="text-[9px] text-cyan-300/70 tracking-widest">{f.name.toUpperCase()}</div>
                    <div className="text-white/80">{plan.pace[f.key]}</div>
                  </div>
                ) : null
              )}
            </div>
            {plan.risks.length > 0 && (
              <div className="space-y-1">
                {plan.risks.map((r, i) => (
                  <div key={i} className="flex gap-1.5 text-[10px]">
                    <ShieldAlert className="w-3 h-3 text-amber-300 shrink-0 mt-0.5" />
                    <span>
                      <span className="text-amber-200">{r.risk}</span>
                      <span className="text-white/40"> → </span>
                      <span className="text-white/75">{r.mitigation}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {editing && (
          <div className="mt-1 text-[11px]">
            <label className={label}>Intent: why this mission matters</label>
            <textarea
              value={intent}
              maxLength={PLAN_LIMITS.intent}
              onChange={(e) => setIntent(e.target.value)}
              rows={2}
              placeholder="So that… (the purpose behind the Boss Condition)"
              className={field}
            />
            {PACE_FIELDS.map((f) => (
              <div key={f.key}>
                <label className={label}>{f.name}</label>
                <input
                  value={pace[f.key]}
                  maxLength={PLAN_LIMITS.pace}
                  onChange={(e) => setPace((p) => ({ ...p, [f.key]: e.target.value }))}
                  placeholder={f.hint}
                  className={field}
                />
              </div>
            ))}
            <label className={label}>Risks → mitigation (optional, up to {MAX_RISKS})</label>
            <div className="space-y-1">
              {risks.map((r, i) => (
                <div key={i} className="flex gap-1">
                  <input
                    value={r.risk}
                    maxLength={PLAN_LIMITS.risk}
                    onChange={(e) => setRisks((rs) => rs.map((x, j) => (j === i ? { ...x, risk: e.target.value } : x)))}
                    placeholder={i === 0 ? 'e.g. exam week eats my evenings' : 'Risk'}
                    className={`${field} flex-1 min-w-0`}
                  />
                  <input
                    value={r.mitigation}
                    maxLength={PLAN_LIMITS.mitigation}
                    onChange={(e) => setRisks((rs) => rs.map((x, j) => (j === i ? { ...x, mitigation: e.target.value } : x)))}
                    placeholder={i === 0 ? 'e.g. front-load Waves the week before' : 'Mitigation'}
                    className={`${field} flex-1 min-w-0`}
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 mt-2">
              <button onClick={() => setEditing(false)} className="text-[10px] text-gray-400 hover:text-white px-2 py-0.5">
                [ CANCEL ]
              </button>
              <button
                onClick={submitPlan}
                className="text-[10px] px-2 py-0.5 border border-cyan-400 bg-cyan-950/70 text-cyan-200 hover:text-white rounded-[2px] font-bold"
              >
                [ LOG PLAN ]
              </button>
            </div>
          </div>
        )}
      </div>

      {/* After-Action Review */}
      {aarDue && (
        <div className={`${box} ${gate.status === 'cleared' ? 'border-emerald-500/40 bg-emerald-950/15' : 'border-rose-500/40 bg-rose-950/15'}`}>
          <div className="text-[10px] tracking-[0.2em] text-white/80 mb-1">
            AFTER-ACTION REVIEW · {gate.status === 'cleared' ? 'MISSION COMPLETE' : 'DEADLINE BREACHED'} · +{AAR_XP} EXP
          </div>
          <p className="text-[10px] text-white/55 mb-1">
            {gate.status === 'cleared'
              ? 'Before the next mission: what made this one work, and what would make the next one cleaner.'
              : 'Find the cause, not the culprit. A re-plan opens once the review is logged.'}
          </p>
          {(
            [
              ['sustain', 'Sustain', 'What worked: keep doing it'],
              ['gapCause', 'Gap + cause', 'Where it left the plan, and the real cause'],
              ['improve', 'Improve', 'What changes next time (specific)'],
            ] as const
          ).map(([k, name, hint]) => (
            <div key={k}>
              <label className={label}>{name}</label>
              <input
                value={aarDraft[k]}
                maxLength={PLAN_LIMITS.aar}
                onChange={(e) => setAarDraft((d) => ({ ...d, [k]: e.target.value }))}
                placeholder={hint}
                className={field}
              />
            </div>
          ))}
          <div className="flex justify-end mt-2">
            <button
              onClick={submitAAR}
              className="text-[10px] px-2 py-0.5 border border-cyan-400 bg-cyan-950/70 text-cyan-200 hover:text-white rounded-[2px] font-bold"
            >
              [ LOG REVIEW ]
            </button>
          </div>
        </div>
      )}

      {gate.aar && !aarDue && (
        <div className={`${box} border-white/20 bg-black/30 text-[10px] space-y-0.5`}>
          <div className="tracking-[0.2em] text-white/60 mb-1">AFTER-ACTION REVIEW · {gate.aar.outcome.toUpperCase()}</div>
          <div>
            <span className="text-emerald-300/80">SUSTAIN · </span>
            <span className="text-white/80">{gate.aar.sustain}</span>
          </div>
          <div>
            <span className="text-amber-300/80">GAP + CAUSE · </span>
            <span className="text-white/80">{gate.aar.gapCause}</span>
          </div>
          <div>
            <span className="text-cyan-300/80">IMPROVE · </span>
            <span className="text-white/80">{gate.aar.improve}</span>
          </div>
        </div>
      )}

      {/* Re-plan a breached Gate, once its AAR is logged */}
      {gate.status === 'breached' && !aarDue && (
        <div className={`${box} border-rose-500/30 bg-black/30 text-[10px] flex items-center gap-2 flex-wrap`}>
          <RotateCcw className="w-3.5 h-3.5 text-rose-300" />
          <span className="text-white/70">Re-plan with a new deadline:</span>
          <input type="date" value={replanDate} min={getTodayKeyLocal()} onChange={(e) => setReplanDate(e.target.value)} className={`${field} w-auto`} />
          <button
            onClick={submitReplan}
            className="px-2 py-0.5 border border-rose-400/70 bg-rose-950/50 text-rose-200 hover:text-white rounded-[2px] font-bold"
          >
            [ RE-PLAN ]
          </button>
          {gate.replans ? <span className="text-white/40">re-planned {gate.replans}×</span> : null}
        </div>
      )}
    </>
  );
}
