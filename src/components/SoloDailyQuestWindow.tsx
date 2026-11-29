import { useState, useEffect, useMemo, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { UserProfile, Quest, ToDoItem } from '@/lib/types';
import {
  getDailyQuests,
  toggleQuestCompletion,
  addXP,
  saveUserProfile,
  getToDos,
  completeToDo,
  clearCompletedToDos,
  getTodayKeyLocal,
  triggerFullStatusRecovery,
  consumePhysicalEnergy,
  consumeMentalEnergy,
  getUserProfile,
  QUESTS_UPDATED_EVENT,
  TODOS_UPDATED_EVENT,
  claimQuestReward,
  getAllStoredQuests,
} from '@/lib/storage';
import { findGateTaskByLinkedTodoId } from '@/lib/gates';
import { systemSound } from '@/lib/system-sound';
import { toast } from 'sonner';
import { useLockBodyScroll } from '@/hooks/use-lock-body-scroll';
import {
  Info,
  Check,
  Brain,
  Dumbbell,
  Moon,
  ListChecks,
  ChevronDown,
  ChevronUp,
  Play,
  ArrowLeft,
  Sparkles,
  ArrowRight,
  ExternalLink,
  UtensilsCrossed,
  Skull,
  AlertTriangle,
  Lock,
  Trash2,
  Unlock,
  Loader2,
} from 'lucide-react';
import {
  getStoredNutritionPlan,
  getNutritionLog,
  NUTRITION_UPDATED_EVENT,
} from '@/lib/nutrition-lab';
import {
  getActivePenaltyQuest,
  getPendingPenaltyQueue,
  getPenaltyGenerating,
  completePenaltyTask,
  PENALTY_UPDATED_EVENT,
} from '@/lib/penalty-system';
import type { PenaltyQuest, PenaltyQuestSource } from '@/lib/types';
import { getClearLine } from '@/lib/quest-content';
import PartyStrip from '@/components/PartyStrip';
import { buildDailyReport, recordClear, type DailyReport } from '@/lib/daily-report';
import { runEveningReview } from '@/lib/theia-evening';
import MorningBriefCard from '@/components/MorningBriefCard';
import ReadinessCard from '@/components/ReadinessCard';
import { DAILY_CLEAR_XP, isDailyClearClaimed, markDailyClearClaimed, peekDayRank } from '@/lib/rank-load';

interface Props {
  profile: UserProfile;
  onProfileUpdated: (profile: UserProfile) => void;
  onReturnToStatus?: () => void;
}

/** Seven roughly-tiled clip-path triangles covering the card, each flying off in its own
 * direction — see showBarrierBreak. Not meant to be pixel-precise (the whole thing plays for
 * under a second), just to read as "the barrier is cracking apart in pieces," not one flat
 * fade-out. */
const BARRIER_SHARDS: Array<{ clipPath: string; x: string; y: string; rot: string; delay: number }> = [
  { clipPath: 'polygon(0% 0%, 50% 0%, 25% 50%)', x: '-140px', y: '-100px', rot: '-35deg', delay: 0 },
  { clipPath: 'polygon(50% 0%, 100% 0%, 75% 50%)', x: '140px', y: '-110px', rot: '30deg', delay: 40 },
  { clipPath: 'polygon(0% 0%, 25% 50%, 0% 100%)', x: '-160px', y: '20px', rot: '-20deg', delay: 20 },
  { clipPath: 'polygon(100% 0%, 100% 100%, 75% 50%)', x: '160px', y: '30px', rot: '25deg', delay: 60 },
  { clipPath: 'polygon(25% 50%, 75% 50%, 50% 100%)', x: '0px', y: '160px', rot: '10deg', delay: 30 },
  { clipPath: 'polygon(0% 100%, 25% 50%, 50% 100%)', x: '-100px', y: '150px', rot: '-15deg', delay: 80 },
  { clipPath: 'polygon(100% 100%, 75% 50%, 50% 100%)', x: '100px', y: '150px', rot: '15deg', delay: 90 },
];

export const SoloDailyQuestWindow = ({ profile, onProfileUpdated, onReturnToStatus }: Props) => {
  const navigate = useNavigate();
  const [quests, setQuests] = useState<Quest[]>([]);
  const [todos, setTodos] = useState<ToDoItem[]>([]);
  // Persisted per day (and synced): component state alone let a reload claim the reward again.
  const [claimed, setClaimed] = useState(() => isDailyClearClaimed(getTodayKeyLocal()));
  const [activePenalty, setActivePenalty] = useState<PenaltyQuest | null>(() => getActivePenaltyQuest());
  const [pendingPenaltyCount, setPendingPenaltyCount] = useState<number>(() => getPendingPenaltyQueue().length);
  const [generatingPenalty, setGeneratingPenalty] = useState<{ source: PenaltyQuestSource } | null>(() =>
    getPenaltyGenerating()
  );
  // Plays once, over the Daily Quest view the instant it's revealed again — only when clearing
  // a Penalty Quest genuinely returns here, not when it promotes a queued second one straight
  // into its place (that's still a penalty screen, nothing to "break free" of yet).
  const [showBarrierBreak, setShowBarrierBreak] = useState(false);
  const [showRecoveryOverlay, setShowRecoveryOverlay] = useState(false);
  const [report, setReport] = useState<DailyReport | null>(null);
  const [reviewPending, setReviewPending] = useState(false);
  useLockBodyScroll(showRecoveryOverlay);
  const [expandedSections, setExpandedSections] = useState<{
    mental: boolean;
    physical: boolean;
    spiritual: boolean;
    todos: boolean;
  }>({
    mental: false,
    physical: false,
    spiritual: false,
    todos: false,
  });
  const [nutritionCounts, setNutritionCounts] = useState<{ done: number; total: number }>(() => {
    const plan = getStoredNutritionPlan();
    const log = getNutritionLog();
    const mealsTotal = plan?.meals?.length ?? 4;
    const mealsDone = plan
      ? plan.meals.filter((m) => log.mealsDone.includes(m.id)).length
      : (log.mealsDone?.length ?? 0);
    // Hydration counts as one of the trackable items too — otherwise this preview can show
    // "done" (e.g. 4/4) while water, and the actual reward claim, are still outstanding.
    return { done: mealsDone + (log.waterDone ? 1 : 0), total: mealsTotal + 1 };
  });

  const todayKey = useMemo(() => getTodayKeyLocal(new Date()), []);

  const loadData = async () => {
    try {
      const q = await getDailyQuests();
      setQuests(q);
    } catch (e) {
      console.error('Failed to load quests:', e);
    }
    setTodos(getToDos());
    const plan = getStoredNutritionPlan();
    const log = getNutritionLog();
    const mealsTotal = plan?.meals?.length ?? 4;
    const mealsDone = plan
      ? plan.meals.filter((m) => log.mealsDone.includes(m.id)).length
      : (log.mealsDone?.length ?? 0);
    setNutritionCounts({ done: mealsDone + (log.waterDone ? 1 : 0), total: mealsTotal + 1 });
  };

  useEffect(() => {
    loadData();

    window.addEventListener(QUESTS_UPDATED_EVENT, loadData);
    window.addEventListener(TODOS_UPDATED_EVENT, loadData);
    window.addEventListener(NUTRITION_UPDATED_EVENT, loadData);
    window.addEventListener('storage', loadData);

    return () => {
      window.removeEventListener(QUESTS_UPDATED_EVENT, loadData);
      window.removeEventListener(TODOS_UPDATED_EVENT, loadData);
      window.removeEventListener(NUTRITION_UPDATED_EVENT, loadData);
      window.removeEventListener('storage', loadData);
    };
  }, []);

  useEffect(() => {
    const syncPenalty = () => {
      setActivePenalty(getActivePenaltyQuest());
      setPendingPenaltyCount(getPendingPenaltyQueue().length);
      setGeneratingPenalty(getPenaltyGenerating());
    };
    syncPenalty();
    window.addEventListener(PENALTY_UPDATED_EVENT, syncPenalty);
    window.addEventListener('storage', syncPenalty);
    return () => {
      window.removeEventListener(PENALTY_UPDATED_EVENT, syncPenalty);
      window.removeEventListener('storage', syncPenalty);
    };
  }, []);

  const handleCompletePenaltyTask = (taskId: string) => {
    systemSound.playClick();
    const { cleared } = completePenaltyTask(taskId);
    // Re-read rather than reconstruct locally from the returned quest — clearing one can
    // promote a DIFFERENT quest that was queued behind it (see activateOrQueuePenaltyQuest in
    // penalty-system.ts), so the next active quest isn't always derivable from what was just
    // completed.
    const stillActive = getActivePenaltyQuest();
    setActivePenalty(stillActive);
    setPendingPenaltyCount(getPendingPenaltyQueue().length);
    if (cleared) {
      systemSound.playLevelUp();
      onProfileUpdated(getUserProfile());
      toast.success('[ SYSTEM: DEBUFF LIFTED ]', {
        description: 'The penalty is cleared. Your directives resume.',
      });
      // Only when this genuinely returns to Daily Quests — a promoted second penalty (a
      // different, still-outstanding debt) means there's nothing to "break free" of yet.
      if (!stillActive) {
        setShowBarrierBreak(true);
        setTimeout(() => setShowBarrierBreak(false), 900);
      }
    }
  };

  // Filter into categories. Chain-bonus quests (e.g. Work Session 2/3/4, unlocked one at a
  // time as you complete the previous session) are optional extra-credit content, not part
  // of the mandatory daily total — counting them here would mean every completion reveals
  // a new quest and inflates the denominator right along with the numerator, so "done" is
  // permanently one step behind "total" and 100% can never actually be reached.
  const mentalQuests = useMemo(
    () => quests.filter((q) => q.type === 'mental' && !q.isChainBonus),
    [quests]
  );

  const physicalQuests = useMemo(
    () => quests.filter((q) => q.type === 'physical' && !q.isChainBonus),
    [quests]
  );
  // Declared unfit or a RED recovery day (storage.ts): the workout is optional today, not gone.
  const optionalPhysical = useMemo(
    () => quests.find((q) => q.type === 'physical' && q.isChainBonus && !q.rankOptional && !q.completed) || null,
    [quests]
  );

  const spiritualQuests = useMemo(
    () => quests.filter((q) => q.type === 'social' && !q.isChainBonus),
    [quests]
  );

  const todaysToDos = useMemo(
    () =>
      todos.filter(
        (t) => t.dueDate === todayKey && (t.status === 'active' || t.status === 'completed')
      ),
    [todos, todayKey]
  );

  // Counts
  const mentalDone = mentalQuests.filter((q) => q.completed).length;
  const mentalTotal = mentalQuests.length;

  const physicalDone = physicalQuests.filter((q) => q.completed).length;
  const physicalTotal = physicalQuests.length;

  const spiritualDone = spiritualQuests.filter((q) => q.completed).length;
  const spiritualTotal = spiritualQuests.length;

  const todoDone = todaysToDos.filter((t) => t.status === 'completed').length;
  const todoTotal = todaysToDos.length;

  const nutritionDone = nutritionCounts.done;
  const nutritionTotal = nutritionCounts.total;

  const totalMandatory = mentalTotal + physicalTotal + spiritualTotal;
  const completedMandatory = mentalDone + physicalDone + spiritualDone;
  const allMandatoryCompleted = totalMandatory > 0 && completedMandatory >= totalMandatory;
  // The clear reward scales with the rank today's Daily Quest was built for (rank-load.ts).
  const clearXp = DAILY_CLEAR_XP[peekDayRank(profile.level, todayKey)];
  // Whether today has rank-bonus directives to reveal on claim (read from storage: the quest
  // list in state is the filtered, visible one).
  const hasRankBonus = useMemo(
    () => getAllStoredQuests().some((q) => q.rankOptional && !q.completed),
    [quests]
  );

  const handleToggleQuest = (questId: string) => {
    systemSound.playClick();
    const updated = toggleQuestCompletion(questId);
    setQuests(updated);

    const target = updated.find((q) => q.id === questId);
    if (target?.completed) {
      if (!claimQuestReward(questId)) return; // paid once per day — see storage.ts
      // Reads the freshest persisted profile rather than the `profile` prop, which is a
      // snapshot from whenever this component last rendered — on a rapid double-click (or
      // faster), React batches the state update from the FIRST click's saveUserProfile/
      // onProfileUpdated, so a second click firing before that re-render lands would otherwise
      // compute its XP/vitals off the same stale baseline as the first instead of stacking on
      // top of it, and whichever save's write "wins" the race silently discards the other.
      const latestProfile = getUserProfile();
      const isPhysical = target.type === 'physical';
      const intensity = target.difficulty >= 3 ? 'heavy' : target.difficulty === 1 ? 'light' : 'moderate';
      const vitalsResult = isPhysical
        ? consumePhysicalEnergy(latestProfile, intensity)
        : consumeMentalEnergy(latestProfile, intensity);
      if (vitalsResult.inOverdrive) {
        toast.warning('OVERDRIVE PROTOCOL ENGAGED', { description: vitalsResult.message });
      }
      const updatedProfile = addXP(vitalsResult.profile, target.xp, isPhysical ? 'physical' : 'mental');
      saveUserProfile(updatedProfile);
      onProfileUpdated(updatedProfile);
    }
  };

  const handleToggleTodo = (todoId: string, currentStatus: string) => {
    systemSound.playClick();
    if (currentStatus === 'completed') return;

    // A task THEIA needs to grade (a written report or a quiz) can't be waved through with a
    // plain checkbox here — that used to silently bypass the whole verification system. Send
    // the Hunter to the Gate page to actually do it instead of completing anything.
    const linked = findGateTaskByLinkedTodoId(todoId);
    if (linked && (linked.task.verification === 'report' || linked.task.verification === 'quiz')) {
      toast.warning('THEIA VERIFICATION REQUIRED', {
        description: 'This directive needs a written report or quiz, not a checkbox — opening the Gate.',
      });
      navigate(`/gates/${linked.gate.id}`);
      return;
    }

    completeToDo(todoId);
    setTodos(getToDos());
  };

  const handleClearCompletedTodos = () => {
    systemSound.playClick();
    clearCompletedToDos();
    setTodos(getToDos());
  };

  const handleClaimRewards = () => {
    if (!allMandatoryCompleted || claimed || isDailyClearClaimed(todayKey)) {
      if (!claimed && isDailyClearClaimed(todayKey)) setClaimed(true); // claimed on another tab/device
      systemSound.playClick();
      return;
    }

    systemSound.playLevelUp();
    markDailyClearClaimed(todayKey);
    setClaimed(true);
    // Claiming the clear reveals today's rank-bonus directives (storage.ts filterVisibleQuests).
    window.dispatchEvent(new Event(QUESTS_UPDATED_EVENT));
    setShowRecoveryOverlay(true);

    const prevLevel = profile.level;
    // Award 3 Ability Points and the rank's clear EXP, with 100% full status recovery (HP/MP/STM 100%, fatigue = 0)
    const recovered = triggerFullStatusRecovery(profile);
    const withAP: UserProfile = {
      ...recovered,
      availableAP: (recovered.availableAP ?? 12) + 3,
    };
    const updated = addXP(withAP, clearXp);
    saveUserProfile(updated);
    onProfileUpdated(updated);
    recordClear(todayKey);
    const initial = buildDailyReport(updated, clearXp, todayKey);
    setReport(initial);
    // THEIA's evening review: one AI request a day — verdict + tomorrow's Variable (theia-evening.ts).
    if (initial.verdictSource !== 'ai') {
      setReviewPending(true);
      runEveningReview(updated, todayKey, initial.highlight, initial.verdict)
        .then(() => setReport(buildDailyReport(getUserProfile(), clearXp, todayKey)))
        .finally(() => setReviewPending(false));
    }
  };

  const toggleSection = (section: 'mental' | 'physical' | 'spiritual' | 'todos') => {
    systemSound.playClick();
    setExpandedSections((prev) => ({
      ...prev,
      [section]: !prev[section],
    }));
  };

  // The System already knows a Penalty Quest is owed (a marker fired the instant it detected
  // the miss/slip) but THEIA hasn't finished drafting it yet — generation is a real AI call
  // that can take real time. Without this, the Daily Quest HUD would just sit there rendering
  // nothing at all for that whole gap, which reads as broken rather than "in progress." This
  // shows only while nothing is active yet — an in-place Detox escalation re-generates behind
  // the still-visible existing Penalty Quest, so there's nothing blank to cover there.
  if (!activePenalty && generatingPenalty) {
    return (
      <div className="relative max-w-[620px] w-full mx-auto my-auto bg-[#1a0505]/95 border-2 border-rose-500/60 rounded-[4px] p-5 sm:p-8 text-white shadow-[0_0_35px_rgba(0,0,0,0.9),inset_0_0_24px_rgba(248,113,113,0.1)] backdrop-blur-md anime-dropdown font-mono">
        <div className="flex items-center justify-between pb-2 mb-3 border-b border-rose-500/30 text-xs">
          <div className="text-rose-300/60">[ SYSTEM LOCKOUT ]</div>
          <div className="text-[11px] text-rose-300/80 font-bold tracking-wide animate-pulse">PROCESSING...</div>
        </div>

        <div className="relative flex items-center justify-center pb-2 mb-2">
          <div className="inline-block px-8 py-1 border border-rose-500/70 bg-rose-950/40 shadow-[0_0_14px_rgba(248,113,113,0.35)]">
            <div className="flex items-center gap-2">
              <Skull className="w-4 h-4 text-rose-300" />
              <span className="font-mono font-extrabold tracking-[0.28em] text-base sm:text-lg text-rose-100 anime-glow-text">
                [ SYSTEM INTERVENTION ]
              </span>
            </div>
          </div>
        </div>

        <div className="text-center font-mono text-xs sm:text-sm text-white/90 mb-8">
          {generatingPenalty.source === 'seal'
            ? '[A Seal has slipped. The System is calculating the toll.]'
            : '[A directive was ignored. The System is calculating the toll.]'}
        </div>

        <div className="flex flex-col items-center justify-center gap-4 py-6">
          <Loader2 className="w-9 h-9 text-rose-300 animate-spin" />
          <div className="text-center font-mono text-xs text-rose-200/80 tracking-[0.2em] animate-pulse">
            DRAFTING PENALTY QUEST...
          </div>
        </div>

        <div className="text-center font-mono text-xs text-white/60 mt-6 leading-relaxed max-w-sm mx-auto">
          THEIA is assessing the appropriate consequence. This will resolve momentarily.
        </div>
      </div>
    );
  }

  // A Penalty Quest / Detox Protocol takes over the entire Daily Quest HUD until every task
  // in it is cleared — the System does not let a missed directive quietly sit next to today's
  // normal quests, it blocks them outright (see penalty-system.ts).
  if (activePenalty) {
    const penaltyDone = activePenalty.tasks.filter((t) => t.completed).length;
    const penaltyTotal = activePenalty.tasks.length;
    const penaltyLabel = activePenalty.kind === 'detox' ? 'Detox Protocol' : 'Penalty Quest';
    return (
      <div className="relative max-w-[620px] w-full mx-auto my-auto bg-[#1a0505]/95 border-2 border-rose-500/60 rounded-[4px] p-5 sm:p-8 text-white shadow-[0_0_35px_rgba(0,0,0,0.9),inset_0_0_24px_rgba(248,113,113,0.1)] backdrop-blur-md anime-dropdown font-mono">
        {/* Top Header Controls: Return button + Status indicator — same layout as the Daily
            Quest header below, red instead of cyan. */}
        <div className="flex items-center justify-between pb-2 mb-3 border-b border-rose-500/30 text-xs">
          {onReturnToStatus ? (
            <button
              onClick={() => {
                systemSound.playClick();
                onReturnToStatus();
              }}
              className="flex items-center gap-1.5 text-rose-300/80 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>[ RETURN TO STATUS ]</span>
            </button>
          ) : (
            <div className="text-rose-300/60">[ SYSTEM LOCKOUT ]</div>
          )}
          <div className="text-[11px] text-rose-300/80 font-bold">
            TOTAL: [{penaltyDone}/{penaltyTotal}]
          </div>
        </div>

        {/* Top Header: Centered Box matching Status/Quest window */}
        <div className="relative flex items-center justify-center pb-2 mb-2">
          <div className="inline-block px-8 py-1 border border-rose-500/70 bg-rose-950/40 shadow-[0_0_14px_rgba(248,113,113,0.35)]">
            <div className="flex items-center gap-2">
              <Skull className="w-4 h-4 text-rose-300" />
              <span className="font-mono font-extrabold tracking-[0.28em] text-base sm:text-lg text-rose-100 anime-glow-text">
                {activePenalty.title}
              </span>
            </div>
          </div>
        </div>

        {/* Subtitle Line */}
        <div className="text-center font-mono text-xs sm:text-sm text-white/90 mb-2">
          [{penaltyLabel}: The debt has come due.]
        </div>

        {/* Source badge — 'daily' and 'seal' are independent trigger sources (see
            penalty-system.ts's PenaltyQuestSource) with their own difficulty scaling, so it
            should always be visible WHICH one this quest came from, not just what it is. */}
        <div className="flex items-center justify-center gap-1.5 text-[10px] text-amber-300/90 mb-4">
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-amber-400/80 shrink-0" />
          <span className="tracking-wide">
            {activePenalty.source === 'seal'
              ? `TRIGGERED BY: SEAL SLIP — "${activePenalty.sourceDetail ?? 'unnamed weakness'}"`
              : 'TRIGGERED BY: MISSED DAILY DIRECTIVE'}
          </span>
        </div>

        <div className="border border-rose-500/30 bg-black/40 rounded-[2px] p-3 mb-4">
          <p className="text-[11px] sm:text-xs text-rose-100/90 italic leading-relaxed">
            "{activePenalty.flavorText}"
          </p>
        </div>

        {/* OBJECTIVE Header with double underline, matching GOAL on the Daily Quest window */}
        <div className="text-center mb-4">
          <div className="inline-block border-b-2 border-t-0 border-rose-500/70 pb-0.5">
            <div className="border-b border-rose-500/40 pb-0.5">
              <span className="font-mono text-sm sm:text-base font-bold text-rose-100 tracking-[0.25em] anime-glow-text px-4">
                OBJECTIVE
              </span>
            </div>
          </div>
        </div>

        {/* Content Section: same bordered/header-bar/checklist shape as Tactical To-Dos below,
            just always expanded — there's nothing to hide on a screen whose entire purpose is
            these tasks. */}
        <div className="space-y-3 mb-5">
          <div className="border border-rose-500/40 bg-[#1a0505]/60 rounded-[2px] overflow-hidden shadow-[inset_0_0_14px_rgba(248,113,113,0.06)]">
            <div className="w-full flex items-center justify-between p-3 sm:p-3.5 bg-rose-500/5">
              <div className="flex items-center gap-2.5">
                <Skull className="w-4 h-4 text-rose-300" />
                <span className="font-bold text-white text-xs sm:text-sm tracking-wider">{penaltyLabel} Tasks</span>
              </div>
              <span className={`text-xs font-bold ${penaltyDone === penaltyTotal && penaltyTotal > 0 ? 'text-emerald-400' : 'text-rose-300'}`}>
                [{penaltyDone}/{penaltyTotal}]
              </span>
            </div>

            <div className="p-3 border-t border-rose-500/20 bg-[#150404]/90 space-y-2">
              {activePenalty.tasks.map((t) => (
                <div
                  key={t.id}
                  onClick={() => !t.completed && handleCompletePenaltyTask(t.id)}
                  className={`flex items-center gap-3 border rounded-[2px] p-2.5 transition-all ${
                    t.completed ? 'border-emerald-500/40 bg-emerald-950/20' : 'border-rose-500/40 bg-[#200606]/70 cursor-pointer'
                  }`}
                >
                  <div
                    className={`w-6 h-6 shrink-0 border-2 rounded-[2px] flex items-center justify-center transition-all ${
                      t.completed
                        ? 'border-emerald-400 bg-emerald-950/60 text-emerald-300'
                        : 'border-rose-400/60 bg-black/50 text-rose-200/20'
                    }`}
                  >
                    {t.completed ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : null}
                  </div>
                  <span className={`text-xs ${t.completed ? 'text-emerald-300 line-through' : 'text-white'}`}>
                    {t.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Warning Text, matching the Daily Quest window's centered two-line warning block */}
        <div className="text-center font-mono text-xs text-white/80 mb-3 leading-relaxed max-w-sm mx-auto">
          <div>WARNING: Daily Quests are inaccessible</div>
          <div>
            until this is cleared in full — <span className="text-rose-400 font-bold tracking-wide">XP and rest recovery are reduced</span> in the meantime.
          </div>
          {/* api/push.ts postpones the day's Emergency Quest while a penalty is active. */}
          <div className="mt-1 text-[11px] text-white/50">Emergency Quests are held until it is cleared.</div>
        </div>

        {pendingPenaltyCount > 0 && (
          // A second, independent debt (e.g. a Seal slip while this one was already active)
          // waiting its turn — see activateOrQueuePenaltyQuest in penalty-system.ts. Surfaced so
          // clearing this one and immediately facing another doesn't read as a bug.
          <div className="flex items-center justify-center gap-1.5 text-[10px] text-amber-300/80 mb-2">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>
              {pendingPenaltyCount} more debt{pendingPenaltyCount === 1 ? '' : 's'} owed — the System will present{' '}
              {pendingPenaltyCount === 1 ? 'it' : 'them'} the moment this one is cleared.
            </span>
          </div>
        )}

        {/* Status line footer, matching the Daily Quest window's directive-count line */}
        <div className="text-center font-mono text-[11px] text-white/50">
          [{penaltyDone} of {penaltyTotal} {penaltyLabel.toLowerCase()} tasks cleared]
        </div>
      </div>
    );
  }

  return (
    <div className="relative max-w-[620px] w-full mx-auto my-auto bg-[#0a1b2e]/90 border-2 border-white/50 rounded-[4px] p-5 sm:p-8 text-white shadow-[0_0_30px_rgba(0,0,0,0.85),inset_0_0_24px_rgba(0,212,255,0.08)] backdrop-blur-md anime-dropdown font-mono">
      {showBarrierBreak && (
        // The red Penalty barrier shattering + shackles breaking, played once over this
        // (already-revealed) Daily Quest card — see handleCompletePenaltyTask. Pure CSS
        // (index.css: shatterShard/unlockBurst/flashPulse), no assets, self-clears via timeout.
        <div className="absolute inset-0 z-20 pointer-events-none overflow-hidden rounded-[4px]">
          <div className="absolute inset-0 bg-rose-500/50 animate-flash-pulse" />
          {BARRIER_SHARDS.map((shard, i) => (
            <div
              key={i}
              className="absolute inset-0 bg-gradient-to-br from-rose-600/70 to-rose-950/50 border border-rose-300/50 animate-shatter-shard"
              style={
                {
                  clipPath: shard.clipPath,
                  animationDelay: `${shard.delay}ms`,
                  '--shard-x': shard.x,
                  '--shard-y': shard.y,
                  '--shard-rot': shard.rot,
                } as CSSProperties
              }
            />
          ))}
          <div className="absolute inset-0 flex items-center justify-center">
            <Unlock
              className="w-16 h-16 text-rose-100 animate-unlock-burst"
              style={{ filter: 'drop-shadow(0 0 20px rgba(248,113,113,0.9))' }}
            />
          </div>
        </div>
      )}
      {/* Top Header Controls: Return button + Status indicator */}
      <div className="flex items-center justify-between pb-2 mb-3 border-b border-white/20 text-xs">
        {onReturnToStatus ? (
          <button
            onClick={() => {
              systemSound.playClick();
              onReturnToStatus();
            }}
            className="flex items-center gap-1.5 text-cyan-300/80 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>[ RETURN TO STATUS ]</span>
          </button>
        ) : (
          <div className="text-cyan-300/60">[ DAILY HUNTER PROTOCOL ]</div>
        )}

        <div className="text-[11px] text-cyan-300/80 font-bold">
          TOTAL: [{completedMandatory}/{totalMandatory}]
        </div>
      </div>

      {/* Top Header: Centered Box matching Status window */}
      <div className="relative flex items-center justify-center pb-2 mb-2">
        <div className="inline-block px-8 py-1 border border-white/70 bg-[#061426]/60 shadow-[0_0_14px_rgba(0,212,255,0.35)]">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 text-[#9fd3ff]" />
            <span className="font-mono font-extrabold tracking-[0.28em] text-base sm:text-lg text-white anime-glow-text">
              QUEST INFO
            </span>
          </div>
        </div>
      </div>

      {/* Subtitle Line */}
      <div className="text-center font-mono text-xs sm:text-sm text-white/90 mb-4">
        [Daily Quest: Training has arrived.]
      </div>

      {/* Sleep + readiness check-in (readiness.ts), then the battle rhythm's morning half:
          intent + timed priorities (morning-brief.ts). */}
      <ReadinessCard />
      <MorningBriefCard />

      {/* GOAL Header with double underline */}
      <div className="text-center mb-4">
        <div className="inline-block border-b-2 border-t-0 border-white/70 pb-0.5">
          <div className="border-b border-white/40 pb-0.5">
            <span className="font-mono text-sm sm:text-base font-bold text-white tracking-[0.25em] anime-glow-text px-4">
              GOAL
            </span>
          </div>
        </div>
      </div>

      {/* Content Sections: Mental, Physical, Spiritual, To-Dos */}
      <div className="space-y-3 mb-5">
        {/* 1. MENTAL TRAINING */}
        <div className="border border-white/40 bg-[#061424]/80 rounded-[2px] overflow-hidden shadow-[inset_0_0_14px_rgba(0,212,255,0.06)]">
          <button
            onClick={() => toggleSection('mental')}
            className="w-full flex items-center justify-between p-3 sm:p-3.5 bg-white/5 hover:bg-white/10 transition-colors text-left"
          >
            <div className="flex items-center gap-2.5">
              <Brain className="w-4 h-4 text-[#9fd3ff]" />
              <span className="font-bold text-white text-xs sm:text-sm tracking-wider">
                Mental Training
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <span className={`text-xs font-bold ${mentalDone === mentalTotal && mentalTotal > 0 ? 'text-emerald-400' : 'text-[#9fd3ff]'}`}>
                [{mentalDone}/{mentalTotal}]
              </span>
              {expandedSections.mental ? (
                <ChevronUp className="w-3.5 h-3.5 text-white/50" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-white/50" />
              )}
            </div>
          </button>

          {expandedSections.mental && (
            <div className="anime-dropdown p-3 border-t border-white/20 bg-[#05101d]/90 space-y-2.5">
              <div className="p-3 border border-cyan-500/30 bg-[#07172b]/80 rounded-[2px] flex items-center justify-between gap-3 shadow-[0_0_10px_rgba(0,212,255,0.1)]">
                <div className="text-left">
                  <div className="text-xs font-bold text-white tracking-wide flex items-center gap-1.5">
                    <Brain className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Cognitive & Study Protocol Tasks</span>
                  </div>
                  <div className="text-[11px] text-[#9fd3ff] font-mono mt-0.5">
                    [{mentalDone}/{mentalTotal} Tasks Completed Today]
                  </div>
                </div>
                <button
                  onClick={() => {
                    systemSound.playClick();
                    navigate('/dailymental');
                  }}
                  className="py-1.5 px-4 sm:px-6 border-2 border-cyan-400 bg-cyan-950/80 hover:bg-cyan-900 text-cyan-300 hover:text-white font-mono text-xs font-bold tracking-wider rounded-[2px] shadow-[0_0_12px_rgba(0,212,255,0.3)] transition-all flex items-center justify-center gap-1.5 shrink-0"
                >
                  <span>[ ACCESS ]</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 2. PHYSICAL TRAINING */}
        <div className="border border-white/40 bg-[#061424]/80 rounded-[2px] overflow-hidden shadow-[inset_0_0_14px_rgba(0,212,255,0.06)]">
          <button
            onClick={() => toggleSection('physical')}
            className="w-full flex items-center justify-between p-3 sm:p-3.5 bg-white/5 hover:bg-white/10 transition-colors text-left"
          >
            <div className="flex items-center gap-2.5">
              <Dumbbell className="w-4 h-4 text-[#9fd3ff]" />
              <span className="font-bold text-white text-xs sm:text-sm tracking-wider">
                Physical Training
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              {optionalPhysical && physicalTotal === 0 ? (
                <span className="text-xs font-bold text-amber-300">[OPTIONAL]</span>
              ) : (
                <span className={`text-xs font-bold ${physicalDone === physicalTotal && physicalTotal > 0 ? 'text-emerald-400' : 'text-[#9fd3ff]'}`}>
                  [{physicalDone}/{physicalTotal}]
                </span>
              )}
              {expandedSections.physical ? (
                <ChevronUp className="w-3.5 h-3.5 text-white/50" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-white/50" />
              )}
            </div>
          </button>

          {expandedSections.physical && (
            <div className="anime-dropdown p-3 border-t border-white/20 bg-[#05101d]/90 space-y-2.5">
              <div className="p-3 border border-cyan-500/30 bg-[#07172b]/80 rounded-[2px] flex items-center justify-between gap-3 shadow-[0_0_10px_rgba(0,212,255,0.1)]">
                <div className="text-left">
                  <div className="text-xs font-bold text-white tracking-wide flex items-center gap-1.5">
                    <Dumbbell className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Kinetic Conditioning Protocols</span>
                  </div>
                  <div className="text-[11px] text-[#9fd3ff] font-mono mt-0.5">
                    [{physicalDone}/{physicalTotal} Tasks Completed Today]
                  </div>
                  {optionalPhysical?.systemLine && physicalTotal === 0 && (
                    <div className="text-[10px] text-amber-200/90 font-mono mt-1 leading-relaxed">{optionalPhysical.systemLine}</div>
                  )}
                </div>
                <button
                  onClick={() => {
                    systemSound.playClick();
                    navigate('/dailyphysical');
                  }}
                  className="py-1.5 px-4 sm:px-6 border-2 border-cyan-400 bg-cyan-950/80 hover:bg-cyan-900 text-cyan-300 hover:text-white font-mono text-xs font-bold tracking-wider rounded-[2px] shadow-[0_0_12px_rgba(0,212,255,0.3)] transition-all flex items-center justify-center gap-1.5 shrink-0"
                >
                  <span>[ ACCESS ]</span>
                </button>
              </div>

              <div className="p-3 border border-amber-500/30 bg-[#1c1405]/70 rounded-[2px] flex items-center justify-between gap-3 shadow-[0_0_10px_rgba(245,166,35,0.12)]">
                <div className="text-left">
                  <div className="text-xs font-bold text-white tracking-wide flex items-center gap-1.5">
                    <UtensilsCrossed className="w-3.5 h-3.5 text-amber-400" />
                    <span>Nutritional Intake Protocol</span>
                  </div>
                  <div className="text-[11px] text-amber-200/80 font-mono mt-0.5">
                    [{nutritionDone}/{nutritionTotal} Intakes Logged Today]
                  </div>
                </div>
                <button
                  onClick={() => {
                    systemSound.playClick();
                    navigate('/dailynutrition');
                  }}
                  className="py-1.5 px-4 sm:px-6 border-2 border-amber-400 bg-amber-950/70 hover:bg-amber-900 text-amber-300 hover:text-white font-mono text-xs font-bold tracking-wider rounded-[2px] shadow-[0_0_12px_rgba(245,166,35,0.3)] transition-all flex items-center justify-center gap-1.5 shrink-0"
                >
                  <span>[ ACCESS ]</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 3. SPIRITUAL TRAINING */}
        <div className="border border-white/40 bg-[#061424]/80 rounded-[2px] overflow-hidden shadow-[inset_0_0_14px_rgba(0,212,255,0.06)]">
          <button
            onClick={() => toggleSection('spiritual')}
            className="w-full flex items-center justify-between p-3 sm:p-3.5 bg-white/5 hover:bg-white/10 transition-colors text-left"
          >
            <div className="flex items-center gap-2.5">
              <Moon className="w-4 h-4 text-[#9fd3ff]" />
              <span className="font-bold text-white text-xs sm:text-sm tracking-wider">
                Spiritual Training
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <span className={`text-xs font-bold ${spiritualDone === spiritualTotal && spiritualTotal > 0 ? 'text-emerald-400' : 'text-[#9fd3ff]'}`}>
                [{spiritualDone}/{spiritualTotal}]
              </span>
              {expandedSections.spiritual ? (
                <ChevronUp className="w-3.5 h-3.5 text-white/50" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-white/50" />
              )}
            </div>
          </button>

          {expandedSections.spiritual && (
            <div className="anime-dropdown p-3 border-t border-white/20 bg-[#05101d]/90 space-y-2.5">
              <div className="p-3 border border-cyan-500/30 bg-[#07172b]/80 rounded-[2px] flex items-center justify-between gap-3 shadow-[0_0_10px_rgba(0,212,255,0.1)]">
                <div className="text-left">
                  <div className="text-xs font-bold text-white tracking-wide flex items-center gap-1.5">
                    <Moon className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Reflection & Discipline Protocols</span>
                  </div>
                  <div className="text-[11px] text-[#9fd3ff] font-mono mt-0.5">
                    [{spiritualDone}/{spiritualTotal} Tasks Completed Today]
                  </div>
                </div>
                <button
                  onClick={() => {
                    systemSound.playClick();
                    navigate('/dailyspiritual');
                  }}
                  className="py-1.5 px-4 sm:px-6 border-2 border-cyan-400 bg-cyan-950/80 hover:bg-cyan-900 text-cyan-300 hover:text-white font-mono text-xs font-bold tracking-wider rounded-[2px] shadow-[0_0_12px_rgba(0,212,255,0.3)] transition-all flex items-center justify-center gap-1.5 shrink-0"
                >
                  <span>[ ACCESS ]</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 4. TACTICAL TO-DOS (Optional Extra) — always shown, even at zero, so it's never
            silently invisible (unlike the old behavior, which hid the whole section including
            its header whenever there were no to-dos due today — indistinguishable from broken). */}
        <div className="border border-white/30 bg-[#061424]/60 rounded-[2px] overflow-hidden">
          <button
            onClick={() => toggleSection('todos')}
            className="w-full flex items-center justify-between p-3 bg-white/5 hover:bg-white/10 transition-colors text-left"
          >
            <div className="flex items-center gap-2.5">
              <ListChecks className="w-4 h-4 text-cyan-400" />
              <span className="font-bold text-white text-xs tracking-wider">
                Tactical To-Dos
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <span className={`text-xs font-bold ${todoTotal > 0 && todoDone === todoTotal ? 'text-emerald-400' : 'text-cyan-300'}`}>
                [{todoDone}/{todoTotal}]
              </span>
              {expandedSections.todos ? (
                <ChevronUp className="w-3.5 h-3.5 text-white/50" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-white/50" />
              )}
            </div>
          </button>

          {expandedSections.todos && (
            <div className="anime-dropdown p-2 sm:p-3 border-t border-white/20 space-y-2">
              {todoDone > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleClearCompletedTodos();
                  }}
                  className="w-full flex items-center justify-center gap-1.5 py-1.5 border border-white/20 text-white/50 hover:text-white hover:border-white/40 text-[10px] font-semibold tracking-wider rounded-[2px] transition-colors"
                >
                  <Trash2 className="w-3 h-3" />
                  CLEAR DONE
                </button>
              )}
              {todaysToDos.length === 0 ? (
                <p className="text-[11px] text-gray-500 text-center py-2">
                  [ No To-Dos due today — schedule a Gate Wave to see it here. ]
                </p>
              ) : (
                todaysToDos.map((todo) => {
                  const linked = findGateTaskByLinkedTodoId(todo.id);
                  const gateVerified =
                    todo.status !== 'completed' &&
                    linked &&
                    (linked.task.verification === 'report' || linked.task.verification === 'quiz');
                  return (
                    <div
                      key={todo.id}
                      onClick={() => handleToggleTodo(todo.id, todo.status)}
                      className="flex items-center justify-between p-2 border border-white/15 bg-white/5 hover:bg-white/10 cursor-pointer transition-all rounded-[2px] group"
                    >
                      <div className="min-w-0">
                        <span className={`text-xs ${todo.status === 'completed' ? 'line-through text-gray-500' : 'text-gray-200'}`}>
                          {todo.title}
                          {gateVerified && <span className="ml-1.5 text-[9px] text-amber-300/80">[ VERIFY ON GATE ]</span>}
                        </span>
                        {/* Every open Gate contributes its own active Wave's tasks to this same
                            list — two Gates sharing a theme (e.g. both about grip training)
                            would otherwise look like duplicated tasks with nothing to tell them
                            apart. */}
                        {todo.notes && (
                          <span className="block text-[9px] text-cyan-400/60 mt-0.5">{todo.notes}</span>
                        )}
                      </div>
                      {gateVerified ? (
                        <Lock className="w-3.5 h-3.5 text-amber-300/70 shrink-0" />
                      ) : (
                        <div
                          className={`w-4 h-4 border rounded-sm flex items-center justify-center transition-all shrink-0 ${
                            todo.status === 'completed'
                              ? 'border-cyan-300 bg-cyan-950/90 text-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.6)]'
                              : 'border-white/40 bg-black/60 text-transparent'
                          }`}
                        >
                          <Check className="w-3 h-3 stroke-[3]" />
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      <PartyStrip />

      {/* Warning Text: red penalty highlight */}
      <div className="text-center font-mono text-xs text-white/80 mb-5 leading-relaxed max-w-sm mx-auto">
        <div>WARNING: Failure to complete</div>
        <div>
          the daily quest will result in an appropriate{' '}
          <span className="text-red-400 font-bold tracking-wide">penalty.</span>
        </div>
      </div>

      {/* Bottom Action Button: Reward Claim */}
      <div className="flex flex-col items-center justify-center">
        <button
          onClick={handleClaimRewards}
          disabled={!allMandatoryCompleted || claimed}
          className={`w-12 h-12 border-2 rounded-[2px] flex items-center justify-center transition-all shadow-[0_0_15px_rgba(0,212,255,0.2)] ${
            claimed
              ? 'border-emerald-400/80 bg-emerald-950/60 text-emerald-300 shadow-[0_0_20px_rgba(52,211,153,0.6)] cursor-default'
              : allMandatoryCompleted
              ? 'border-white bg-[#061426] hover:bg-white/20 text-emerald-400 hover:scale-105 active:scale-95 shadow-[0_0_20px_rgba(52,211,153,0.5)] cursor-pointer'
              : 'border-white/30 bg-black/50 text-gray-500 cursor-not-allowed'
          }`}
          title={
            claimed
              ? 'Daily Protocol Rewards Claimed'
              : allMandatoryCompleted
              ? 'Claim Daily Protocol Rewards'
              : 'Complete all mandatory training goals first'
          }
        >
          <Check className="w-7 h-7 stroke-[3]" />
        </button>

        {claimed ? (
          <div className="mt-3 text-center font-mono text-xs text-emerald-400 anime-glow-text">
            REWARDS CLAIMED: STATUS RECOVERED • AP +3 • EXP +{clearXp}
            <button
              type="button"
              onClick={() => {
                systemSound.playClick();
                setReport(buildDailyReport(getUserProfile(), clearXp, todayKey));
                setShowRecoveryOverlay(true);
              }}
              className="block mx-auto mt-1 text-[10px] text-cyan-300 hover:text-white underline-offset-2 hover:underline"
            >
              [ VIEW DAILY REPORT ]
            </button>
          </div>
        ) : allMandatoryCompleted ? (
          <div className="mt-3 text-center font-mono text-xs text-cyan-300 anime-glow-text flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
            <span>DIRECTIVES SATISFIED. INITIATE REWARD EXTRACTION.</span>
          </div>
        ) : (
          <div className="mt-2 text-center font-mono text-[11px] text-white/50">
            [{completedMandatory} of {totalMandatory} directives fulfilled]
          </div>
        )}
      </div>

      {/* Holographic Full Status Recovery Notification Modal */}
      {/* Portalled to <body> — this whole window is rendered inside an .anime-dropdown/
          backdrop-blur card on the page that hosts it, which would otherwise silently trap
          this fixed-positioned overlay inside that card's own box instead of the real viewport
          (see BiometricsCalibrationModal.tsx for the full explanation). */}
      {showRecoveryOverlay && createPortal(
        <div className="modal-safe-pad fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-md animate-fade-in font-mono">
          <div className="relative max-w-[460px] w-full bg-[#0a1b2e] border-2 border-cyan-400 p-6 sm:p-8 rounded-[4px] shadow-[0_0_50px_rgba(0,212,255,0.7),inset_0_0_30px_rgba(0,212,255,0.2)] text-white text-center space-y-4 anime-dropdown">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-cyan-950/80 border border-cyan-400/80 rounded-full text-cyan-300 text-xs font-bold tracking-wider anime-glow-text">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              [ SYSTEM: DAILY REPORT ]
            </div>

            <h3 className="text-xl sm:text-2xl font-bold font-sans tracking-wide text-white anime-glow-text">
              DAILY QUEST CLEARED
            </h3>

            <div className="text-[11px] text-amber-200 font-bold tracking-wide">
              +{clearXp} EXP · +3 AP · STATUS FULLY RESTORED
            </div>

            {report && (
              <div className="text-xs text-gray-300 space-y-1.5 py-2 border-y border-white/20 text-left">
                <div className="flex items-center justify-between">
                  <span className="text-white/50">EXP TODAY</span>
                  <span className="font-bold text-cyan-200">+{report.expGained}</span>
                </div>
                {report.levelTo > report.levelFrom && (
                  <div className="flex items-center justify-between">
                    <span className="text-white/50">LEVEL</span>
                    <span className="font-bold text-amber-300">
                      {report.levelFrom} → {report.levelTo}
                    </span>
                  </div>
                )}
                {report.statGains.length > 0 && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-white/50 shrink-0">STATS</span>
                    <span className="font-bold text-emerald-300 text-right">
                      {report.statGains.map((g) => `${g.stat} +${g.gain}`).join(' · ')}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-white/50">CLEAR STREAK</span>
                  <span className="font-bold text-cyan-200">
                    {report.clearStreak} day{report.clearStreak === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="pt-1 text-[11px] text-white/80 leading-relaxed">{report.highlight}</div>
                <div className="text-[11px] text-white/50 leading-relaxed">{report.tomorrow}</div>
              </div>
            )}

            {reviewPending ? (
              <p className="text-[11px] text-cyan-300/80 animate-pulse">[ THEIA is reviewing your day… ]</p>
            ) : (
              <div className="space-y-1">
                {report?.verdictSource === 'ai' && (
                  <div className="text-[9px] tracking-[0.25em] text-cyan-300/70">THEIA&apos;S VERDICT</div>
                )}
                <p className="text-[11px] text-white/80 italic">"{report?.verdict || getClearLine(getTodayKeyLocal())}"</p>
              </div>
            )}
            {!reviewPending && report?.tomorrowVariable && (
              <p className="text-[10px] text-amber-200/90 leading-relaxed">
                TOMORROW&apos;S VARIABLE: {report.tomorrowVariable.text} (+{report.tomorrowVariable.bonusXp} EXP)
              </p>
            )}
            {hasRankBonus && (
              <p className="text-[11px] text-violet-200 font-bold tracking-wide">
                [BONUS DIRECTIVES UNLOCKED] The System has more for those who want it.
              </p>
            )}

            <button
              onClick={() => {
                systemSound.playClick();
                setShowRecoveryOverlay(false);
              }}
              className="w-full py-2 px-4 bg-cyan-500/20 hover:bg-cyan-500/35 border-2 border-cyan-400 text-cyan-200 text-xs font-bold rounded-[2px] shadow-[0_0_15px_rgba(0,212,255,0.4)] hover:shadow-[0_0_25px_rgba(0,212,255,0.7)] hover:scale-[1.02] active:scale-[0.98] transition-all"
            >
              [ CONFIRM AND DISMISS ]
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
export default SoloDailyQuestWindow;
