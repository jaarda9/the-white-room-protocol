/**
 * Penalty Quests — replaces the old flat -25 HP hit for a missed mandatory day with an
 * actual System-assigned consequence: remedial work for what was missed plus an After-Action
 * Review (the tasks are built in penalty-rules.ts, never by the AI). A single miss assigns one Penalty Quest; a streak
 * of PENALTY_DETOX_STREAK_THRESHOLD or more consecutive misses escalates it into a bigger,
 * multi-task Detox Protocol. Both block the Daily Quest HUD until cleared (see
 * SoloDailyQuestWindow.tsx) and apply a debuff (reduced XP, capped rest recovery) in the
 * meantime — lifted immediately on completion, not just at the next day boundary.
 *
 * Same AI + 0-token duality pattern as nutrition-lab.ts / gates.ts: the System always
 * assigns something, LLM or not.
 */
import { aiGatewayClient } from '@/lib/ai-gateway-client';
import { requestSync } from '@/lib/sync-signal';
import { removeSyncedKey } from '@/lib/synced-deletions';
import { getUserProfile, saveUserProfile, getHunterRank, getTodayKeyLocal, PENDING_PENALTY_ASSIGNMENT_KEY } from '@/lib/storage';
import { getMissedYesterday } from '@/lib/quest-content';
import { getCheckIn, trainingAdjustment } from '@/lib/readiness';
import {
  buildDetoxTasks,
  buildPenaltyTasks,
  buildSealSlipTasks,
  DEFAULT_SESSION_MINUTES,
  DETOX_BY_TIER,
  DETOX_TIER_BY_RANK,
  penaltyDeadlineMinutes,
  UNFIT_RELIEF_LABEL,
  type PenaltyTaskSpec,
} from '@/lib/penalty-rules';
import { truncateCleanly } from '@/lib/text-utils';
import type { HunterRank, PenaltyQuest, PenaltyQuestSource, PenaltyTask, UserProfile } from '@/lib/types';

export const ACTIVE_PENALTY_KEY = 'wrp_active_penalty_quest';
/** A second penalty that arrived while one was already active/blocking doesn't get dropped — it
 * waits here and gets promoted the moment the active one clears (see completePenaltyTask). This
 * is what actually keeps the 'daily' and 'seal' sources independent: each generates its own
 * quest on its own trigger, with its own difficulty scaling, and neither one silently overwrites
 * or cancels the other just because of unlucky timing. */
export const PENDING_PENALTY_QUEUE_KEY = 'wrp_pending_penalty_queue';
export const PENALTY_UPDATED_EVENT = 'wrp:penalty-updated';
/** Timestamp of the last fully-completed Penalty Quest — see restoreGenerationKeysFromSyncBlob
 * (synced-localstorage-keys.ts) for why this exists: ACTIVE_PENALTY_KEY syncs via a raw,
 * unconditional overwrite with no staleness check, so completing a quest locally and then
 * pulling before that completion has reached the server would otherwise paste the old,
 * pre-completion quest right back — reappearing even though it was just finished. The same
 * timestamp also filters PENDING_PENALTY_QUEUE_KEY on restore for the identical reason. */
export const PENALTY_LAST_CLEARED_AT_KEY = 'wrp_penalty_last_cleared_at';
/** Ids of Penalty Quests already cleared (newest last, capped) — synced, so every device removes
 * a penalty cleared on another one, instead of keeping (and re-uploading) its stale copy. */
export const PENALTY_CLEARED_IDS_KEY = 'wrp_penalty_cleared_ids';
const MAX_CLEARED_IDS = 50;

