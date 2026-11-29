import { useEffect, useState } from 'react';
import { Mountain, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { systemSound } from '@/lib/system-sound';
import { getTodayKey } from '@/lib/nutrition-lab';
import {
  EFFORT_DAYS_EVENT,
  MAX_EFFORT_HOURS,
  effortPlan,
  getEffortDay,
  removeEffortDay,
  saveEffortDay,
  validateEffortDay,
  type EffortDay,
  type EffortIntensity,
} from '@/lib/field-fuel';

const tomorrowKey = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return getTodayKey(d);
};

const chip = (on: boolean) =>
  `px-2 py-0.5 text-[10px] border rounded-[2px] ${on ? 'border-cyan-300 bg-cyan-900/50 text-white' : 'border-white/20 text-white/55 hover:border-white/45'}`;

/**
 * Nutrition page: declare a long effort day (today or tomorrow): a march, field exercise, long
 * hike or race. Its targets grow with it (nutrition-lab.ts getDayTargets) and the fuelling and
 * hydration plan is shown here.
 */
export default function EffortDayCard({ weightKg, onChanged }: { weightKg: number; onChanged: () => void }) {
  const today = getTodayKey();
  const tomorrow = tomorrowKey();
  const [days, setDays] = useState<{ today: EffortDay | null; tomorrow: EffortDay | null }>(() => ({
    today: getEffortDay(today),
    tomorrow: getEffortDay(tomorrow),
  }));
  const [open, setOpen] = useState(false);
  const [when, setWhen] = useState<'today' | 'tomorrow'>('tomorrow');
  const [hours, setHours] = useState('4');
  const [intensity, setIntensity] = useState<EffortIntensity>('moderate');
  const [heat, setHeat] = useState(false);
  const [loaded, setLoaded] = useState(true);

  useEffect(() => {
    const reread = () => setDays({ today: getEffortDay(getTodayKey()), tomorrow: getEffortDay(tomorrowKey()) });
    window.addEventListener(EFFORT_DAYS_EVENT, reread);
    window.addEventListener('wrp:quests-updated', reread);
    return () => {
      window.removeEventListener(EFFORT_DAYS_EVENT, reread);
      window.removeEventListener('wrp:quests-updated', reread);
    };
  }, []);

  const submit = () => {
    const res = validateEffortDay({ date: when === 'today' ? today : tomorrow, hours: parseFloat(hours.replace(',', '.')), intensity, heat, loaded });
    if ('error' in res) {
      toast.error('[SYSTEM] EFFORT DAY REJECTED', { description: res.error });
      return;
    }
    saveEffortDay(res.day);
    systemSound.playClick();
    const plan = effortPlan(res.day, weightKg);
    toast.success('[LONG EFFORT DAY LOGGED]', { description: `+${plan.extraKcal} kcal that day, mostly carbohydrate. Fuelling plan below.` });
    setOpen(false);
    onChanged();
  };

  const remove = (date: string) => {
    systemSound.playClick();
    removeEffortDay(date);
    onChanged();
  };

  const declared = [days.today && { label: 'TODAY', day: days.today }, days.tomorrow && { label: 'TOMORROW', day: days.tomorrow }].filter(Boolean) as Array<{
    label: string;
    day: EffortDay;
  }>;

  return (
    <div className="mb-4 p-2.5 border border-white/25 bg-[#061426]/80 rounded-[2px] text-xs font-mono">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 font-bold text-white text-[11px] tracking-wider">
          <Mountain className="w-3.5 h-3.5 text-cyan-400" />
          LONG EFFORT DAY
          {declared.length === 0 && <span className="font-normal text-white/50 tracking-normal">· march, field day, long hike, race</span>}
        </div>
        <button onClick={() => setOpen((v) => !v)} className="text-[10px] text-cyan-300 hover:text-white border border-cyan-400/50 bg-cyan-950/40 px-2 py-0.5 rounded-[2px]">
          {open ? '[ CANCEL ]' : '[ PLAN ONE ]'}
        </button>
      </div>

      {open && (
        <div className="mt-2 space-y-1.5 text-[10px]">
          <div className="flex gap-1 flex-wrap items-center">
            <span className="text-white/50 uppercase w-16">Day</span>
            <button className={chip(when === 'today')} onClick={() => setWhen('today')}>TODAY</button>
            <button className={chip(when === 'tomorrow')} onClick={() => setWhen('tomorrow')}>TOMORROW</button>
          </div>
          <div className="flex gap-1 flex-wrap items-center">
            <span className="text-white/50 uppercase w-16">Hours</span>
            <input
              inputMode="decimal"
              value={hours}
              onChange={(e) => setHours(e.target.value.slice(0, 4))}
              className="w-14 bg-[#061426] border border-white/25 rounded-[2px] px-1 py-0.5 text-white"
              aria-label={`Duration in hours, up to ${MAX_EFFORT_HOURS}`}
            />
          </div>
          <div className="flex gap-1 flex-wrap items-center">
            <span className="text-white/50 uppercase w-16">Effort</span>
            <button className={chip(intensity === 'moderate')} onClick={() => setIntensity('moderate')}>STEADY</button>
            <button className={chip(intensity === 'hard')} onClick={() => setIntensity('hard')}>HARD</button>
            <button className={chip(loaded)} onClick={() => setLoaded((v) => !v)}>{loaded ? '✓ ' : '+ '}CARRYING A LOAD</button>
            <button className={chip(heat)} onClick={() => setHeat((v) => !v)}>{heat ? '✓ ' : '+ '}HOT WEATHER</button>
          </div>
          <div className="flex justify-end">
            <button onClick={submit} className="px-2 py-0.5 border border-cyan-400 bg-cyan-950/70 text-cyan-200 hover:text-white rounded-[2px] font-bold">
              [ LOG ]
            </button>
          </div>
        </div>
      )}

      {declared.map(({ label, day }) => {
        const plan = effortPlan(day, weightKg);
        return (
          <div key={day.date} className="mt-2 p-2 border border-cyan-400/25 bg-black/30 rounded-[2px] text-[10px] space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-cyan-200 font-bold">
                {label} · {day.hours} h {day.intensity === 'hard' ? 'hard' : 'steady'}
                {day.loaded ? ', loaded' : ''}
                {day.heat ? ', hot' : ''} · +{plan.extraKcal} kcal (+{plan.extraCarbs} g carbs) · {plan.fluidLitresDay} L fluids
              </span>
              <button onClick={() => remove(day.date)} className="text-white/35 hover:text-rose-300" aria-label="Remove this effort day">
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
            <div><span className="text-white/45">BEFORE · </span><span className="text-white/80">{plan.before}</span></div>
            <div><span className="text-white/45">DURING · </span><span className="text-white/80">{plan.during}</span></div>
            <div><span className="text-white/45">AFTER · </span><span className="text-white/80">{plan.after}</span></div>
            {plan.warnings.map((w) => (
              <div key={w} className="text-amber-200/85">⚠ {w}</div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
