import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Crosshair, Moon } from 'lucide-react';
import { systemSound } from '@/lib/system-sound';
import { getTodayKeyLocal } from '@/lib/storage';
import { CHECKIN_XP, READINESS_EVENT, getCheckIn, type ReadinessLevel } from '@/lib/readiness';
import { BRIEF_XP, MORNING_BRIEF_EVENT, getMorningBrief } from '@/lib/morning-brief';
import ReadinessCard from '@/components/ReadinessCard';
import MorningBriefCard from '@/components/MorningBriefCard';

const LEVEL_CHIP: Record<ReadinessLevel, string> = {
  green: 'border-emerald-500/50 text-emerald-300',
  amber: 'border-amber-400/60 text-amber-300',
  red: 'border-rose-500/60 text-rose-300',
};

type Section = 'readiness' | 'brief' | null;

/**
 * Daily Quest window: the start-of-day routine (readiness check-in + Morning Brief) in one
 * compact bar, so the quests stay on screen. Each chip shows its state and opens its card.
 */
export default function DayStartPanel() {
  const read = () => {
    const today = getTodayKeyLocal();
    return { checkIn: getCheckIn(today), brief: getMorningBrief(today) };
  };
  const [state, setState] = useState(read);
  const [open, setOpen] = useState<Section>(null);

  useEffect(() => {
    const reread = () => setState(read());
    window.addEventListener(READINESS_EVENT, reread);
    window.addEventListener(MORNING_BRIEF_EVENT, reread);
    window.addEventListener('wrp:quests-updated', reread);
    return () => {
      window.removeEventListener(READINESS_EVENT, reread);
      window.removeEventListener(MORNING_BRIEF_EVENT, reread);
      window.removeEventListener('wrp:quests-updated', reread);
    };
  }, []);

  // A card closes itself once it is filled in for the first time.
  const { checkIn, brief } = state;
  useEffect(() => {
    if ((open === 'readiness' && checkIn) || (open === 'brief' && brief)) setOpen(null);
    // Only when a card gets filled, not when the Hunter opens a filled one to edit or tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkIn?.createdAt, brief?.createdAt]);

  const toggle = (s: Exclude<Section, null>) => {
    systemSound.playClick();
    setOpen((o) => (o === s ? null : s));
  };

  const done = brief ? brief.priorities.filter((p) => p.done).length : 0;
  const chip = 'flex items-center gap-1.5 px-2 py-1 border rounded-[2px] text-[10px] font-mono tracking-wider transition-all hover:bg-white/5';

  return (
    <div className="mb-4">
      <div className="flex items-center gap-2 flex-wrap">
        <button
          onClick={() => toggle('readiness')}
          className={`${chip} ${checkIn ? LEVEL_CHIP[checkIn.level] : 'border-indigo-400/50 text-indigo-200'} ${open === 'readiness' ? 'bg-white/10' : ''}`}
        >
          <Moon className="w-3 h-3" />
          {checkIn ? `${checkIn.level.toUpperCase()} · ${checkIn.sleepHours} h` : `CHECK-IN +${CHECKIN_XP}`}
          {open === 'readiness' ? <ChevronUp className="w-3 h-3 opacity-60" /> : <ChevronDown className="w-3 h-3 opacity-60" />}
        </button>
        <button
          onClick={() => toggle('brief')}
          className={`${chip} ${brief ? (done === brief.priorities.length ? 'border-emerald-500/50 text-emerald-300' : 'border-cyan-400/50 text-cyan-200') : 'border-cyan-400/50 text-cyan-200'} ${
            open === 'brief' ? 'bg-white/10' : ''
          }`}
        >
          <Crosshair className="w-3 h-3" />
          {brief ? `BRIEF ${done}/${brief.priorities.length}` : `MORNING BRIEF +${BRIEF_XP}`}
          {open === 'brief' ? <ChevronUp className="w-3 h-3 opacity-60" /> : <ChevronDown className="w-3 h-3 opacity-60" />}
        </button>
        {brief && open !== 'brief' && (
          <span className="text-[10px] text-white/45 font-mono truncate min-w-0 flex-1" title={brief.intent}>
            {brief.intent}
          </span>
        )}
      </div>
      {open && <div className="mt-2">{open === 'readiness' ? <ReadinessCard /> : <MorningBriefCard />}</div>}
    </div>
  );
}
