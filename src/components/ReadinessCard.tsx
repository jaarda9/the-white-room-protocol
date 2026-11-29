import { useEffect, useState } from 'react';
import { Moon, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { systemSound } from '@/lib/system-sound';
import { addXP, getTodayKeyLocal, getUserProfile, QUESTS_UPDATED_EVENT, saveUserProfile } from '@/lib/storage';
import {
  CHECKIN_XP,
  READINESS_EVENT,
  RED_OPTIONAL_PER_WEEK,
  averageSleep,
  buildCheckIn,
  getCheckIn,
  getCheckIns,
  saveCheckIn,
  type ReadinessCheckIn,
  type ReadinessLevel,
} from '@/lib/readiness';

const LEVEL_STYLE: Record<ReadinessLevel, { box: string; text: string; label: string }> = {
  green: { box: 'border-emerald-500/40 bg-emerald-950/15', text: 'text-emerald-300', label: 'GREEN · train as planned' },
  amber: { box: 'border-amber-400/50 bg-amber-950/20', text: 'text-amber-300', label: 'AMBER · same intensity, ~30% less volume' },
  red: { box: 'border-rose-500/50 bg-rose-950/20', text: 'text-rose-300', label: 'RED · recovery day' },
};

const QUALITY = ['Terrible', 'Poor', 'OK', 'Good', 'Great'];
const SORENESS = ['None', 'Light', 'Moderate', 'High', 'Severe'];

function Scale({ value, onChange, names }: { value: number; onChange: (v: number) => void; names: string[] }) {
  return (
    <div className="flex gap-1 flex-wrap">
      {names.map((n, i) => (
        <button
          key={n}
          onClick={() => onChange(i + 1)}
          className={`px-1.5 py-0.5 text-[10px] border rounded-[2px] ${
            value === i + 1 ? 'border-cyan-300 bg-cyan-900/50 text-white' : 'border-white/20 text-white/55 hover:border-white/45'
          }`}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

/**
 * Daily Quest window: the morning readiness check-in (readiness.ts). Sets today's training
 * adjustment; once logged it shows the level and the 7-night sleep average.
 */
export default function ReadinessCard() {
  const today = getTodayKeyLocal();
  const [checkIn, setCheckIn] = useState<ReadinessCheckIn | null>(() => getCheckIn(today));
  const [editing, setEditing] = useState(false);
  const [bedtime, setBedtime] = useState('23:00');
  const [wake, setWake] = useState('07:00');
  const [quality, setQuality] = useState(0);
  const [soreness, setSoreness] = useState(0);

  useEffect(() => {
    const reread = () => setCheckIn(getCheckIn(getTodayKeyLocal()));
    window.addEventListener(READINESS_EVENT, reread);
    window.addEventListener('wrp:quests-updated', reread);
    return () => {
      window.removeEventListener(READINESS_EVENT, reread);
      window.removeEventListener('wrp:quests-updated', reread);
    };
  }, []);

  const startEdit = () => {
    systemSound.playClick();
    if (checkIn) {
      setBedtime(checkIn.bedtime);
      setWake(checkIn.wake);
      setQuality(checkIn.quality);
      setSoreness(checkIn.soreness);
    }
    setEditing(true);
  };

  const submit = () => {
    const res = buildCheckIn(today, { bedtime, wake, quality, soreness }, getCheckIns().filter((c) => c.date !== today));
    if ('error' in res) {
      toast.error('[SYSTEM] CHECK-IN INCOMPLETE', { description: res.error });
      return;
    }
    const first = saveCheckIn(res.checkIn);
    setCheckIn(res.checkIn);
    setEditing(false);
    // Today's physical directive and plan read the level (storage.ts).
    window.dispatchEvent(new CustomEvent(QUESTS_UPDATED_EVENT));
    if (first) saveUserProfile(addXP(getUserProfile(), CHECKIN_XP, 'general'));
    const c = res.checkIn;
    systemSound.playClick();
    toast(`[READINESS ${c.level.toUpperCase()}]`, {
      description:
        c.level === 'red'
          ? c.recoveryDay
            ? 'Recovery day: the workout is optional. Mobility or an easy walk, and sleep early tonight.'
            : `Recovery days are limited to ${RED_OPTIONAL_PER_WEEK} a week: train at reduced volume today, and fix the sleep.`
          : c.level === 'amber'
            ? 'Train at the same intensity with about 30% fewer sets.'
            : 'Train as planned.',
    });
  };

  if (checkIn && !editing) {
    const style = LEVEL_STYLE[checkIn.level];
    const avg = averageSleep(getCheckIns());
    return (
      <div className={`mb-3 px-3 py-2 border rounded-[2px] text-[10px] font-mono flex items-center gap-2 flex-wrap ${style.box}`}>
        <Moon className={`w-3.5 h-3.5 ${style.text}`} />
        <span className={`font-bold tracking-wider ${style.text}`}>READINESS {style.label}</span>
        {checkIn.level === 'red' && !checkIn.recoveryDay && <span className="text-white/60">(weekly limit reached: trimmed)</span>}
        <span className="text-white/50">
          · slept {checkIn.sleepHours} h{avg !== null ? ` · 7-night avg ${avg} h` : ''}
        </span>
        <button onClick={startEdit} className="ml-auto text-white/40 hover:text-white" aria-label="Edit the check-in">
          <Pencil className="w-3 h-3" />
        </button>
      </div>
    );
  }

  const field = 'bg-[#061426] border border-white/25 rounded-[2px] px-1 py-0.5 text-white font-mono text-[11px]';
  return (
    <div className="mb-3 p-3 border border-indigo-400/40 bg-[#061426]/80 rounded-[2px] text-xs font-mono">
      <div className="flex items-center gap-1.5 font-bold text-white text-[11px] tracking-wider mb-1">
        <Moon className="w-3.5 h-3.5 text-indigo-300" />
        READINESS CHECK-IN
        {!checkIn && <span className="font-normal text-indigo-200/80 tracking-normal">· +{CHECKIN_XP} EXP</span>}
      </div>
      <p className="text-white/55 text-[10px] mb-2">Sleep is training too. Twenty seconds, and today&apos;s training adapts to how you actually are.</p>
      <div className="flex items-center gap-3 flex-wrap mb-2">
        <label className="flex items-center gap-1.5 text-[10px] text-gray-400 uppercase">
          Asleep at
          <input type="time" value={bedtime} onChange={(e) => setBedtime(e.target.value)} className={field} />
        </label>
        <label className="flex items-center gap-1.5 text-[10px] text-gray-400 uppercase">
          Woke at
          <input type="time" value={wake} onChange={(e) => setWake(e.target.value)} className={field} />
        </label>
      </div>
      <div className="text-[10px] text-gray-400 uppercase mb-0.5">Sleep quality</div>
      <Scale value={quality} onChange={setQuality} names={QUALITY} />
      <div className="text-[10px] text-gray-400 uppercase mb-0.5 mt-2">Muscle soreness</div>
      <Scale value={soreness} onChange={setSoreness} names={SORENESS} />
      <div className="flex justify-end gap-2 mt-2">
        {editing && (
          <button onClick={() => setEditing(false)} className="text-[10px] text-gray-400 hover:text-white px-2 py-0.5">
            [ CANCEL ]
          </button>
        )}
        <button
          onClick={submit}
          className="text-[10px] px-2 py-0.5 border border-indigo-300 bg-indigo-950/60 text-indigo-100 hover:text-white rounded-[2px] font-bold"
        >
          [ LOG CHECK-IN ]
        </button>
      </div>
    </div>
  );
}
