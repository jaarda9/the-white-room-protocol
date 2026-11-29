/**
 * Gates — player-declared mid/long-term real-life goals (weeks to months), distinct from
 * Daily Quests (reset every day) and To-Dos (single tasks due one day). Phase 1: manual
 * creation + a milestone checklist + clearing. Later phases layer on THEIA-assessed Rank,
 * rank-gated access, loot on clear, and a real deadline/Breach consequence.
 */
import { aiGatewayClient } from '@/lib/ai-gateway-client';
import { getEquippedTitleEffect } from '@/lib/titles';
import {
  getUserProfile,
  saveUserProfile,
  addXP,
  getTodayKeyLocal,
  getHunterVitals,
  consumePhysicalEnergy,
  consumeMentalEnergy,
  addToDo,
  getToDos,
  saveToDos,
  rescheduleToDoToToday,
} from '@/lib/storage';
import { addSkillLedgerEntry, getSkillLedger, isSkillCategory, reinforceSkill, type SkillCategory } from '@/lib/skill-ledger';
import type { Attributes, HunterRank } from '@/lib/types';
import { requestSync } from '@/lib/sync-signal';
import { GATE_TOMBSTONES_KEY, gateContentKey, mergeTombstones } from '@/lib/gate-sync';
import { AAR_XP, PLAN_XP, type GateAAR, type MissionPlan } from '@/lib/mission-plan';

export const GATES_KEY = 'wrp_gates';
export const GATES_UPDATED_EVENT = 'wrp:gates-updated';

export const ATTRIBUTE_ORDER: Array<keyof Attributes> = ['STR', 'AGI', 'VIT', 'INT', 'PER', 'WIS'];
const PHYSICAL_ATTRIBUTES: Array<keyof Attributes> = ['STR', 'AGI', 'VIT'];
export const isAttribute = (v: unknown): v is keyof Attributes =>
  typeof v === 'string' && ATTRIBUTE_ORDER.includes(v as keyof Attributes);

/** Keyword heuristic used both as the 0-token assessment path and as a safety net whenever
 * the AI omits/mangles an attribute — never leaves a Wave or Gate unclassified. */
const ATTRIBUTE_KEYWORDS: Record<keyof Attributes, string[]> = {
  STR: ['lift', 'strength', 'push-up', 'pushup', 'squat', 'bench', 'deadlift', 'pull-up', 'pullup', 'muscle', 'weightlift', 'gym'],
  AGI: ['run', 'sprint', 'flip', 'jump', 'agility', 'dash', 'dance', 'flexib', 'stretch', 'sport', 'acrobat', 'parkour', 'martial'],
  VIT: ['endurance', 'stamina', 'diet', 'nutrition', 'marathon', 'swim', 'cardio', 'hydrate', 'health', 'cycling', 'weight loss'],
  INT: ['study', 'learn', 'code', 'program', 'read', 'math', 'exam', 'course', 'language', 'book', 'write', 'research', 'certif'],
  PER: ['talk', 'speak', 'social', 'network', 'present', 'pitch', 'interview', 'charisma', 'negotiate', 'date', 'friend', 'conversation'],
  WIS: ['meditate', 'reflect', 'journal', 'mindful', 'discipline', 'habit', 'plan', 'strategy', 'focus', 'routine', 'patience'],
};

export const guessAttributeFromText = (text: string, fallback: keyof Attributes): keyof Attributes => {
  const lower = text.toLowerCase();
  let best: keyof Attributes = fallback;
  let bestScore = 0;
  (Object.keys(ATTRIBUTE_KEYWORDS) as Array<keyof Attributes>).forEach((attr) => {
    const score = ATTRIBUTE_KEYWORDS[attr].filter((kw) => lower.includes(kw)).length;
    if (score > bestScore) {
      bestScore = score;
      best = attr;
    }
  });
  return best;
};

/** Same keyword-heuristic idea as ATTRIBUTE_KEYWORDS, for the Skill Ledger category a
 * player-created Gate's assessment can't get from the AI path (0-token fallback, or the AI
 * call failing). Defaults to 'skill' — the safest guess, and what every Gate landed as before
 * this categorization existed at all, so an unrecognized Gate's behavior doesn't change. */
const SKILL_CATEGORY_KEYWORDS: Record<SkillCategory, string[]> = {
  subject: ['learn', 'study', 'understand', 'course', 'language', 'exam', 'certif', 'read about', 'research', 'knowledge', 'theory'],
  habit: ['daily', 'routine', 'consistency', 'consistent', 'habit', 'discipline', 'every day', 'sleep', 'wake', 'journal'],
  technique: ['technique', 'method', 'form', 'practice', 'refine', 'negotiat', 'breath', 'de-escalat', 'communicat'],
  skill: [],
};

export const guessCategoryFromText = (text: string): SkillCategory => {
  const lower = text.toLowerCase();
  let best: SkillCategory = 'skill';
  let bestScore = 0;
  (Object.keys(SKILL_CATEGORY_KEYWORDS) as SkillCategory[]).forEach((cat) => {
    const score = SKILL_CATEGORY_KEYWORDS[cat].filter((kw) => lower.includes(kw)).length;
    if (score > bestScore) {
      bestScore = score;
      best = cat;
    }
  });
  return best;
};

export interface GateTask {
  id: string;
  label: string;
  completed: boolean;
  completedAt?: string;
  /** A To-Do this task was scheduled as, so it shows up in the daily flow instead of only
   * living on this page. Completing that To-Do auto-completes this task (see GateDetail.tsx). */
  linkedTodoId?: string;
  /** How this task gets marked done — undefined/'checkbox' is today's behavior for every
   * player-created Gate. 'report'/'quiz' are chain-Gate-only (see chain-gates.ts): a written
   * report THEIA grades, or a quiz question, replacing a bare self-reported checkbox. */
  verification?: 'checkbox' | 'report' | 'quiz';
  /** The player's written submission, for verification: 'report' tasks. */
  reportText?: string;
  /** 0-100 — THEIA's read on this task's report/quiz quality, feeding the Gate's effortLog. */
  assessedEffort?: number;
  /** A generic stand-in written when THEIA couldn't be reached; replaced by real tasks (if still
   * unfinished) the next time THEIA is available — see upgradePlaceholderTasks. */
  placeholder?: boolean;
}

export interface GateMilestone {
  id: string;
  label: string;
  /** A short overview line for the checkpoint as a whole — from THEIA's suggestion, or left
   * blank for a manual Wave. The day-to-day "how" now lives in tasks below. */
  hint?: string;
  /** Derived, not directly toggled — true once every task is completed (see
   * completeGateTask()). A Wave is a checkpoint; tasks are the real unit of work. Always
   * non-empty once reached: generated the moment this Wave becomes the active one (see
   * generateWaveTasks() in GateDetail.tsx) — never left permanently un-broken-down. */
  tasks: GateTask[];
  completed: boolean;
  completedAt?: string;
  /** Which attribute this specific Wave's activity trains — THEIA-classified at assessment
   * time (or heuristically guessed if the Gate was never assessed), independent of the
   * Gate's own primaryAttribute. A "read about nutrition" Wave inside a fitness Gate trains
   * INT, not STR. Drives the small hidden attribute-point reward on completion. */
  attribute: keyof Attributes;
  /** Set the first time this Wave's completion reward is paid out — prevents farming XP/points
   * by completing/uncompleting its tasks repeatedly. */
  rewardsGranted?: boolean;
}

/** 'breached' means the deadline passed while still open — it does NOT lock the Gate; it can
 * still be worked on and cleared later, same as a Solo Leveling dungeon break doesn't erase
 * the dungeon. It's a permanent mark on the record, not a dead end. */
export type GateStatus = 'active' | 'cleared' | 'breached';