export const getClearedPenaltyIds = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(PENALTY_CLEARED_IDS_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

/** Set the instant a Penalty Quest/Detox Protocol generation starts, cleared the instant it
 * resolves (AI success or local fallback — either way, by the time this clears, a real quest
 * object exists). Exists purely so the UI (SoloDailyQuestWindow) can show a "generating" state
 * immediately instead of the quest area staying blank for however long the AI call takes — that
 * gap is the actual "delay between opening the app and the penalty quest appearing" this was
 * built to address. Deliberately not added to synced-localstorage-keys.ts: it's transient,
 * single-session UI state, not something that should ever cross devices. */
export const PENALTY_GENERATING_KEY = 'wrp_penalty_generating';
/** If a tab closes (crash, force-quit) mid-generation, the flag above would otherwise never get
 * cleared and the placeholder would spin forever on next load. Generous window — even a full
 * 429 retry-storm on the default retry budget resolves well within this. */
const PENALTY_GENERATING_STALE_MS = 5 * 60 * 1000;

export const getPenaltyGenerating = (): { source: PenaltyQuestSource } | null => {
  try {
    const raw = localStorage.getItem(PENALTY_GENERATING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { source: PenaltyQuestSource; startedAt: string };
    if (!parsed?.startedAt || Date.now() - new Date(parsed.startedAt).getTime() > PENALTY_GENERATING_STALE_MS) {
      localStorage.removeItem(PENALTY_GENERATING_KEY);
      return null;
    }
    return { source: parsed.source };
  } catch {
    return null;
  }
};

const setPenaltyGenerating = (source: PenaltyQuestSource): void => {
  try {
    localStorage.setItem(PENALTY_GENERATING_KEY, JSON.stringify({ source, startedAt: new Date().toISOString() }));
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PENALTY_UPDATED_EVENT));
  } catch {
    // ignore
  }
};

const clearPenaltyGenerating = (): void => {
  try {
    localStorage.removeItem(PENALTY_GENERATING_KEY);
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PENALTY_UPDATED_EVENT));
  } catch {
    // ignore
  }
};

/** Consecutive misses before a plain Penalty Quest escalates into the bigger Detox Protocol —
 * 'daily' source only; a Seal slip never escalates this way (see assignPenaltyForSealSlip). */
export const PENALTY_DETOX_STREAK_THRESHOLD = 3;

export const getActivePenaltyQuest = (): PenaltyQuest | null => {
  try {
    const raw = localStorage.getItem(ACTIVE_PENALTY_KEY);
    return raw ? (JSON.parse(raw) as PenaltyQuest) : null;
  } catch {
    return null;
  }
};

const saveActivePenaltyQuest = (quest: PenaltyQuest | null): void => {
  try {
    if (quest) {
      // Stamped once, when it becomes the active one (fresh, or promoted from the queue).
      const stamped = quest.activatedAt ? quest : { ...quest, activatedAt: new Date().toISOString() };
      localStorage.setItem(ACTIVE_PENALTY_KEY, JSON.stringify(stamped));
    } else {
      localStorage.removeItem(ACTIVE_PENALTY_KEY);
    }
    requestSync();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(PENALTY_UPDATED_EVENT));
    }
  } catch {
    // ignore
  }
};

