import { useEffect, useState } from 'react';
import { CalendarOff, HeartPulse } from 'lucide-react';
import { toast } from 'sonner';
import { systemSound } from '@/lib/system-sound';
import {
  ABSENCES_UPDATED_EVENT,
  ABSENCE_REASON_LABEL,
  MAX_ABSENCE_DAYS,
  MAX_UNFIT_DAYS,
  UNFIT_DAYS_PER_30,
  declareAbsence,
  declareUnfit,
  endUnfitEarly,
  getAbsenceEndKey,
  getActiveAbsences,
  getTomorrowKey,
  unfitDaysAvailable,
  unfitDaysUsed,
  withdrawAbsence,
  type AbsenceReason,
  type DeclaredAbsence,
  type UnfitReason,
} from '@/lib/absences';
import { waivePhysicalPenaltyTasks } from '@/lib/penalty-system';
import { QUESTS_UPDATED_EVENT } from '@/lib/storage';

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Declared absences (see absences.ts): planned ones in advance (travel, family), and the one
 * same-day exception, "Unfit for Training", for illness or injury.
 */
export default function AbsenceDeclarationPanel() {
  const [list, setList] = useState<DeclaredAbsence[]>(() => getActiveAbsences());
  const [open, setOpen] = useState<'none' | 'planned' | 'unfit'>('none');
  const [from, setFrom] = useState(getTomorrowKey());
  const [days, setDays] = useState(1);
  const [reason, setReason] = useState<AbsenceReason>('travel');
  const [unfitDays, setUnfitDays] = useState(1);
  const [unfitReason, setUnfitReason] = useState<UnfitReason>('illness');

  useEffect(() => {
    const sync = () => setList(getActiveAbsences());
    window.addEventListener(ABSENCES_UPDATED_EVENT, sync);
    return () => window.removeEventListener(ABSENCES_UPDATED_EVENT, sync);
  }, []);

  const toggle = (which: 'planned' | 'unfit') => {
    systemSound.playClick();
    setOpen((v) => (v === which ? 'none' : which));
  };

  const onDeclare = () => {
    systemSound.playClick();
    try {
      const a = declareAbsence(from, days, reason);
      toast.success('[SYSTEM] ABSENCE ACKNOWLEDGED', {
        description: `${a.from} → ${a.to}. The System will not judge these days.`,
      });
      setOpen('none');
    } catch (err: any) {
      toast.error('[SYSTEM] DECLARATION REJECTED', { description: err?.message || 'Invalid declaration.' });
    }
  };

  const onDeclareUnfit = () => {
    systemSound.playClick();
    try {
      const a = declareUnfit(Math.min(unfitDays, Math.max(1, unfitDaysAvailable())), unfitReason);
      waivePhysicalPenaltyTasks();
      window.dispatchEvent(new CustomEvent(QUESTS_UPDATED_EVENT));
      toast.success('[SYSTEM] UNFIT FOR TRAINING — ACKNOWLEDGED', {
        description: `${a.from === a.to ? 'Today' : `${a.from} → ${a.to}`}: no penalties, physical work optional. Rest, hydrate, recover. Training holds for a week after you return.`,
      });
      setOpen('none');
    } catch (err: any) {
      toast.error('[SYSTEM] DECLARATION REJECTED', { description: err?.message || 'Invalid declaration.' });
    }
  };

  const onWithdraw = (id: string) => {
    systemSound.playClick();
    try {
      withdrawAbsence(id);
      toast('[SYSTEM] DECLARATION WITHDRAWN');
    } catch (err: any) {
      toast.error('[SYSTEM] CANNOT WITHDRAW', { description: err?.message });
    }
  };

  const onEndEarly = (id: string) => {
    systemSound.playClick();
    endUnfitEarly(id);
    toast('[SYSTEM] RETURN TO DUTY LOGGED', { description: 'The declaration ends today. Ease back in: training holds for a week.' });
  };

  const today = todayKey();
  const available = unfitDaysAvailable();
  const field = 'bg-[#061426] border border-white/25 rounded-[2px] px-1 py-0.5 text-white font-mono text-[10px]';
  const btn = 'text-[10px] px-2 py-0.5 rounded-[2px] transition-all cursor-pointer border';

  return (
    <div className="mt-3.5 pt-3.5 border-t border-white/20">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-[10px] text-[#9fd3ff] tracking-wider uppercase font-bold flex items-center gap-1.5">
          <CalendarOff className="w-3.5 h-3.5 text-cyan-400" />
          <span>DECLARED ABSENCE</span>
          <span className="text-[10px] font-normal text-white/40 lowercase">
            {list.length ? `(${list.length} on record)` : '(none)'}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => toggle('unfit')}
            className={`${btn} text-amber-300 hover:text-white border-amber-400/50 hover:border-amber-300 bg-amber-950/30`}
          >
            {open === 'unfit' ? '[ CANCEL ]' : '[ UNFIT FOR TRAINING ]'}
          </button>
          <button
            onClick={() => toggle('planned')}
            className={`${btn} text-cyan-300 hover:text-white border-cyan-400/50 hover:border-cyan-300 bg-cyan-950/40`}
          >
            {open === 'planned' ? '[ CANCEL ]' : '[ DECLARE ABSENCE ]'}
          </button>
        </div>
      </div>

      {list.length > 0 && (
        <div className="mt-2 space-y-1">
          {list.map((a) => (
            <div key={a.id} className="flex items-center justify-between gap-2 text-[10px] p-1.5 bg-black/30 border border-white/15 rounded-[2px]">
              <span className="text-gray-300 font-mono">
                {a.from === a.to ? a.from : `${a.from} → ${a.to}`} · {a.kind === 'unfit' ? 'Unfit: ' : ''}
                {ABSENCE_REASON_LABEL[a.reason]}
              </span>
              {a.from > today ? (
                <button onClick={() => onWithdraw(a.id)} className="text-gray-400 hover:text-white">
                  [ WITHDRAW ]
                </button>
              ) : a.kind === 'unfit' && a.to > today ? (
                <button onClick={() => onEndEarly(a.id)} className="text-amber-300/90 hover:text-white">
                  [ FIT AGAIN: END TODAY ]
                </button>
              ) : (
                <span className="text-cyan-300/80 uppercase">In effect</span>
              )}
            </div>
          ))}
        </div>
      )}

      {open === 'unfit' && (
        <div className="mt-2 p-2 rounded bg-black/30 border border-amber-400/30 space-y-2 text-[10px]">
          <p className="text-white/70 leading-relaxed">
            Sick or injured today? Declared days carry no penalty, physical work becomes optional, and any physical penalty task is
            waived. Mental directives stay available but are not judged.
          </p>
          <div className="flex items-center gap-3 flex-wrap">
            <label className="flex items-center gap-1.5 text-gray-400 uppercase">
              Reason
              <select value={unfitReason} onChange={(e) => setUnfitReason(e.target.value as UnfitReason)} className={field}>
                <option value="illness">Illness</option>
                <option value="injury">Injury</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-gray-400 uppercase">
              Days from today
              <select
                value={Math.min(unfitDays, Math.max(1, available))}
                onChange={(e) => setUnfitDays(Number(e.target.value))}
                className={field}
                disabled={available === 0}
              >
                {Array.from({ length: Math.max(1, available) }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-white/50 flex items-center gap-1">
              <HeartPulse className="w-3 h-3 text-amber-300" />
              {Math.max(0, UNFIT_DAYS_PER_30 - unfitDaysUsed())} of {UNFIT_DAYS_PER_30} unfit days left in this 30-day window (up to{' '}
              {MAX_UNFIT_DAYS} at once). Still unwell after that? See a doctor.
            </span>
            <button
              onClick={onDeclareUnfit}
              disabled={available === 0}
              className="px-2 py-0.5 border border-amber-400 bg-amber-950/60 text-amber-200 hover:text-white rounded-[2px] font-bold disabled:opacity-40 disabled:cursor-not-allowed"
            >
              [ REPORT UNFIT ]
            </button>
          </div>
        </div>
      )}

      {open === 'planned' && (
        <div className="mt-2 p-2 rounded bg-black/30 border border-white/15 space-y-2 text-[10px]">
          <div className="flex items-center gap-3 flex-wrap">
            <label className="flex items-center gap-1.5 text-gray-400 uppercase">
              From
              <input type="date" value={from} min={getTomorrowKey()} onChange={(e) => setFrom(e.target.value)} className={field} />
            </label>
            <label className="flex items-center gap-1.5 text-gray-400 uppercase">
              Days
              <select value={days} onChange={(e) => setDays(Number(e.target.value))} className={field}>
                {Array.from({ length: MAX_ABSENCE_DAYS }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-gray-400 uppercase">
              Reason
              <select value={reason} onChange={(e) => setReason(e.target.value as AbsenceReason)} className={field}>
                {(Object.keys(ABSENCE_REASON_LABEL) as AbsenceReason[]).map((r) => (
                  <option key={r} value={r}>
                    {ABSENCE_REASON_LABEL[r]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-white/50">
              Until {from ? getAbsenceEndKey(from, days) : '—'} · must be declared in advance, max {MAX_ABSENCE_DAYS} days
            </span>
            <button
              onClick={onDeclare}
              className="px-2 py-0.5 border border-cyan-400 bg-cyan-950/70 text-cyan-200 hover:text-white rounded-[2px] font-bold"
            >
              [ SUBMIT TO THE SYSTEM ]
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