export interface Gate {
  id: string;
  title: string;
  description: string;
  rank: HunterRank;
  /** What "cleared" actually means — required at creation so a Gate can't be un-clearable. */
  bossCondition: string;
  /** Which attribute this campaign trains — determines where the clear-reward Blessing lands. */
  primaryAttribute: keyof Attributes;
  milestones: GateMilestone[];
  status: GateStatus;
  createdAt: string;
  /** Derived from the declared duration estimate at creation — the Gate's clock. Player-created
   * Gates: createdAt + DURATION_DAYS[duration]. THEIA chain-Gates: always createdAt + 7 calendar
   * days flat, regardless of chainDurationDays (see chain-gates.ts). */
  targetDate: string;
  clearedAt?: string;
  breachedAt?: string;
  /** undefined/'player' = today's behavior (manually created via GateCreationModal). THEIA
   * autonomously spawns 'theia-chain' Gates — see chain-gates.ts. Every existing Gate-processing
   * function ignores this field and keeps working unchanged for both kinds. */
  origin?: 'player' | 'theia-chain';
  /** What this Gate teaches once cleared — do (skill), learn (subject), repeat (habit), or
   * practice (technique). For theia-chain Gates this also drives which verification mode its
   * tasks use; for player-created Gates it's THEIA's assessment-time judgment (assessGate),
   * used only to sort the Skill Ledger entry written on clear — it has no effect on tasks. */
  chainCategory?: 'skill' | 'subject' | 'habit' | 'technique';
  /** theia-chain only: THEIA-assessed content length in days (3-6) — one Wave per day. Not the
   * same as the Gate's deadline, which is always a flat 7 days regardless of this number. */
  chainDurationDays?: number;
  /** theia-chain only: stable across the whole ongoing chain (many Gates over time), distinct
   * from this Gate instance's own id. */
  chainId?: string;
  /** theia-chain only: 1st/2nd/3rd... Gate in this chain. */
  chainIndex?: number;
  /** theia-chain only: per-day engagement/quality signal feeding the effort-based rest-days
   * calculation on clear (see chain-gates.ts's computeChainEffortScore). */
  effortLog?: ChainEffortDay[];
  /** The Skill Ledger entry (skill-ledger.ts) this Gate's assessment chose to build on, if THEIA
   * judged one to be a natural prerequisite — set at assessment time (assessAndGenerateChainGate
   * for theia-chain, assessGate for player-created), read back at clear time to give the new
   * Ledger entry a real `parentIds` link instead of always landing as an unconnected root. */
  builtOnSkillId?: string;
  /** theia-chain only: set when THEIA judged this Directive to be revisiting/deepening a skill
   * ALREADY in the Ledger, rather than teaching something new — mutually exclusive with
   * builtOnSkillId (that creates a new child node; this strengthens an existing one instead).
   * Read back at clear time (clearChainGate) to call reinforceSkill() instead of adding a
   * duplicate entry for what's really the same skill practiced again. */
  reinforceSkillId?: string;
  /** ms timestamp of the last change, stamped by saveGates — a pull merges Gate by Gate and
   * the newer copy wins (see gate-sync.ts). */
  updatedAt?: number;
  /** Player Gates: set once their unfinished tasks were moved to THEIA report verification. */
  reportVerified?: boolean;
  /** theia-chain: Task / Conditions / Standard. The final day is graded GO / NO-GO against the
   * standard (chain-gates.ts). Directives assigned before this existed have none. */
  tcs?: { conditions: string; standard: string };
  /** Mission plan: intent, risks, PACE (mission-plan.ts). Player Gates only. */
  missionPlan?: MissionPlan;
  /** After-Action Review written when the Gate was cleared or breached (latest one). */
  aar?: GateAAR;
  /** Times a breached Gate was given a new deadline. The breach stays on the record. */
  replans?: number;
  /** When the last re-plan happened, and how many Waves were done then (phase lines restart). */
  replannedAt?: string;
  wavesDoneAtReplan?: number;
  /** One-time EXP for the first mission plan / AAR (edits never re-grant it). */
  planRewarded?: boolean;
  aarRewarded?: boolean;
}

/** One day's engagement record inside a chain-Gate's effortLog. `engaged` alone (no report/quiz
 * that day) still counts toward the consistency term of the effort score; `qualityScore` only
 * exists on days where a report or quiz was actually graded — it's a derived summary (the
 * average of `taskScores`), kept as its own field so computeChainEffortScore doesn't need to
 * know about the per-task shape underneath. */
export interface ChainEffortDay {
  dateKey: string;
  engaged: boolean;
  qualityScore?: number;
  /** Latest quality score per task id graded today, keyed by task. A RESUBMISSION of the same
   * task (e.g. after a rejected report, or retrying a failed quiz) overwrites its own entry
   * here instead of blending with its earlier failed attempt — while a DIFFERENT task graded
   * later the same day still adds its own key and genuinely averages in alongside it. */
  taskScores?: Record<string, number>;
}

/** Backward-compat migration: Gates created before per-Wave tasks existed have milestones
 * with no `tasks` field at all — every `.map`/`.length`/`.findIndex` on that throws. Applied
 * on every read so nothing downstream (Dashboard, GateDetail, codex.ts, ...) ever has to
 * special-case an old-shape Gate. */
let gatesMigrated = false;
const normalizeGate = (raw: any): Gate => {
  const milestones = Array.isArray(raw?.milestones) ? raw.milestones : [];
  const fallbackAttr = isAttribute(raw?.primaryAttribute) ? raw.primaryAttribute : 'STR';
  // Player Gates get the same THEIA verification as THEIA's own: unfinished checkbox tasks of
  // an open player Gate become report-verified, once. Finished tasks stay as they were.
  const upgradeTasks = raw?.origin !== 'theia-chain' && raw?.status !== 'cleared' && !raw?.reportVerified;
  if (upgradeTasks) gatesMigrated = true;
  return {
    ...raw,
    ...(upgradeTasks ? { reportVerified: true } : {}),
    milestones: milestones.map((m: any) => {
      if (Array.isArray(m?.tasks)) {
        if (!upgradeTasks) return m;
        return {
          ...m,
          tasks: m.tasks.map((t: any) =>
            !t?.completed && (!t?.verification || t.verification === 'checkbox') ? { ...t, verification: 'report' } : t
          ),
        };
      }
      gatesMigrated = true;
      return {
        ...m,
        tasks: [],
        attribute: isAttribute(m?.attribute) ? m.attribute : guessAttributeFromText(`${m?.label || ''} ${m?.hint || ''}`, fallbackAttr),
      };
    }),
  };
};

export const getGates = (): Gate[] => {
  try {
    const raw = localStorage.getItem(GATES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];

    gatesMigrated = false;
    const normalized = parsed.map(normalizeGate);
    if (gatesMigrated) {
      // Persist the migrated shape so this doesn't need re-normalizing (or re-triggering a
      // save) on every subsequent read — a one-time, silent upgrade.
      try {
        localStorage.setItem(GATES_KEY, JSON.stringify(normalized));
      } catch {
        // ignore — the in-memory normalized copy below is still correct for this session
      }
    }
    return normalized;
  } catch {
    return [];
  }
};

export const getGateById = (gateId: string): Gate | null => {
  return getGates().find((g) => g.id === gateId) || null;
};

/**
 * Persists the Gate list. Gates that are new or changed since the stored copy get a fresh
 * `updatedAt`, so a later pull merges Gate by Gate instead of replacing the list (gate-sync.ts),
 * and the change is pushed right away instead of waiting for some unrelated save.
 */
export const saveGates = (gates: Gate[]): void => {
  try {
    let previous: Map<string, string> = new Map();
    try {
      const raw = JSON.parse(localStorage.getItem(GATES_KEY) || '[]');
      if (Array.isArray(raw)) previous = new Map(raw.filter((g: any) => g?.id).map((g: any) => [g.id, gateContentKey(g)]));
    } catch {
      // unreadable: every Gate counts as changed
    }
    const now = Date.now();
    const stamped = gates.map((g) => (previous.get(g.id) === gateContentKey(g) && g.updatedAt ? g : { ...g, updatedAt: now }));
    localStorage.setItem(GATES_KEY, JSON.stringify(stamped));
    requestSync();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(GATES_UPDATED_EVENT));
    }
  } catch {
    // ignore
  }
};

/** Days granted for each declared duration estimate — generous relative to the estimate
 * itself (roughly 1.5x), since this is the actual clock a Breach is judged against, not
 * just a label. */
const DURATION_DAYS: Record<GateDuration, number> = {
  '<2w': 21,
  '2-4w': 42,
  '1-3m': 135,
  '3-6m': 270,
  '6-12m': 545,
  '12m+': 730,
};

export interface CreateGateMilestoneInput {
  label: string;
  hint?: string;
  /** THEIA's per-Wave classification from assessment, when available — see GateMilestone. */
  attribute?: keyof Attributes;
}

export interface CreateGateInput {
  title: string;
  description: string;
  rank: HunterRank;
  bossCondition: string;
  primaryAttribute: keyof Attributes;
  milestones: CreateGateMilestoneInput[];
  duration: GateDuration;
  /** THEIA's assessment-time judgment (assessGate) of what this Gate will teach once cleared,
   * and which existing Skill Ledger entry it naturally continues, if any — see Gate.chainCategory
   * / Gate.builtOnSkillId. Both optional: a Gate submitted without ever being (re-)assessed after
   * an edit still creates fine, it just lands as an unconnected 'skill' entry on clear. */
  chainCategory?: SkillCategory;
  builtOnSkillId?: string;
}

/** A Gate needs a real breakdown to exist at all — this is the enforced minimum. */
export const MIN_GATE_MILESTONES = 2;

