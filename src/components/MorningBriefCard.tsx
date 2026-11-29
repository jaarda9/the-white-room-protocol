import { useEffect, useState } from 'react';
import { Check, Crosshair, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { systemSound } from '@/lib/system-sound';
import { addXP, getTodayKeyLocal, getUserProfile, saveUserProfile } from '@/lib/storage';
import {
  BRIEF_LIMITS,
  BRIEF_XP,
  MAX_PRIORITIES,
  MORNING_BRIEF_EVENT,
  getMorningBrief,
  saveMorningBrief,
  togglePriority,
  validateBrief,
  type MorningBrief,
} from '@/lib/morning-brief';

const emptyRows = () => Array.from({ length: MAX_PRIORITIES }, () => ({ text: '', time: '' }));

/**
 * Daily Quest window: the Morning Brief (morning-brief.ts). Unwritten -> a short form (intent +
 * up to three timed priorities); written -> the plan, each priority tickable.
 */
export default function MorningBriefCard() {
  const today = getTodayKeyLocal();
  const [brief, setBrief] = useState<MorningBrief | null>(() => getMorningBrief(today));
  const [editing, setEditing] = useState(false);
  const [intent, setIntent] = useState('');
  const [rows, setRows] = useState(emptyRows);

  useEffect(() => {
    const reread = () => setBrief(getMorningBrief(getTodayKeyLocal()));
    window.addEventListener(MORNING_BRIEF_EVENT, reread);
    window.addEventListener('wrp:quests-updated', reread); // a brief written on another device
    return () => {
      window.removeEventListener(MORNING_BRIEF_EVENT, reread);
      window.removeEventListener('wrp:quests-updated', reread);
    };
  }, []);

  const startEdit = () => {
    systemSound.playClick();
    setIntent(brief?.intent || '');
    const filled = (brief?.priorities || []).map((p) => ({ text: p.text, time: p.time }));
    setRows([...filled, ...emptyRows()].slice(0, MAX_PRIORITIES));
    setEditing(true);
  };

  const submit = () => {
    const res = validateBrief(today, intent, rows.map((r, i) => ({ ...r, done: brief?.priorities[i]?.text === r.text ? brief?.priorities[i]?.done : false })));
    if ('error' in res) {
      toast.error('[SYSTEM] BRIEF INCOMPLETE', { description: res.error });
      return;
    }
    const first = saveMorningBrief(res.brief);
    setBrief(getMorningBrief(today));
    setEditing(false);
    if (first) {
      saveUserProfile(addXP(getUserProfile(), BRIEF_XP, 'mental'));
      systemSound.playSuccess();
      toast.success('[MORNING BRIEF LOGGED]', { description: `+${BRIEF_XP} EXP. The evening review will judge the day against this plan.` });
    } else {
      systemSound.playClick();
      toast('[MORNING BRIEF UPDATED]');
    }
  };

  const tick = (i: number) => {
    systemSound.playClick();
    setBrief(togglePriority(today, i));
  };

  const field = 'bg-[#061426] border border-white/25 rounded-[2px] px-1.5 py-1 text-white font-mono text-[11px] placeholder:text-white/30';

  if (!brief || editing) {
    return (
      <div className="mb-4 p-3 border border-cyan-400/40 bg-[#061426]/80 rounded-[2px] text-xs font-mono">
        <div className="flex items-center gap-1.5 font-bold text-white text-[11px] tracking-wider mb-1">
          <Crosshair className="w-3.5 h-3.5 text-cyan-400" />
          MORNING BRIEF
          {!brief && <span className="font-normal text-cyan-300/80 tracking-normal">· +{BRIEF_XP} EXP</span>}
        </div>
        <p className="text-white/55 text-[10px] mb-2 leading-relaxed">
          Two minutes before the day starts. The intent is why the day matters; the priorities are what gets done, and when.
        </p>
        <label className="block text-[10px] text-gray-400 uppercase mb-0.5">Intent: today is a success if…</label>
        <input
          value={intent}
          maxLength={BRIEF_LIMITS.intent}
          onChange={(e) => setIntent(e.target.value)}
          placeholder="…I finish the report draft and train, whatever else happens."
          className={`${field} w-full mb-2`}
        />
        <div className="text-[10px] text-gray-400 uppercase mb-0.5">Priorities (with start time)</div>
        <div className="space-y-1 mb-2">
          {rows.map((r, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <span className="text-white/40 w-3">{i + 1}</span>
              <input
                type="time"
                value={r.time}
                onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)))}
                className={`${field} w-[88px]`}
              />
              <input
                value={r.text}
                maxLength={BRIEF_LIMITS.priority}
                onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
                placeholder={i === 0 ? 'The most important thing' : 'Optional'}
                className={`${field} flex-1 min-w-0`}
              />
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          {editing && (
            <button onClick={() => setEditing(false)} className="text-[10px] text-gray-400 hover:text-white px-2 py-0.5">
              [ CANCEL ]
            </button>
          )}
          <button
            onClick={submit}
            className="text-[10px] px-2 py-0.5 border border-cyan-400 bg-cyan-950/70 text-cyan-200 hover:text-white rounded-[2px] font-bold"
          >
            [ LOG BRIEF ]
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mb-4 p-3 border border-white/25 bg-[#061426]/80 rounded-[2px] text-xs font-mono">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-1.5 font-bold text-white text-[11px] tracking-wider">
          <Crosshair className="w-3.5 h-3.5 text-cyan-400" />
          MORNING BRIEF
        </div>
        <button onClick={startEdit} className="text-white/40 hover:text-white" aria-label="Edit the brief">
          <Pencil className="w-3 h-3" />
        </button>
      </div>
      <div className="text-[11px] text-cyan-100/90 mb-2">
        <span className="text-white/45">INTENT · </span>
        {brief.intent}
      </div>
      <div className="space-y-1">
        {brief.priorities.map((p, i) => (
          <button
            key={i}
            onClick={() => tick(i)}
            className={`w-full flex items-center gap-2 text-left p-1.5 border rounded-[2px] transition-all ${
              p.done ? 'border-emerald-500/40 bg-emerald-950/20' : 'border-white/15 bg-black/30 hover:border-white/35'
            }`}
          >
            <span
              className={`w-4 h-4 shrink-0 border rounded-[2px] flex items-center justify-center ${
                p.done ? 'border-emerald-400 text-emerald-300' : 'border-white/40'
              }`}
            >
              {p.done && <Check className="w-3 h-3 stroke-[3]" />}
            </span>
            <span className="text-white/50 w-10 shrink-0">{p.time}</span>
            <span className={p.done ? 'text-emerald-300 line-through' : 'text-white'}>{p.text}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
