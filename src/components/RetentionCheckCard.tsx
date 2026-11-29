import { useEffect, useState } from 'react';
import { BrainCircuit, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { systemSound } from '@/lib/system-sound';
import { addXP, getTodayKeyLocal, getUserProfile, saveUserProfile } from '@/lib/storage';
import { generateQuizQuestions } from '@/lib/knowledge-ai';
import { reinforceSkill } from '@/lib/skill-ledger';
import {
  FAIL_PROFICIENCY,
  PASS_MARK,
  PASS_PROFICIENCY,
  RETENTION_EVENT,
  RETENTION_INTERVALS,
  RETENTION_XP,
  dueRetentionChecks,
  getRetentionChecks,
  recordRetentionResult,
  type RetentionCheck,
} from '@/lib/retention';
import type { KnowledgeTopic, QuizQuestion } from '@/lib/types';

const QUESTIONS = 4;

/**
 * Gates view: spaced retention checks due today (retention.ts). A short closed-book quiz on a
 * subject directive cleared days ago; nothing renders when none is due.
 */
export default function RetentionCheckCard() {
  const today = getTodayKeyLocal();
  const [due, setDue] = useState<RetentionCheck[]>(() => dueRetentionChecks(getRetentionChecks(), today));
  const [active, setActive] = useState<RetentionCheck | null>(null);
  const [quiz, setQuiz] = useState<QuizQuestion[] | null>(null);
  const [answers, setAnswers] = useState<(string | null)[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const reread = () => setDue(dueRetentionChecks(getRetentionChecks(), getTodayKeyLocal()));
    window.addEventListener(RETENTION_EVENT, reread);
    window.addEventListener('wrp:quests-updated', reread); // a check done on another device
    return () => {
      window.removeEventListener(RETENTION_EVENT, reread);
      window.removeEventListener('wrp:quests-updated', reread);
    };
  }, []);

  if (due.length === 0 && !active) return null;

  const start = async (check: RetentionCheck) => {
    systemSound.playClick();
    setActive(check);
    setLoading(true);
    const topic: KnowledgeTopic = {
      category: 'Retention Check',
      title: check.title,
      description: `Closed-book recall of: ${check.topics.join('; ')}`,
      difficulty: check.rank,
      researchPrompt: check.topics.join('; '),
      domain: 'science', // typing only, as in chain-gates.ts
      generatedAt: new Date().toISOString(),
      lastTopicDate: today,
    };
    try {
      const qs = await generateQuizQuestions(topic, {
        questionCount: QUESTIONS,
        additionalContext: `This is a spaced-retention check, ${RETENTION_INTERVALS[check.step] ?? ''} days after the Hunter studied it. Test recall of the key facts across every sub-topic: ${check.topics.join('; ')}.`,
      });
      setQuiz(qs);
      setAnswers(qs.map(() => null));
    } catch {
      toast.error('[SYSTEM] THEIA UNREACHABLE', { description: 'The check stays due. Try again later.' });
      setActive(null);
    } finally {
      setLoading(false);
    }
  };

  const submit = () => {
    if (!active || !quiz) return;
    const correct = quiz.filter((q, i) => answers[i] === q.correctAnswer).length;
    const score = Math.round((correct / quiz.length) * 100);
    const next = recordRetentionResult(active.id, score, today);
    const passed = score >= PASS_MARK;
    if (active.skillId) reinforceSkill(active.skillId, passed ? PASS_PROFICIENCY : FAIL_PROFICIENCY);
    if (passed) {
      saveUserProfile(addXP(getUserProfile(), RETENTION_XP, 'mental'));
      systemSound.playSuccess();
      toast.success(`[RETENTION CHECK: GO] ${correct}/${quiz.length}`, {
        description: next?.done ? `+${RETENTION_XP} EXP. Knowledge retained: no more checks for this one.` : `+${RETENTION_XP} EXP. Next check on ${next?.dueDate}.`,
      });
    } else {
      systemSound.playClick();
      toast(`[RETENTION CHECK: NO-GO] ${correct}/${quiz.length}`, {
        description: `Forgetting is normal; recalling is the training. Review the topics, retry on ${next?.dueDate}.`,
      });
    }
    setActive(null);
    setQuiz(null);
  };

  return (
    <div className="mb-3 p-3 border border-violet-400/40 bg-violet-950/20 rounded-[2px] text-xs font-mono text-left">
      <div className="flex items-center gap-1.5 font-bold text-white text-[11px] tracking-wider mb-1">
        <BrainCircuit className="w-3.5 h-3.5 text-violet-300" />
        RETENTION CHECK{due.length > 1 ? `S · ${due.length} DUE` : ' DUE'}
      </div>

      {!active &&
        due.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-2 mt-1.5">
            <div className="min-w-0">
              <div className="text-white truncate">{c.title}</div>
              <div className="text-[10px] text-white/45">
                Check {c.step + 1} of {RETENTION_INTERVALS.length} · closed book · {QUESTIONS} questions
              </div>
            </div>
            <button
              onClick={() => start(c)}
              className="shrink-0 text-[10px] px-2 py-0.5 border border-violet-300 bg-violet-950/60 text-violet-100 hover:text-white rounded-[2px] font-bold"
            >
              [ START ]
            </button>
          </div>
        ))}

      {active && loading && (
        <div className="flex items-center gap-2 text-white/60 mt-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> THEIA is preparing the check…
        </div>
      )}

      {active && quiz && (
        <div className="mt-2 space-y-3">
          <div className="text-[10px] text-white/50">{active.title} · no notes, from memory</div>
          {quiz.map((q, i) => (
            <div key={i}>
              <div className="text-[11px] text-white mb-1">
                {i + 1}. {q.question}
              </div>
              <div className="grid gap-1">
                {(q.options.length ? q.options : ['True', 'False']).map((opt) => (
                  <button
                    key={opt}
                    onClick={() => setAnswers((a) => a.map((x, j) => (j === i ? opt : x)))}
                    className={`text-left text-[10px] p-1.5 border rounded-[2px] transition-all ${
                      answers[i] === opt ? 'border-violet-300 bg-violet-900/40 text-white' : 'border-white/15 bg-black/30 text-white/75 hover:border-white/35'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div className="flex justify-end">
            <button
              onClick={submit}
              disabled={answers.some((a) => a === null)}
              className="text-[10px] px-2 py-0.5 border border-violet-300 bg-violet-950/60 text-violet-100 hover:text-white rounded-[2px] font-bold disabled:opacity-40 disabled:cursor-not-allowed"
            >
              [ SUBMIT ]
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