export const createGate = (input: CreateGateInput): Gate => {
  const targetDate = new Date();
  targetDate.setDate(targetDate.getDate() + (DURATION_DAYS[input.duration] || 90));

  const gate: Gate = {
    id: crypto.randomUUID(),
    title: input.title.trim().slice(0, 120) || 'Unnamed Gate',
    description: input.description.trim().slice(0, 800),
    rank: input.rank,
    bossCondition: input.bossCondition.trim().slice(0, 300),
    primaryAttribute: input.primaryAttribute,
    milestones: input.milestones
      .map((m) => ({ label: m.label.trim(), hint: m.hint?.trim(), attribute: m.attribute }))
      .filter((m) => m.label.length > 0)
      .slice(0, 10)
      .map((m) => ({
        id: crypto.randomUUID(),
        label: m.label.slice(0, 160),
        hint: m.hint ? m.hint.slice(0, 200) : undefined,
        // Empty until this Wave becomes the active one — generateWaveTasks() fills it in then
        // (see GateDetail.tsx). Every Wave gets tasks eventually, just not all at once.
        tasks: [],
        completed: false,
        // THEIA classifies each Wave during assessment; a Wave created (or added) without
        // ever being assessed still gets a real attribute via the same keyword heuristic
        // used by the 0-token path, so nothing is ever left unclassified.
        attribute: isAttribute(m.attribute) ? m.attribute : guessAttributeFromText(`${m.label} ${m.hint || ''}`, input.primaryAttribute),
      })),
    status: 'active',
    createdAt: new Date().toISOString(),
    targetDate: targetDate.toISOString(),
    chainCategory: input.chainCategory,
    builtOnSkillId: input.builtOnSkillId,
  };

  const gates = getGates();
  saveGates([gate, ...gates]);
  return gate;
};

/** Small, deliberately modest per-Wave payout — real feedback without letting a multi-Wave
 * Gate out-earn what the equivalent effort would pay through Daily Quests/To-Dos. Attribute
 * points land in the same hidden accumulatedPoints pool as everything else (see storage.ts),
 * only surfacing as a visible stat on the next level-up — same economy, not a separate one. */
const WAVE_XP_BY_RANK: Record<HunterRank, number> = { E: 15, D: 25, C: 40, B: 65, A: 100, S: 160 };
const WAVE_ATTR_POINTS_BY_RANK: Record<HunterRank, number> = { E: 1, D: 1, C: 1, B: 2, A: 2, S: 2 };

export interface WaveReward {
  xpAwarded: number;
  attribute: keyof Attributes;
  attributePoints: number;
  vitalsMessage: string;
}

const grantWaveReward = (gate: Gate, milestone: GateMilestone): WaveReward => {
  const attributePoints = WAVE_ATTR_POINTS_BY_RANK[gate.rank];
  const attribute = milestone.attribute;

  // 'light' intensity — a single Wave is one step of a larger campaign, not a full workout;
  // the real cost already happened out in the world before this checkbox was clicked.
  const vitalsResult = PHYSICAL_ATTRIBUTES.includes(attribute)
    ? consumePhysicalEnergy(getUserProfile(), 'light')
    : consumeMentalEnergy(getUserProfile(), 'light');

  // Title Effect: Dungeon Conqueror boosts XP specifically from Wave clears — see titles.ts.
  const waveXpMultiplier = getEquippedTitleEffect(vitalsResult.profile.title).gateWaveXpMultiplier ?? 1;
  const xpAwarded = Math.round(WAVE_XP_BY_RANK[gate.rank] * waveXpMultiplier);

  const withPoints = {
    ...vitalsResult.profile,
    accumulatedPoints: {
      ...vitalsResult.profile.accumulatedPoints,
      [attribute]: (vitalsResult.profile.accumulatedPoints[attribute] || 0) + attributePoints,
    },
  };
  saveUserProfile(addXP(withPoints, xpAwarded, 'general'));

  return { xpAwarded, attribute, attributePoints, vitalsMessage: vitalsResult.message };
};

/**
 * Toggles one task inside a Wave. A Wave's own `completed` is derived here, not set directly
 * — the moment every task in it is done, the Wave clears and its (one-time) reward pays out;
 * un-completing a task afterward un-clears the Wave display but never claws back a reward
 * already granted (rewardsGranted stays true).
 */
export const toggleGateTask = (
  gateId: string,
  milestoneId: string,
  taskId: string
): { gates: Gate[]; reward: WaveReward | null } => {
  const gates = getGates();
  const gate = gates.find((g) => g.id === gateId);
  const milestone = gate?.milestones.find((m) => m.id === milestoneId);
  const task = milestone?.tasks.find((t) => t.id === taskId);
  if (!gate || !milestone || !task) return { gates, reward: null };

  const completingTask = !task.completed;
  const newTasks = milestone.tasks.map((t) =>
    t.id === taskId
      ? { ...t, completed: completingTask, completedAt: completingTask ? new Date().toISOString() : undefined }
      : t
  );
  const waveNowComplete = newTasks.length > 0 && newTasks.every((t) => t.completed);
  // Only ever pays out once per Wave, on the transition into fully-complete — toggling tasks
  // back and forth afterward cannot re-farm it.
  const shouldGrantReward = waveNowComplete && !milestone.completed && !milestone.rewardsGranted;

  const updatedMilestone: GateMilestone = {
    ...milestone,
    tasks: newTasks,
    completed: waveNowComplete,
    completedAt: waveNowComplete ? new Date().toISOString() : undefined,
    rewardsGranted: milestone.rewardsGranted || shouldGrantReward,
  };

  const updated = gates.map((g) =>
    g.id !== gateId
      ? g
      : { ...g, milestones: g.milestones.map((m) => (m.id === milestoneId ? updatedMilestone : m)) }
  );
  saveGates(updated);

  // Reflect completion onto the linked To-Do (if any) so it doesn't sit forever showing as
  // outstanding in Tactical To-Dos once the actual task is genuinely done — this is the
  // opposite direction from the existing GateDetail.tsx reconciliation effect (which completes
  // the Gate task when its To-Do is checked). No XP/reward is granted here: completeToDo()
  // pays out the To-Do's own small XP bonus, which would double up with whatever this task's
  // own completion/Wave-clear path already pays — this only ever changes the To-Do's display
  // status. Only ever fires on completing (not un-completing), same reasoning as
  // rewardsGranted above never clawing back.
  if (completingTask && task.linkedTodoId) {
    const todos = getToDos();
    const linkedTodo = todos.find((t) => t.id === task.linkedTodoId);
    if (linkedTodo && linkedTodo.status === 'active') {
      saveToDos(
        todos.map((t) =>
          t.id === task.linkedTodoId ? { ...t, status: 'completed' as const, completedAt: new Date().toISOString() } : t
        )
      );
    }
  }

  const reward = shouldGrantReward ? grantWaveReward(gate, updatedMilestone) : null;
  return { gates: updated, reward };
};

// ---------------------------------------------------------------------------------------------
// Pacing — shared by THEIA directives and player-declared Gates
// ---------------------------------------------------------------------------------------------

const dayKeyToLocalDate = (key: string): Date => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** How many Waves are left to clear. */
export const getWavesRemaining = (gate: Gate): number => gate.milestones.filter((m) => !m.completed).length;

/**
 * Calendar days left until the deadline, counting today as a full remaining day
 * (today=day6/deadline=day7 -> 2; today=day7 -> 1). Compares local day-keys, not timestamps,
 * so a Gate created at 11pm doesn't have its deadline maths thrown off by time-of-day.
 */
export const getDaysRemainingUntilDeadline = (gate: Gate): number => {
  const todayKey = getTodayKeyLocal();
  const deadlineKey = getTodayKeyLocal(new Date(gate.targetDate));
  const diffDays = Math.round(
    (dayKeyToLocalDate(deadlineKey).getTime() - dayKeyToLocalDate(todayKey).getTime()) / 86_400_000
  );
  return Math.max(0, diffDays + 1);
};

/** A Wave whose tasks aren't generated yet is counted at this many tasks (AI gives 3-5). */
const ESTIMATED_TASKS_PER_WAVE = 3;

/**
 * Days of work left at the normal pace. A THEIA directive clears one Wave per day; a player
 * Gate clears one task per day (the next Wave opens the day after the previous one, which is
 * also a new task day), so it's the number of unfinished tasks, estimating Waves not yet
 * broken down.
 */
export const getDaysOfWorkLeft = (gate: Gate): number => {
  if (gate.origin === 'theia-chain') return getWavesRemaining(gate);
  return gate.milestones
    .filter((m) => !m.completed)
    .reduce((sum, m) => sum + (m.tasks.length > 0 ? m.tasks.filter((t) => !t.completed).length : ESTIMATED_TASKS_PER_WAVE), 0);
};

/**
 * Sprint Protocol: unlocks every task of the current Wave (and lifts the Wave cooldown) once
 * it's mathematically impossible to finish before the deadline at the normal pace. Recomputed
 * on every call, never stored, so it turns on/off by itself as days pass. Open Gates only — a
 * Breached Gate has no deadline left to race.
 */
export const isSprintMode = (gate: Gate): boolean => {
  if (gate.status !== 'active') return false;
  return getDaysOfWorkLeft(gate) > getDaysRemainingUntilDeadline(gate);
};

/**
 * The Wave-to-Wave cooldown, for every Gate: the Wave at `index` stays locked until the calendar
 * day after the previous Wave was cleared, so finishing a Wave can't cascade straight into the
 * next one in the same sitting. Lifted during Sprint Protocol.
 */
export const isWaveDayLocked = (gate: Gate, index: number): boolean => {
  if (index <= 0) return false;
  if (isSprintMode(gate)) return false;
  const prev = gate.milestones[index - 1];
  if (!prev?.completed || !prev.completedAt) return false;
  return getTodayKeyLocal() === getTodayKeyLocal(new Date(prev.completedAt));
};