export const getPendingPenaltyQueue = (): PenaltyQuest[] => {
  try {
    const raw = localStorage.getItem(PENDING_PENALTY_QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const savePendingPenaltyQueue = (queue: PenaltyQuest[]): void => {
  try {
    if (queue.length > 0) {
      localStorage.setItem(PENDING_PENALTY_QUEUE_KEY, JSON.stringify(queue));
    } else {
      localStorage.removeItem(PENDING_PENALTY_QUEUE_KEY);
    }
    requestSync();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(PENALTY_UPDATED_EVENT));
    }
  } catch {
    // ignore
  }
};

/**
 * The single point where a freshly-generated quest either becomes active immediately or queues
 * behind whatever's already active — this is what makes "two independent sources, neither one
 * drops the other" actually true, instead of just true in the common case where they never
 * collide. A quest's own `debuff` (fixed at generation time) is what takes effect, whether it
 * activates now or gets promoted later — see completePenaltyTask for the promotion side.
 */
const activateOrQueuePenaltyQuest = (quest: PenaltyQuest): void => {
  if (getActivePenaltyQuest()) {
    savePendingPenaltyQueue([...getPendingPenaltyQueue(), quest]);
    return;
  }
  saveActivePenaltyQuest(quest);
  saveUserProfile({ ...getUserProfile(), activeDebuff: quest.debuff });
};

/** Debuff severity by streak — first miss only dents XP; a repeat also caps how far rest can
 * recover; once it escalates to Detox the debuff is at its harshest until fully cleared.
 * 'daily' source only — see DEBUFF_BY_RANK for the 'seal' source's own scaling. */
const debuffForStreak = (streak: number): { xpMultiplier: number; recoveryCapMultiplier: number } => {
  if (streak >= PENALTY_DETOX_STREAK_THRESHOLD) return { xpMultiplier: 0.5, recoveryCapMultiplier: 0.65 };
  if (streak >= 2) return { xpMultiplier: 0.65, recoveryCapMultiplier: 0.85 };
  return { xpMultiplier: 0.85, recoveryCapMultiplier: 1 };
};

/** A Seal slip's debuff scales with that Seal's own Threat Rank instead of a miss streak — there
 * is no "streak" concept for a single slip event. Deliberately a wider spread than
 * debuffForStreak's three tiers (6 Ranks vs 3 streak tiers) since Threat Rank already has that
 * much granularity elsewhere (THREAT_TUNING in seals.ts). */
const DEBUFF_BY_RANK: Record<HunterRank, { xpMultiplier: number; recoveryCapMultiplier: number }> = {
  E: { xpMultiplier: 0.85, recoveryCapMultiplier: 1 },
  D: { xpMultiplier: 0.8, recoveryCapMultiplier: 0.95 },
  C: { xpMultiplier: 0.7, recoveryCapMultiplier: 0.9 },
  B: { xpMultiplier: 0.65, recoveryCapMultiplier: 0.85 },
  A: { xpMultiplier: 0.55, recoveryCapMultiplier: 0.75 },
  S: { xpMultiplier: 0.45, recoveryCapMultiplier: 0.65 },
};

// What a Penalty Quest asks is built in code (penalty-rules.ts): remedial work for what was missed,
// an After-Action Review, and Rank-scaled discipline. The AI only writes the title and narration,
// so it can never assign anything unsafe. Several narration variants per tier, picked at random,
// for when the AI is unreachable (common: the free-tier quota is often spent by late evening).
const PENALTY_TITLE_BY_RANK: Record<HunterRank, string> = {
  E: '[PENALTY QUEST: DISCIPLINE PROTOCOL]',
  D: '[PENALTY QUEST: DISCIPLINE PROTOCOL]',
  C: '[PENALTY QUEST: REMEDIAL PROTOCOL]',
  B: '[PENALTY QUEST: REMEDIAL PROTOCOL]',
  A: '[PENALTY QUEST: STANDARDS RESTORATION]',
  S: '[PENALTY QUEST: STANDARDS RESTORATION]',
};

const FALLBACK_PENALTY_FLAVOR_TEXTS: string[] = [
  'A directive went unanswered, Hunter. The System does not judge you for it. It requires you to close the gap before today begins.',
  'The standard was missed, not lowered. Repair what was left undone, review why, then return to the line.',
  'Every Hunter misses a day. What separates them is what happens next. The System has written your next steps.',
  'A lapse is information, not a verdict. Recover the lost ground, learn from it, and move on.',
];

const FALLBACK_DETOX_FLAVOR_TEXTS = [
  'Three days have slipped, Hunter. This is a pattern, not a lapse. The System is resetting your routine, not punishing you.',
  'The routine has broken down. The System intervenes to rebuild it: disconnect, focus, move, and plan the way back.',
];

const buildFallbackSealSlipFlavorTexts = (sealName: string): string[] => [
  `The Seal against "${sealName}" cracked, Hunter. A slip is data: find the cue, re-arm the plan, and hold the line.`,
  `"${sealName}" got through. The System does not ask for shame. It asks you to understand why, and to be ready next time.`,
];

const NARRATION_RULES = `Tone: demanding but never contemptuous, like a good drill instructor. Treat the miss as a standard
to restore, never as a verdict on the person. No insults, no words like "weak", "pathetic" or "surrender". Do not
describe danger. Do NOT add, change or invent tasks: the tasks are fixed and listed below.`;

const buildNarrationPrompt = (situation: string, rank: HunterRank, level: number, tasks: PenaltyTaskSpec[]): string => `
Role: The System, from Solo Leveling, narrating a Penalty Quest. ${situation}
Hunter: Rank ${rank}, Level ${level}.
${NARRATION_RULES}

The fixed tasks:
${tasks.map((t, i) => `${i + 1}. ${t.label}`).join('\n')}

Write:
1. title: a short System-style name in brackets, e.g. "[PENALTY QUEST: REMEDIAL PROTOCOL]".
2. flavorText: 2-3 sentences in the System's clinical-but-epic voice framing why these tasks matter.

Return ONLY valid JSON (no markdown): {"title":"...","flavorText":"..."}
`.trim();

interface RawNarration {
  title?: string;
  flavorText?: string;
}

const pickRandom = <T>(items: T[]): T => items[Math.floor(Math.random() * items.length)];

/** AI narration, or null. skipCache: the prompt is nearly static, and a cached answer would give
 * two penalties within the gateway's 1-hour cache window the exact same narration. */
const narrate = async (prompt: string): Promise<{ title: string; flavorText: string } | null> => {
  try {
    const res = await aiGatewayClient.completeJson<RawNarration>(prompt, {
      temperature: 0.7,
      maxTokens: 300,
      thinkingBudget: 0,
      providerOverride: 'lab',
      skipCache: true,
    });
    if (res?.title && res?.flavorText) {
      return {
        title: truncateCleanly(String(res.title).trim(), 80),
        flavorText: truncateCleanly(String(res.flavorText).trim(), 400),
      };
    }
  } catch (error) {
    console.warn('Penalty narration AI fallback to System template:', error);
  }
  return null;
};

const makeTasks = (specs: PenaltyTaskSpec[]): PenaltyTask[] =>
  specs.map((s) => ({ id: crypto.randomUUID(), label: s.label, completed: false, domain: s.domain }));

/** The Hunter's normal session length: their training program's, if they have one. */
const sessionMinutes = (): number => {
  try {
    const program = JSON.parse(localStorage.getItem('wrp_training_program') || 'null');
    const m = Number(program?.brief?.minutesPerSession);
    return Number.isFinite(m) && m > 0 ? m : DEFAULT_SESSION_MINUTES;
  } catch {
    return DEFAULT_SESSION_MINUTES;
  }
};

const generatePenaltyQuest = async (profile: UserProfile, streak: number): Promise<PenaltyQuest> => {
  const rank = getHunterRank(profile.level);
  const today = getTodayKeyLocal();
  const y = new Date();
  y.setDate(y.getDate() - 1);
  // Yesterday's workout was optional on a RED recovery day (readiness.ts): no remedial training for it.
  const recoveryYesterday = trainingAdjustment(getCheckIn(getTodayKeyLocal(y))) === 'recovery';
  const missed = getMissedYesterday(today).filter((k) => !(recoveryYesterday && k === 'physical'));
  const specs = buildPenaltyTasks(missed, rank, sessionMinutes());
  const situation = missed.length
    ? `The Hunter left mandatory directives unfinished yesterday (consecutive miss #${streak}).`
    : `The Hunter did not report to the System at all (consecutive miss #${streak}).`;
  const story = await narrate(buildNarrationPrompt(situation, rank, profile.level, specs));

  return {
    id: crypto.randomUUID(),
    kind: 'penalty',
    source: 'daily',
    title: story?.title ?? PENALTY_TITLE_BY_RANK[rank],
    flavorText: story?.flavorText ?? pickRandom(FALLBACK_PENALTY_FLAVOR_TEXTS),
    tasks: makeTasks(specs),
    assignedAt: new Date().toISOString(),
    deadlineMinutes: penaltyDeadlineMinutes(specs),
    difficultyRank: rank,
    streakAtAssignment: streak,
    origin: story ? 'ai' : 'system',
    debuff: debuffForStreak(streak),
  };
};

/**
 * Penalty Quest for a Seal slip, an independent source from the Daily Quest one: scaled by the
 * slipped Seal's own Threat Rank (not the Hunter's Rank or a streak), with its own debuff table
 * (DEBUFF_BY_RANK), and never escalating to a Detox Protocol. It shares the active-quest slot and
 * blocking UI, but never silently drops when that slot is taken (activateOrQueuePenaltyQuest).
 * Its tasks are never physical: a habit slip is answered by understanding the cue.
 */
export const assignPenaltyForSealSlip = async (sealName: string, threatRank: HunterRank): Promise<PenaltyQuest> => {
  const profile = getUserProfile();
  const rank = threatRank;
  const specs = buildSealSlipTasks(rank);

  setPenaltyGenerating('seal');
  let story: { title: string; flavorText: string } | null = null;
  try {
    story = await narrate(
      buildNarrationPrompt(
        `The Hunter's Seal against a named weakness ("${sealName}") just slipped. Frame it as a suppression failure to learn from.`,
        rank,
        profile.level,
        specs
      )
    );
  } finally {
    clearPenaltyGenerating();
  }

  const quest: PenaltyQuest = {
    id: crypto.randomUUID(),
    kind: 'penalty',
    source: 'seal',
    title: story?.title ?? '[PENALTY QUEST: SEAL BREACH]',
    flavorText: story?.flavorText ?? pickRandom(buildFallbackSealSlipFlavorTexts(sealName)),
    tasks: makeTasks(specs),
    assignedAt: new Date().toISOString(),
    deadlineMinutes: penaltyDeadlineMinutes(specs),
    difficultyRank: rank,
    streakAtAssignment: 1,
    origin: story ? 'ai' : 'system',
    debuff: DEBUFF_BY_RANK[rank],
    sourceDetail: sealName,
  };

  // Stacks alongside the Seal's own debuff (sealXpModifier, seals.ts) on purpose: that one is
  // about the specific weakness, this one is the System's broader consequence.
  activateOrQueuePenaltyQuest(quest);
  return quest;
};

const generateDetoxProtocol = async (profile: UserProfile, streak: number): Promise<PenaltyQuest> => {
  const rank = getHunterRank(profile.level);
  const specs = buildDetoxTasks(rank);
  const story = await narrate(
    buildNarrationPrompt(
      `The Hunter has missed ${streak} consecutive days of mandatory directives: a slide, not a single lapse. This is a Detox Protocol, a reset of their routine.`,
      rank,
      profile.level,
      specs
    )
  );

  return {
    id: crypto.randomUUID(),
    kind: 'detox',
    source: 'daily',
    title: story?.title ?? '[SYSTEM INTERVENTION: DETOX PROTOCOL]',
    flavorText: story?.flavorText ?? pickRandom(FALLBACK_DETOX_FLAVOR_TEXTS),
    tasks: makeTasks(specs),
    assignedAt: new Date().toISOString(),
    deadlineMinutes: DETOX_BY_TIER[DETOX_TIER_BY_RANK[rank]].deadlineMinutes,
    difficultyRank: rank,
    streakAtAssignment: streak,
    debuff: debuffForStreak(streak),
    origin: story ? 'ai' : 'system',
  };
};

/**
 * The Hunter declared themselves unfit for training: every unfinished physical task of the active
 * and queued penalties is waived (marked done, relabelled). Clears the active one if nothing is left.
 */
export const waivePhysicalPenaltyTasks = (): void => {
  const waive = (q: PenaltyQuest): PenaltyQuest => ({
    ...q,
    tasks: q.tasks.map((t) => (t.domain === 'physical' && !t.completed ? { ...t, label: UNFIT_RELIEF_LABEL, completed: true } : t)),
  });
  const queue = getPendingPenaltyQueue();
  if (queue.length) savePendingPenaltyQueue(queue.map(waive));
  const active = getActivePenaltyQuest();
  if (!active) return;
  const next = waive(active);
  const remaining = next.tasks.find((t) => !t.completed);
  if (remaining) {
    saveActivePenaltyQuest(next);
    return;
  }
  // Nothing left but the waived work: settle it through the normal path (streak reset, queue).
  const last = next.tasks.find((t) => t.label === UNFIT_RELIEF_LABEL);
  saveActivePenaltyQuest({ ...next, tasks: next.tasks.map((t) => (t === last ? { ...t, completed: false } : t)) });
  if (last) completePenaltyTask(last.id);
};

/**
 * Consumes PENDING_PENALTY_ASSIGNMENT_KEY (queued by storage.ts's applyVitalsRegeneration)
 * and assigns/escalates the active Penalty Quest accordingly. Call once from Dashboard.tsx —
 * kept out of storage.ts entirely since generation may call the AI gateway, and storage.ts
 * must stay free of that dependency (same reasoning as gates.ts/codex.ts).
 */
export const checkAndAssignPendingPenalty = async (): Promise<PenaltyQuest | null> => {
  let pending: { streak: number } | null = null;
  try {
    const raw = localStorage.getItem(PENDING_PENALTY_ASSIGNMENT_KEY);
    if (raw) pending = JSON.parse(raw);
  } catch {
    pending = null;
  }
  if (!pending || !(pending.streak > 0)) return null;

  // Consumed on every device, not just this one — otherwise the other device turns its copy
  // of the same missed day into a second, duplicate Penalty Quest.
  removeSyncedKey(PENDING_PENALTY_ASSIGNMENT_KEY);

  const profile = getUserProfile();
  const streak = pending.streak;
  const existing = getActivePenaltyQuest();
  const shouldBeDetox = streak >= PENALTY_DETOX_STREAK_THRESHOLD;

  // A 'daily'-sourced quest is ALREADY the active one — this new streak is the SAME ongoing debt
  // continuing, not an independent second one, so it escalates/refreshes in place rather than
  // queuing behind itself. A 'seal'-sourced quest occupying the slot is a genuinely different
  // debt, so it falls through to the general queue-or-activate path below instead.
  if (existing && existing.source === 'daily') {
    if (existing.kind === 'detox' || !shouldBeDetox) {
      saveUserProfile({ ...getUserProfile(), activeDebuff: debuffForStreak(streak) });
      return null;
    }
    setPenaltyGenerating('daily');
    try {
      const quest = await generateDetoxProtocol(profile, streak);
      saveActivePenaltyQuest(quest);
      saveUserProfile({ ...getUserProfile(), activeDebuff: quest.debuff });
      return quest;
    } finally {
      clearPenaltyGenerating();
    }
  }

  setPenaltyGenerating('daily');
  try {
    const quest = shouldBeDetox
      ? await generateDetoxProtocol(profile, streak)
      : await generatePenaltyQuest(profile, streak);
    activateOrQueuePenaltyQuest(quest);
    return quest;
  } finally {
    clearPenaltyGenerating();
  }
};

export const completePenaltyTask = (taskId: string): { cleared: boolean; quest: PenaltyQuest | null } => {
  const quest = getActivePenaltyQuest();
  if (!quest) return { cleared: false, quest: null };

  const updatedTasks = quest.tasks.map((t) => (t.id === taskId ? { ...t, completed: true } : t));
  const allDone = updatedTasks.every((t) => t.completed);

  if (allDone) {
    try {
      localStorage.setItem(PENALTY_LAST_CLEARED_AT_KEY, new Date().toISOString());
      const ids = getClearedPenaltyIds().filter((id) => id !== quest.id);
      localStorage.setItem(PENALTY_CLEARED_IDS_KEY, JSON.stringify([...ids, quest.id].slice(-MAX_CLEARED_IDS)));
    } catch {
      // ignore — worst case, loses the anti-reappearance protection for this one completion
    }

    const profile = getUserProfile();
    // Only a 'daily'-sourced quest's completion resets the miss streak — a 'seal'-sourced quest
    // paying off has nothing to do with that counter, and shouldn't silently reset it.
    const streakReset = quest.source === 'daily' ? { missedQuestStreak: 0 } : {};

    // Debt paid in full — promote whatever's next in line (a different debt that arrived while
    // this one was active) instead of just clearing everything, so it doesn't get silently lost.
    const [next, ...rest] = getPendingPenaltyQueue();
    if (next) {
      savePendingPenaltyQueue(rest);
      saveActivePenaltyQuest(next);
      saveUserProfile({ ...profile, ...streakReset, activeDebuff: next.debuff });
    } else {
      saveActivePenaltyQuest(null);
      saveUserProfile({ ...profile, ...streakReset, activeDebuff: undefined });
    }

    return { cleared: true, quest: { ...quest, tasks: updatedTasks } };
  }

  const updated = { ...quest, tasks: updatedTasks };
  saveActivePenaltyQuest(updated);
  return { cleared: false, quest: updated };
};