/**
 * A task is unlocked the moment it becomes the Wave's active one: instantly if it's the
 * first task, or starting the calendar day AFTER the previous task's completion — never the
 * same day, so clearing "Day 1" can't immediately cascade into "Day 2" in one sitting (the
 * same anti-speedrun reasoning as the Wave-level sequential reveal, one layer deeper). A
 * skipped/incomplete task never force-advances — it just stays active indefinitely.
 *
 * This day-boundary rule assumes a Wave is meant to span several real days — true for a
 * player-created Gate (weeks to months), but NOT for a theia-chain Gate, where a whole Wave IS
 * one day and its 3-5 generated tasks are meant to be that day's checklist, done together (see
 * chain-gates.ts's isChainWaveLocked, which adds an equivalent day-gate between Waves instead).
 * Applying this same per-task gate to a chain-Gate's multi-task Wave would silently stretch one
 * "day" across several real days before the next Wave could even start — undermining the whole
 * point of the fixed 7-day deadline. `taskLevelDayGate` lets chain-Gates opt out of it.
 *
 * @param sprintMode theia-chain only (see chain-gates.ts's isSprintMode) — when true, every
 * task in the Wave is unlocked regardless of the day-boundary rule below. Activates only once
 * it's mathematically impossible to still finish at the normal one-task-per-day pace before the
 * chain-Gate's deadline. Omitted/false preserves today's exact behavior for every player-created
 * Gate — zero regression risk.
 * @param taskLevelDayGate theia-chain Gates pass false — every task in the active Wave is then
 * unlocked together instead of one-per-day. Defaults to true (today's exact behavior) for every
 * player-created Gate.
 */
export const isGateTaskUnlocked = (
  tasks: GateTask[],
  index: number,
  sprintMode = false,
  taskLevelDayGate = true
): boolean => {
  if (index <= 0) return true;
  if (sprintMode) return true;
  if (!taskLevelDayGate) return true;
  const prev = tasks[index - 1];
  if (!prev.completed || !prev.completedAt) return false;
  return getTodayKeyLocal() !== getTodayKeyLocal(new Date(prev.completedAt));
};

export interface UnlockedGateTask {
  gate: Gate;
  milestone: GateMilestone;
  task: GateTask;
}

/**
 * Keeps each active Gate's current task's To-Do fresh: creates it the instant a task
 * unlocks (no manual "schedule" step), and rolls its due date forward to today each day it
 * stays incomplete so a skipped task never silently falls out of Tactical To-Dos. Idempotent
 * — safe to call from both Dashboard.tsx (once per app load, for daily-flow visibility) and
 * GateDetail.tsx (on its own mount, for a direct visit before Dashboard ever ran it).
 */
/**
 * Schedules every currently-unlocked, incomplete task of the active Wave as a Tactical To-Do —
 * for a player-created Gate that's still just the single next task (day-gated one at a time),
 * but for a chain-Gate ALL of the Wave's tasks at once, since they're all meant to be that day's
 * checklist (see isGateTaskUnlocked's taskLevelDayGate param). Report/quiz-verified tasks are
 * scheduled too now (so they're visible in the daily list, per player feedback), but their
 * linked To-Do can't actually be checked off directly — SoloDailyQuestWindow.tsx's
 * handleToggleTodo intercepts and redirects to the Gate page instead, so this never reopens the
 * "tick the checkbox to skip THEIA's grading" exploit.
 */
export const syncActiveGateTasks = (): UnlockedGateTask[] => {
  const gates = getGates();
  const today = getTodayKeyLocal();
  const newlyUnlocked: UnlockedGateTask[] = [];
  let anyChange = false;

  const updated = gates.map((g) => {
    if (g.status === 'cleared') return g;
    const activeIndex = g.milestones.findIndex((m) => !m.completed);
    const activeMilestone = activeIndex >= 0 ? g.milestones[activeIndex] : undefined;
    if (!activeMilestone || activeMilestone.tasks.length === 0) return g;
    // The Wave cleared today keeps the next one closed until tomorrow — don't put its tasks in
    // today's To-Dos either.
    if (isWaveDayLocked(g, activeIndex)) return g;

    const taskLevelDayGate = g.origin !== 'theia-chain';
    const sprint = isSprintMode(g);
    let milestoneChanged = false;

    const newTasks = activeMilestone.tasks.map((task, index) => {
      if (task.completed) return task;
      if (!isGateTaskUnlocked(activeMilestone.tasks, index, sprint, taskLevelDayGate)) return task;

      if (!task.linkedTodoId) {
        // notes carries which Gate this came from — every open Gate contributes its active
        // Wave's tasks to the same daily list (by design: syncActiveGateTasks doesn't skip a
        // Gate just because another one is also active), so two Gates sharing a theme can
        // otherwise look like duplicated tasks with nothing to tell them apart.
        const todo = addToDo({
          title: task.label,
          notes: `Gate: ${g.title}`,
          dueDate: today,
          origin: 'user',
          xp: 10,
          hiddenRewards: {},
        });
        anyChange = true;
        milestoneChanged = true;
        newlyUnlocked.push({ gate: g, milestone: activeMilestone, task });
        return { ...task, linkedTodoId: todo.id };
      }

      // Already scheduled — roll it forward if it fell behind (a skipped day).
      const linkedTodo = getToDos().find((t) => t.id === task.linkedTodoId);
      if (linkedTodo && linkedTodo.status === 'active' && linkedTodo.dueDate !== today) {
        rescheduleToDoToToday(linkedTodo.id);
      }
      return task;
    });

    if (!milestoneChanged) return g;
    return {
      ...g,
      milestones: g.milestones.map((m) => (m.id === activeMilestone.id ? { ...m, tasks: newTasks } : m)),
    };
  });

  if (anyChange) saveGates(updated);
  return newlyUnlocked;
};

/** Reverse lookup for a To-Do's originating Gate task — used by SoloDailyQuestWindow.tsx to
 * intercept a checkbox click on a report/quiz-verified task before it can bypass grading. */
export const findGateTaskByLinkedTodoId = (
  todoId: string
): { gate: Gate; milestone: GateMilestone; task: GateTask } | null => {
  for (const gate of getGates()) {
    for (const milestone of gate.milestones) {
      const task = milestone.tasks.find((t) => t.linkedTodoId === todoId);
      if (task) return { gate, milestone, task };
    }
  }
  return null;
};

/**
 * Persists THEIA's (or the 0-token fallback's) generated tasks onto a Wave the first time it
 * becomes the active one — see generateWaveTasks() and GateDetail.tsx. Meant to run exactly
 * once per Wave (GateDetail.tsx only calls it while `tasks.length === 0`), but if it ever runs
 * a second time for the same Wave — e.g. two GateDetail mounts racing to generate before either
 * had written yet — this fully REPLACES the task array with a fresh, differently-worded set.
 * Any To-Do already scheduled for the discarded tasks (syncActiveGateTasks) would otherwise
 * orphan forever: still sitting in Tactical To-Dos, linked to a task id the Gate no longer has,
 * looking exactly like duplicated tasks. Clean those up here too, same reasoning as deleteGate.
 */
export const setWaveTasks = (gateId: string, milestoneId: string, tasks: GateTask[]): Gate[] => {
  const gates = getGates();
  const gate = gates.find((g) => g.id === gateId);
  const oldMilestone = gate?.milestones.find((m) => m.id === milestoneId);
  const incomingTaskIds = new Set(tasks.map((t) => t.id));
  const orphanedTodoIds = (oldMilestone?.tasks || [])
    .filter((t) => !incomingTaskIds.has(t.id))
    .map((t) => t.linkedTodoId)
    .filter((id): id is string => Boolean(id));

  const updated = gates.map((g) =>
    g.id !== gateId
      ? g
      : { ...g, milestones: g.milestones.map((m) => (m.id === milestoneId ? { ...m, tasks } : m)) }
  );
  saveGates(updated);

  if (orphanedTodoIds.length > 0) {
    const orphanedSet = new Set(orphanedTodoIds);
    saveToDos(getToDos().filter((t) => !orphanedSet.has(t.id)));
  }

  return updated;
};

/** Records that a task was scheduled as a To-Do — GateDetail.tsx reconciles completion. */
export const linkGateTaskToTodo = (gateId: string, milestoneId: string, taskId: string, todoId: string): Gate[] => {
  const gates = getGates();
  const updated = gates.map((g) => {
    if (g.id !== gateId) return g;
    return {
      ...g,
      milestones: g.milestones.map((m) =>
        m.id === milestoneId
          ? { ...m, tasks: m.tasks.map((t) => (t.id === taskId ? { ...t, linkedTodoId: todoId } : t)) }
          : m
      ),
    };
  });
  saveGates(updated);
  return updated;
};

/**
 * Phase 4: clearing a Gate drops something permanent, not just a number that vanishes into
 * a pool — a small permanent stat Blessing on the Gate's primary attribute, a re-selectable
 * Title named after the campaign itself, and an XP payout scaled to the Rank.
 */
const BLESSING_BY_RANK: Record<HunterRank, number> = { E: 1, D: 1, C: 2, B: 2, A: 3, S: 4 };
const XP_BY_RANK: Record<HunterRank, number> = { E: 150, D: 250, C: 400, B: 650, A: 1000, S: 1600 };
/** Varies the earned-title suffix by Rank so it isn't the same flat "X Conqueror" every time. */
const TITLE_SUFFIX_BY_RANK: Record<HunterRank, string> = {
  E: 'Initiate',
  D: 'Breaker',
  C: 'Conqueror',
  B: 'Vanquisher',
  A: 'Sovereign',
  S: 'Transcendent',
};

export interface GateClearReward {
  xpAwarded: number;
  blessingAttribute: keyof Attributes;
  blessingAmount: number;
  titleUnlocked: string;
}

export const clearGate = (gateId: string): { gates: Gate[]; reward: GateClearReward } | null => {
  const gates = getGates();
  const gate = gates.find((g) => g.id === gateId);
  if (!gate || gate.status === 'cleared') return null;

  const updated = gates.map((g) =>
    g.id === gateId ? { ...g, status: 'cleared' as GateStatus, clearedAt: new Date().toISOString() } : g
  );
  saveGates(updated);

  const profile = getUserProfile();
  // Title Effect: Demon Slayer adds a bonus point on top of the Blessing — checked against
  // whatever title is equipped right now, before this clear overwrites it below. See titles.ts.
  const demonSlayerBonus = getEquippedTitleEffect(profile.title).gateClearBonusAttributePoint ?? 0;
  const blessingAmount = BLESSING_BY_RANK[gate.rank] + demonSlayerBonus;
  const xpAwarded = XP_BY_RANK[gate.rank];
  const titleUnlocked = `${gate.title} ${TITLE_SUFFIX_BY_RANK[gate.rank]}`;

  const blessedProfile = {
    ...profile,
    visibleStats: {
      ...profile.visibleStats,
      [gate.primaryAttribute]: (profile.visibleStats[gate.primaryAttribute] || 10) + blessingAmount,
    },
    unlockedTitles: [...(profile.unlockedTitles || []), titleUnlocked],
    title: titleUnlocked,
  };
  const finalProfile = addXP(blessedProfile, xpAwarded, 'general');
  saveUserProfile(finalProfile);

  // Chain-Gates already write their own, richer Ledger entry in chain-gates.ts's
  // clearChainGate (real effort score, THEIA-judged branch parent) — this would double it.
  // A player-created Gate has none of that day-by-day tracking, so proficiency is a flat
  // rank-based estimate instead: clearing a whole self-declared campaign (weeks to months, not
  // a 3-6 day directive) is real, sustained proof of the skill regardless of Rank, so even the
  // lowest Rank starts from a respectable baseline rather than 0. category/builtOnSkillId DO
  // carry over from assessGate the same way chain-Gates do, though — same Ledger, same THEIA
  // judgment call, just a different proficiency formula feeding into it.
  if (gate.origin !== 'theia-chain') {
    const PROFICIENCY_BY_RANK: Record<HunterRank, number> = { E: 50, D: 60, C: 70, B: 80, A: 90, S: 100 };
    // Like THEIA directives, graded effort counts: THEIA's report/quiz scores (effortLog) are
    // averaged with the rank baseline. A Gate with no graded work keeps the baseline.
    const graded = (gate.effortLog || []).filter((d) => typeof d.qualityScore === 'number');
    const avgQuality = graded.length
      ? graded.reduce((sum, d) => sum + (d.qualityScore || 0), 0) / graded.length
      : PROFICIENCY_BY_RANK[gate.rank];
    const proficiency = Math.max(1, Math.min(100, Math.round((PROFICIENCY_BY_RANK[gate.rank] + avgQuality) / 2)));
    addSkillLedgerEntry({
      name: gate.title,
      category: gate.chainCategory || 'skill',
      parentIds: gate.builtOnSkillId ? [gate.builtOnSkillId] : [],
      taughtByChainGateId: gate.id,
      taughtByChainId: '',
      proficiency,
      description: gate.description,
    });

    // Same passive-reinforcement idea as clearChainGate: a Gate built on an existing Ledger
    // entry also exercises that foundation, not just the new entry it creates.
    if (gate.builtOnSkillId) {
      reinforceSkill(gate.builtOnSkillId, Math.max(1, Math.round(proficiency * 0.1)));
    }
  }

  return {
    gates: updated,
    reward: { xpAwarded, blessingAttribute: gate.primaryAttribute, blessingAmount, titleUnlocked },
  };
};

const BREACH_FATIGUE_PENALTY = 20;
/** A real, weeks-to-months-long commitment missed its deadline — rare enough, and weighty
 * enough, that a genuine HP cost belongs here rather than on daily friction. */
const BREACH_HP_PENALTY = 12;

/**
 * Phase 5: the clock. Call once per app load (Dashboard) rather than baking this into
 * getGates() itself, so a plain read never has side effects. Marks any active Gate whose
 * targetDate has passed as "breached" — a permanent mark on the record and a one-time
 * fatigue + HP nudge, but NOT a lock: a breached Gate can still be worked on and cleared
 * later, same as a dungeon break doesn't erase the dungeon.
 */
export const checkAndApplyGateBreaches = (): Gate[] => {
  const gates = getGates();
  const now = Date.now();
  const newlyBreached: Gate[] = [];

  const updated = gates.map((g) => {
    if (g.status === 'active' && new Date(g.targetDate).getTime() < now) {
      const breached: Gate = { ...g, status: 'breached', breachedAt: new Date().toISOString() };
      newlyBreached.push(breached);
      return breached;
    }
    return g;
  });

  if (newlyBreached.length === 0) return [];

  saveGates(updated);

  try {
    const profile = getUserProfile();
    const vitals = getHunterVitals(profile);
    const fatigue = Math.min(100, (profile.fatigue ?? 0) + BREACH_FATIGUE_PENALTY * newlyBreached.length);
    const hpFloor = Math.max(15, Math.floor(vitals.hp.max * 0.15));
    const hp = Math.max(hpFloor, vitals.hp.current - BREACH_HP_PENALTY * newlyBreached.length);
    saveUserProfile({ ...profile, fatigue, hp: { current: hp, max: vitals.hp.max } });
  } catch {
    // ignore — the breach record is what matters most; the fatigue/HP nudge is secondary
  }

  return newlyBreached;
};

// ---------------------------------------------------------------------------------------------
// Mission planning (mission-plan.ts): plan, After-Action Review, re-plan
// ---------------------------------------------------------------------------------------------

const updateGate = (gateId: string, change: (g: Gate) => Gate): Gate | null => {
  const gates = getGates();
  const gate = gates.find((g) => g.id === gateId);
  if (!gate) return null;
  const next = change(gate);
  saveGates(gates.map((g) => (g.id === gateId ? next : g)));
  return next;
};

/** Saves the mission plan. Returns the EXP granted (the first plan only), or null. */
export const saveMissionPlan = (gateId: string, plan: MissionPlan): { gate: Gate; xp: number } | null => {
  let xp = 0;
  const gate = updateGate(gateId, (g) => {
    if (!g.planRewarded) xp = PLAN_XP;
    return { ...g, missionPlan: plan, planRewarded: true };
  });
  if (!gate) return null;
  if (xp) saveUserProfile(addXP(getUserProfile(), xp, 'mental'));
  return { gate, xp };
};

/** Saves the After-Action Review. Returns the EXP granted (the first AAR of this Gate only). */
export const saveGateAAR = (gateId: string, aar: GateAAR): { gate: Gate; xp: number } | null => {
  let xp = 0;
  const gate = updateGate(gateId, (g) => {
    if (!g.aarRewarded) xp = AAR_XP;
    return { ...g, aar, aarRewarded: true };
  });
  if (!gate) return null;
  if (xp) saveUserProfile(addXP(getUserProfile(), xp, 'mental'));
  return { gate, xp };
};

/**
 * A breached Gate gets a new deadline and is active again. The breach stays on the record
 * (breachedAt, the monthly Codex count); a re-plan needs the breach AAR first, so the new plan is
 * built on what went wrong.
 */
export const replanGate = (gateId: string, target: Date): Gate | null =>
  updateGate(gateId, (g) =>
    g.status !== 'breached' || !g.aar
      ? g
      : {
          ...g,
          status: 'active',
          targetDate: target.toISOString(),
          replans: (g.replans || 0) + 1,
          // Phase lines restart from here, over the Waves still open (mission-plan.ts gatePhaseLines).
          replannedAt: new Date().toISOString(),
          wavesDoneAtReplan: g.milestones.filter((m) => m.completed).length,
        }
  );

/**
 * Gates cleared/breached within a given YYYY-MM (local calendar, matching getMonthlyRollup's
 * day boundary in storage.ts) — used by the Hunter Codex's monthly recap.
 */
export const getGateStatsForMonth = (monthKey: string): { cleared: Gate[]; breached: Gate[] } => {
  const gates = getGates();
  const inMonth = (iso?: string) => Boolean(iso) && getTodayKeyLocal(new Date(iso!)).slice(0, 7) === monthKey;
  return {
    cleared: gates.filter((g) => g.status === 'cleared' && inMonth(g.clearedAt)),
    breached: gates.filter((g) => inMonth(g.breachedAt)),
  };
};

export const deleteGate = (gateId: string): Gate[] => {
  const gate = getGates().find((g) => g.id === gateId);
  // Tombstone first: a pull can never bring this Gate back, and an abandoned THEIA directive's
  // topic is remembered so it isn't assigned again (see chain-gates.ts).
  if (gate) {
    try {
      const tombstones = mergeTombstones(localStorage.getItem(GATE_TOMBSTONES_KEY), {
        [gate.id]: { at: Date.now(), title: gate.title, origin: gate.origin || 'player', chainId: gate.chainId, chainIndex: gate.chainIndex },
      });
      localStorage.setItem(GATE_TOMBSTONES_KEY, JSON.stringify(tombstones));
    } catch {
      // storage full: the Gate is still removed locally
    }
  }
  const updated = getGates().filter((g) => g.id !== gateId);
  saveGates(updated);

  // Any task scheduled as a real To-Do (see syncActiveGateTasks) would otherwise orphan there
  // forever — nothing left to ever mark it complete "properly," and nothing left to reconcile
  // it against once the Gate it belonged to is gone.
  const linkedTodoIds = new Set(
    (gate?.milestones || []).flatMap((m) => m.tasks.map((t) => t.linkedTodoId).filter((id): id is string => Boolean(id)))
  );
  if (linkedTodoIds.size > 0) {
    saveToDos(getToDos().filter((t) => !linkedTodoIds.has(t.id)));
  }

  return updated;
};

export const RANK_ORDER: HunterRank[] = ['E', 'D', 'C', 'B', 'A', 'S'];

/**
 * Phase 2: THEIA assesses a drafted Gate instead of the player self-ranking it, and pushes
 * back on a vague Boss condition rather than silently accepting an un-clearable goal.
 * Same duality pattern as nutrition-lab.ts / codex.ts: an AI path plus a 0-token fallback.
 */
export type GateDuration = '<2w' | '2-4w' | '1-3m' | '3-6m' | '6-12m' | '12m+';

export const DURATION_LABELS: Record<GateDuration, string> = {
  '<2w': 'Under 2 weeks',
  '2-4w': '2-4 weeks',
  '1-3m': '1-3 months',
  '3-6m': '3-6 months',
  '6-12m': '6-12 months',
  '12m+': 'Over a year',
};

const DURATION_FALLBACK_RANK: Record<GateDuration, HunterRank> = {
  '<2w': 'E',
  '2-4w': 'D',
  '1-3m': 'C',
  '3-6m': 'B',
  '6-12m': 'A',
  '12m+': 'S',
};

export interface GateAssessmentInput {
  title: string;
  description: string;
  bossCondition: string;
  duration: GateDuration;
  /** Currently drafted waves (label only) — THEIA classifies each one's attribute in the
   * same order, rather than only the ones it suggests itself. */
  milestones?: Array<{ label: string }>;
}

export interface SuggestedMilestone {
  label: string;
  /** One concrete sentence on how to actually do it — not just a checkbox title. */
  hint: string;
  /** Which attribute this specific wave's activity trains — see GateMilestone.attribute. */
  attribute: keyof Attributes;
}

export interface GateAssessment {
  rank: HunterRank;
  rationale: string;
  /** THEIA's thematic rephrasing of the player's raw title (e.g. "backflip" -> "The Aerial
   * Reversal Trial") — applied automatically, never left as an opt-in suggestion. */
  refinedTitle?: string;
  bossConditionOk: boolean;
  bossConditionFeedback?: string;
  /** Always offered when the AI path runs, not just when bossConditionOk is false — a
   * concrete-but-clunky condition can still get a cleaner, more thematic phrasing. */
  refinedBossCondition?: string;
  /** Which attribute the Gate as a whole trains, read from its actual nature rather than
   * self-selected — applied automatically, same as refinedTitle. */
  primaryAttribute: keyof Attributes;
  /** Per-Wave attribute classification for the waves already drafted at assessment time,
   * same order as GateAssessmentInput.milestones. */
  existingWaveAttributes: Array<keyof Attributes>;
  suggestedMilestones: SuggestedMilestone[];
  origin: 'ai' | 'system';
  /** What clearing this Gate will teach, for the Skill Ledger entry written on clear — see
   * Gate.chainCategory. Always set (defaults to 'skill'), same fallback every chain-Gate uses. */
  category: SkillCategory;
  /** Resolved against the Ledger THEIA was shown, same as chain-gates.ts's builtOnSkillId —
   * set only when THEIA judged this Gate a natural continuation of one specific entry. */
  builtOnSkillId?: string;
}

const isRank = (v: unknown): v is HunterRank => typeof v === 'string' && RANK_ORDER.includes(v as HunterRank);

/** Waves per timeframe for the 0-token proposal (same spacing idea as the AI guide below). */
const FALLBACK_WAVE_COUNT: Record<GateDuration, number> = { '<2w': 3, '2-4w': 3, '1-3m': 4, '3-6m': 5, '6-12m': 6, '12m+': 6 };
const FALLBACK_WAVE_PLAN: Array<{ label: string; hint: string }> = [
  { label: 'Foundations', hint: 'Learn the basics and set up what you need to start.' },
  { label: 'Steady practice', hint: 'Build a regular routine around the core of the goal.' },
  { label: 'Raise the difficulty', hint: 'Push past the comfortable level with harder sessions.' },
  { label: 'Fix weak points', hint: 'Find what still fails and train it on purpose.' },
  { label: 'Full rehearsal', hint: 'Attempt a complete version of the finish line in practice.' },
  { label: 'Final push', hint: 'Prepare for and attempt the Boss Condition itself.' },
];

/** Generic but usable Waves when THEIA can't be reached (or returned too few). Always ≥ MIN. */
export const buildFallbackWaves = (input: GateAssessmentInput, primaryAttribute: keyof Attributes): SuggestedMilestone[] => {
  const count = Math.max(MIN_GATE_MILESTONES, FALLBACK_WAVE_COUNT[input.duration] || 4);
  // Keep the first and the last steps, drop from the middle for shorter Gates.
  const plan =
    count >= FALLBACK_WAVE_PLAN.length
      ? FALLBACK_WAVE_PLAN
      : [...FALLBACK_WAVE_PLAN.slice(0, count - 1), FALLBACK_WAVE_PLAN[FALLBACK_WAVE_PLAN.length - 1]];
  return plan.map((w) => ({ label: w.label, hint: w.hint, attribute: primaryAttribute }));
};

/** A finish line built from the goal itself when the Hunter left it empty. */
const goalAsBossCondition = (input: GateAssessmentInput): string => {
  const goal = input.title.trim().replace(/[.!]+$/, '');
  return goal ? `Accomplish the goal: ${goal}.`.slice(0, 300) : '';
};

const buildFallbackAssessment = (input: GateAssessmentInput): GateAssessment => {
  const providedBoss = input.bossCondition.trim();
  const wordCount = providedBoss.split(/\s+/).filter(Boolean).length;
  // An empty finish line is not "vague": the Hunter left it to the System, which uses the goal.
  const bossConditionOk = !providedBoss || wordCount >= 4;
  const primaryAttribute = guessAttributeFromText(`${input.title} ${input.description} ${input.bossCondition}`, 'STR');
  return {
    rank: DURATION_FALLBACK_RANK[input.duration] || 'C',
    rationale: `Precision estimate based on declared scope (${DURATION_LABELS[input.duration]}).`,
    bossConditionOk,
    bossConditionFeedback: bossConditionOk
      ? undefined
      : 'Too short to be a verifiable finish line — state exactly what "cleared" looks like.',
    refinedBossCondition: providedBoss ? undefined : goalAsBossCondition(input),
    primaryAttribute,
    existingWaveAttributes: (input.milestones || []).map((m) => guessAttributeFromText(m.label, primaryAttribute)),
    suggestedMilestones: buildFallbackWaves(input, primaryAttribute),
    origin: 'system',
    // No Ledger read here — the 0-token path stays genuinely 0-token, and a plain keyword
    // guess can't sensibly judge "is this a continuation of something already taught" anyway.
    category: guessCategoryFromText(`${input.title} ${input.description} ${input.bossCondition}`),
  };
};

interface RawGateAssessment {
  rank?: string;
  rationale?: string;
  refinedTitle?: string;
  bossConditionOk?: boolean;
  bossConditionFeedback?: string;
  refinedBossCondition?: string;
  primaryAttribute?: string;
  category?: string;
  builtOnSkillName?: string;
  existingWaveAttributes?: string[];
  suggestedMilestones?: Array<{ label?: string; hint?: string; attribute?: string }>;
}

/** How many Wave checkpoints actually make sense across a Gate's declared timeline — a
 * 6-12 month Gate with 4 checkpoints total is far too sparse; each checkpoint gets its own
 * lazily-generated task list now, so this stays modest even for long Gates. */
const WAVE_COUNT_GUIDE_BY_DURATION: Record<GateDuration, string> = {
  '<2w': '3-4 waves',
  '2-4w': '3-4 waves',
  '1-3m': '4-5 waves',
  '3-6m': '5-6 waves',
  '6-12m': '6-7 waves',
  '12m+': '7-8 waves',
};

const buildAssessmentPrompt = (input: GateAssessmentInput, alreadyTaught: string[]): string => {
  const existingWaves = (input.milestones || []).filter((m) => m.label.trim().length > 0);
  const existingWavesBlock =
    existingWaves.length > 0
      ? existingWaves.map((m, i) => `${i + 1}. "${m.label}"`).join('\n')
      : '(none drafted yet)';
  const waveCountGuide = WAVE_COUNT_GUIDE_BY_DURATION[input.duration] || '4-5 waves';
  const taughtBlock = alreadyTaught.length > 0 ? alreadyTaught.join(', ') : '(nothing yet)';

  return `
Role: Solo Leveling System Analyst THEIA, assessing a Hunter's self-declared Gate (a personal real-life goal, not a dungeon).
Goal, in the Hunter's own words: "${input.title}"
Description: ${input.description || '(none provided)'}
Estimated duration: ${DURATION_LABELS[input.duration]}
Draft Boss Condition (the stated finish line): ${
    input.bossCondition.trim()
      ? `"${input.bossCondition}"`
      : '(none given — the Hunter leaves it to you: write one concrete, verifiable finish line for this goal in refinedBossCondition, and set bossConditionOk to true)'
  }
Existing draft waves (assign each one an attribute, in this exact order):
${existingWavesBlock}

Already recorded in this Hunter's Skill Ledger — do NOT restate one of these as a new entry;
prefer branching from one if this Gate is a genuine continuation of it: ${taughtBlock}

Assess six things:
1. Rank (E, D, C, B, A, or S) based on scope/difficulty/duration — E is trivial/days, S is life-changing/1yr+.
2. A thematic rephrasing of the Gate's name in the System's voice — Hunters do not name their own Gates
   "backflip", the System designates them ("The Aerial Reversal Trial"). Keep it short (under 6 words),
   evocative, and clearly still about the same goal — do not invent a different goal.
3. Whether the Boss Condition is concrete and verifiable (not vague like "get better at X"), AND a
   cleaner, more thematic rephrasing of it regardless — even a concrete condition can read better.
4. primaryAttribute: which single attribute (STR, AGI, VIT, INT, PER, or WIS) the Gate as a whole
   trains, judged from its real nature — e.g. flips/sports/coordination is AGI, raw lifting/strength
   is STR, endurance/health/diet is VIT, study/language/coding is INT, social/public speaking is PER,
   discipline/mindfulness/habit-building is WIS.
5. For every existing draft wave listed above (same order, same count) AND for each of your suggested
   new waves — aim for the existing waves plus enough new ones to reach roughly ${waveCountGuide} total,
   spaced sensibly across the full ${DURATION_LABELS[input.duration]} timeline, not clustered at the
   start — assign the single attribute that WAVE's specific activity trains, which can differ from the
   Gate's own primaryAttribute (e.g. a fitness Gate's "read about recovery science" wave trains INT,
   not STR). Each suggested wave also needs a short label AND one concrete overview sentence of what
   this checkpoint covers (day-to-day tasks are generated separately, later, once the Hunter actually
   reaches each wave — this is just the checkpoint itself). This is the whole point of the request — a
   Hunter should not open a Gate with too few checkpoints to actually track a long campaign.
6. category: which Skill Ledger bucket clearing this Gate ultimately represents — "skill" (a
   practical hands-on ability), "subject" (a body of knowledge), "habit" (a repeated behavior/
   consistency), or "technique" (a specific refined method). If clearing this Gate is a genuine,
   specific continuation of ONE entry already recorded above, set "builtOnSkillName" to that
   entry's EXACT name as listed — otherwise omit it entirely (most Gates should NOT set this;
   a loose thematic similarity is not enough).

Return ONLY valid JSON (no markdown):
{"rank":"C","rationale":"one clinical sentence in the System's voice","refinedTitle":"...","bossConditionOk":true,"bossConditionFeedback":"","refinedBossCondition":"...","primaryAttribute":"AGI","existingWaveAttributes":["AGI","STR"],"suggestedMilestones":[{"label":"...","hint":"...","attribute":"AGI"},{"label":"...","hint":"...","attribute":"VIT"}],"category":"skill","builtOnSkillName":""}
`.trim();
};

export const assessGate = async (
  input: GateAssessmentInput,
  options?: { forceAlgorithmic?: boolean }
): Promise<GateAssessment> => {
  if (options?.forceAlgorithmic) {
    return buildFallbackAssessment(input);
  }

  try {
    const ledger = getSkillLedger();
    const prompt = buildAssessmentPrompt(input, ledger.map((s) => s.name));
    // thinkingBudget: 0 — this is a short structured judgment call, not a reasoning task;
    // see nutrition-lab.ts for why that matters (avoids truncated responses).
    const res = await aiGatewayClient.completeJson<RawGateAssessment>(prompt, {
      temperature: 0.4,
      maxTokens: 1000,
      thinkingBudget: 0,
      providerOverride: 'lab',
      // Player watches this one via GateCreationModal's "REQUEST SYSTEM ASSESSMENT" spinner —
      // fail fast to the 0-token fallback instead of the default 429 backoff (65s+ per retry).
      maxRetries: 1,
    });

    if (!res || !isRank(res.rank) || !res.rationale) {
      throw new Error('Gate assessment response missing required fields');
    }

    const fallbackText = `${input.title} ${input.description} ${input.bossCondition}`;
    const primaryAttribute = isAttribute(res.primaryAttribute)
      ? res.primaryAttribute
      : guessAttributeFromText(fallbackText, 'STR');

    const existingWaves = (input.milestones || []).filter((m) => m.label.trim().length > 0);
    const existingWaveAttributes = existingWaves.map((m, i) => {
      const raw = res.existingWaveAttributes?.[i];
      return isAttribute(raw) ? raw : guessAttributeFromText(m.label, primaryAttribute);
    });

    const providedBoss = input.bossCondition.trim();
    const refinedBossCondition = res.refinedBossCondition
      ? String(res.refinedBossCondition).slice(0, 300)
      : providedBoss
        ? undefined
        : goalAsBossCondition(input);
    const result: GateAssessment = {
      rank: res.rank,
      rationale: String(res.rationale).slice(0, 300),
      refinedTitle: res.refinedTitle ? String(res.refinedTitle).trim().slice(0, 80) : undefined,
      // No finish line given: THEIA (or the goal itself) supplies it, so it can't be "vague".
      bossConditionOk: providedBoss ? Boolean(res.bossConditionOk) : true,
      bossConditionFeedback:
        providedBoss && res.bossConditionFeedback ? String(res.bossConditionFeedback).slice(0, 300) : undefined,
      refinedBossCondition,
      primaryAttribute,
      existingWaveAttributes,
      suggestedMilestones: Array.isArray(res.suggestedMilestones)
        ? res.suggestedMilestones
            .map((m) => {
              const label = String(m?.label || '').trim();
              const hint = String(m?.hint || '').trim();
              return {
                label,
                hint,
                attribute: isAttribute(m?.attribute) ? (m!.attribute as keyof Attributes) : guessAttributeFromText(`${label} ${hint}`, primaryAttribute),
              };
            })
            .filter((m) => m.label.length > 0)
            .slice(0, 8)
        : [],
      origin: 'ai',
      category: isSkillCategory(res.category) ? res.category : guessCategoryFromText(fallbackText),
      // Matched by exact name against the Ledger THEIA was actually shown — an unmatched or
      // hallucinated name just means no parent link, never a hard failure (same as chain-gates.ts).
      builtOnSkillId: res.builtOnSkillName ? ledger.find((s) => s.name === res.builtOnSkillName)?.id : undefined,
    };
    // A Gate can't open with fewer than MIN_GATE_MILESTONES Waves — never hand back a proposal
    // that would block the Hunter on writing them by hand.
    if ((input.milestones || []).filter((m) => m.label.trim()).length + result.suggestedMilestones.length < MIN_GATE_MILESTONES) {
      result.suggestedMilestones = buildFallbackWaves(input, primaryAttribute);
    }
    return result;
  } catch (error) {
    console.warn('Gate assessment AI fallback to precision estimate:', error);
    return buildFallbackAssessment(input);
  }
};

interface RawWaveTasks {
  tasks?: string[];
}

const buildWaveTasksPrompt = (gate: Gate, milestone: GateMilestone): string => `
Role: Solo Leveling System Analyst THEIA, breaking one Wave (checkpoint) of an active Gate down
into concrete day-to-day tasks, now that the Hunter has actually reached it.
Gate: "${gate.title}" (Rank ${gate.rank}) — Boss Condition: "${gate.bossCondition}"
Current Wave: "${milestone.label}"${milestone.hint ? ` — ${milestone.hint}` : ''}

Break this ONE Wave down into 3-5 concrete, real-world tasks a Hunter can schedule on individual
days — each a specific, checkable action (not another vague restatement of the Wave itself),
sequenced so completing all of them clears this checkpoint.

SIZE RULE: every task must be doable in ONE sitting of about 15-60 minutes, because the Hunter
does one task per day. Never write a task that is really several days of work ("master four
knots until you can tie each in under 30 seconds"): split it instead (one knot per task, then a
timed run-through as the last task). Keep each task to one short sentence.

${
  gate.origin === 'theia-chain'
    ? 'This is an autonomously-assigned real-life directive, not a game quest'
    : "This Gate is the Hunter's own real-life goal, not a game quest"
} — the "Hunter"/"System" framing is just this app's visual theme. Every task must be something a
real person can literally go and do. ZERO fantasy or game mechanics — no mana, spells, magic,
auras, elemental attunement, or anything from a fictional power system, even if the Gate/Wave name
above sounds game-like (THEIA renames Gates in the System's voice). If a task would only make sense
inside a fantasy world, replace it with the closest real-world equivalent action instead.

Return ONLY valid JSON (no markdown): {"tasks":["...","...","..."]}
`.trim();

/** theia-chain skill/habit/technique tasks are 'report'-verified (see chain-gates.ts's
 * submitChainWaveReports); subject tasks are 'quiz'-verified (see chain-gates.ts's
 * submitChainQuizAnswers) instead of a bare self-reported checkbox. Player-created Gates are
 * report-verified too: the same THEIA grading, with the prompt worded for the player's own Gate. */
const verificationForGate = (gate: Gate): GateTask['verification'] => {
  if (gate.origin !== 'theia-chain') return 'report';
  return gate.chainCategory === 'subject' ? 'quiz' : 'report';
};

/** "Day 2: Square Knot & Figure-Eight" -> "Square Knot & Figure-Eight" (the Wave label already
 * says which day it is; repeating it inside every task read as filler). */
const waveTopic = (label: string): string => label.replace(/^\s*(day|wave)\s*\d+\s*[:.\-–—]\s*/i, '').trim() || label;

const buildFallbackWaveTasks = (gate: Gate, milestone: GateMilestone): GateTask[] => {
  const topic = waveTopic(milestone.label);
  return [
    `Learn: ${topic} — study how it's done (a guide, video or book), 15-30 minutes.`,
    `Practice: ${topic} — one focused session, repeating it until it feels natural.`,
    `Prove it: ${topic} — do it once without help, then report how it went.`,
  ].map((label) => ({
    id: crypto.randomUUID(),
    label,
    completed: false,
    verification: verificationForGate(gate),
    placeholder: true,
  }));
};

const placeholderUpgradeTriedAt = new Map<string, number>();

/**
 * When a Wave's tasks were generic stand-ins (THEIA unreachable at the time), asks THEIA again
 * and swaps in real tasks for the ones not done yet. Finished tasks stay exactly as they are; the
 * new list skips as many of THEIA's tasks as were already finished, so the Hunter doesn't redo
 * the start. At most one try per Wave every 10 minutes. Returns true if tasks were replaced.
 */
export const upgradePlaceholderTasks = async (gateId: string, milestoneId: string): Promise<boolean> => {
  const gate = getGateById(gateId);
  const milestone = gate?.milestones.find((m) => m.id === milestoneId);
  if (!gate || !milestone || gate.status === 'cleared' || milestone.completed) return false;
  if (!milestone.tasks.some((t) => t.placeholder && !t.completed)) return false;
  const key = `${gateId}:${milestoneId}`;
  if (Date.now() - (placeholderUpgradeTriedAt.get(key) || 0) < 10 * 60_000) return false;
  placeholderUpgradeTriedAt.set(key, Date.now());

  const fresh = await generateWaveTasks(gate, milestone);
  if (fresh.length === 0 || fresh.every((t) => t.placeholder)) return false; // still unreachable

  // Re-read: the Hunter may have finished a task while THEIA was answering.
  const current = getGateById(gateId)?.milestones.find((m) => m.id === milestoneId);
  if (!current || current.completed) return false;
  const kept = current.tasks.filter((t) => t.completed || !t.placeholder);
  const doneCount = current.tasks.filter((t) => t.completed).length;
  const keptHasQuiz = kept.some((t) => t.verification === 'quiz');
  let incoming = fresh.filter((t) => !(keptHasQuiz && t.verification === 'quiz'));
  incoming = incoming.slice(Math.min(doneCount, Math.max(0, incoming.length - 1)));
  const next = [...kept.filter((t) => t.completed), ...kept.filter((t) => !t.completed), ...incoming];
  setWaveTasks(gateId, milestoneId, next);
  return true;
};

// GateDetail.tsx's own React-state guard (generatingTasksFor) isn't airtight against two
// mounts/effect-reruns racing before either has committed state — that race is exactly what
// let a Wave's tasks get generated twice, replacing (via setWaveTasks) the first set and
// orphaning its already-scheduled To-Dos. A module-level lock, keyed per Wave, closes this the
// same way spawnInFlight does in chain-gates.ts: a second caller for the same Wave just awaits
// whichever generation is already running instead of starting its own.
const waveTaskGenerationInFlight = new Map<string, Promise<GateTask[]>>();

/**
 * Generates a Wave's task breakdown — called once, the moment a Wave becomes the active one
 * (see GateDetail.tsx), never all up front at Gate creation. Same AI + 0-token duality as
 * assessGate(): the System always produces something usable, LLM or not.
 */
export const generateWaveTasks = async (
  gate: Gate,
  milestone: GateMilestone,
  options?: { forceAlgorithmic?: boolean }
): Promise<GateTask[]> => {
  const lockKey = `${gate.id}:${milestone.id}`;
  const existing = waveTaskGenerationInFlight.get(lockKey);
  if (existing) return existing;

  const generation = generateWaveTasksInner(gate, milestone, options).finally(() => {
    waveTaskGenerationInFlight.delete(lockKey);
  });
  waveTaskGenerationInFlight.set(lockKey, generation);
  return generation;
};

/**
 * Subject-type player Gates (a body of knowledge) end every Wave with a quiz, like THEIA's
 * subject directives — the final Wave's quiz is the capstone covering every checkpoint
 * (chain-gates.ts's generateChainSubjectQuiz). The other tasks stay report-verified.
 */
const withCheckpointQuiz = (gate: Gate, milestone: GateMilestone, tasks: GateTask[]): GateTask[] =>
  gate.origin !== 'theia-chain' && gate.chainCategory === 'subject' && !tasks.some((t) => t.verification === 'quiz')
    ? [
        ...tasks.slice(0, 4),
        { id: crypto.randomUUID(), label: `Checkpoint quiz: ${milestone.label}`, completed: false, verification: 'quiz' as const },
      ]
    : tasks;

const generateWaveTasksInner = async (
  gate: Gate,
  milestone: GateMilestone,
  options?: { forceAlgorithmic?: boolean }
): Promise<GateTask[]> => withCheckpointQuiz(gate, milestone, await generateWaveTasksBase(gate, milestone, options));

const generateWaveTasksBase = async (
  gate: Gate,
  milestone: GateMilestone,
  options?: { forceAlgorithmic?: boolean }
): Promise<GateTask[]> => {
  // Subject chain-Gates culminate in ONE quiz per day (see chain-gates.ts's
  // generateChainSubjectQuiz/submitChainQuizAnswers) — breaking the Wave into 3-5 generic tasks
  // like every other Gate would mean 3-5 separately-generated quizzes for the same sub-topic,
  // which is redundant and confusing rather than "one assessment per day." No AI call needed
  // here at all; the single task's own label is just the day's sub-topic (already in
  // milestone.label), and the quiz itself is generated lazily when the player starts it.
  if (gate.origin === 'theia-chain' && gate.chainCategory === 'subject') {
    return [
      {
        id: crypto.randomUUID(),
        label: `Research & assessment: ${milestone.label}`,
        completed: false,
        verification: 'quiz',
      },
    ];
  }

  if (options?.forceAlgorithmic) {
    return buildFallbackWaveTasks(gate, milestone);
  }

  try {
    const res = await aiGatewayClient.completeJson<RawWaveTasks>(buildWaveTasksPrompt(gate, milestone), {
      temperature: 0.6,
      maxTokens: 350,
      thinkingBudget: 0,
      providerOverride: 'lab',
      // Shown as a "THEIA is breaking this checkpoint into tasks..." spinner — fail fast to the
      // local fallback instead of the default 429 backoff (65s+ per retry).
      maxRetries: 1,
    });
    const labels = Array.isArray(res?.tasks)
      ? res!.tasks
          .map((t) => String(t || '').trim().slice(0, 200))
          .filter((t) => t.length > 0)
          .slice(0, 5)
      : [];
    if (labels.length === 0) throw new Error('Wave task generation returned nothing usable');
    return labels.map((label) => ({
      id: crypto.randomUUID(),
      label,
      completed: false,
      verification: verificationForGate(gate),
    }));
  } catch (error) {
    console.warn('Wave task generation AI fallback to generic sessions:', error);
    return buildFallbackWaveTasks(gate, milestone);
  }
};
