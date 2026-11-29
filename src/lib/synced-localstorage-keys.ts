/**
 * localStorage keys for AI-generated lab content + related progress that must sync
 * to MongoDB (same subject, different device) via /api/sync.
 */
import type { KnowledgeDomain } from '@/lib/types';
import {
  ACTIVE_PENALTY_KEY,
  PENDING_PENALTY_QUEUE_KEY,
  PENALTY_LAST_CLEARED_AT_KEY,
  PENALTY_CLEARED_IDS_KEY,
  PENALTY_UPDATED_EVENT,
} from '@/lib/penalty-system';
import { DAILY_CLEAR_KEY, QUEST_RANK_KEY } from '@/lib/rank-load';
import { keepLocalLicenseValue, LICENSE_PHOTO_KEY, LICENSE_RANK_KEY } from '@/lib/hunter-license';
import { GATE_TOMBSTONES_KEY, mergeGateLists, mergeTombstones } from '@/lib/gate-sync';
import { DELETED_SYNCED_KEYS_KEY, fingerprint, mergeDeletionRecords, parseDeletionRecords } from '@/lib/synced-deletions';

export const SYNCED_KNOWLEDGE_DOMAINS: KnowledgeDomain[] = [
  'science',
  'history',
  'geography',
  'economics',
  'politics',
];

const KNOWLEDGE_DATA_PREFIX = 'whiteroom_knowledge_data';
const RESEARCH_PROGRESS_PREFIX = 'knowledge-progress:';
const RESEARCH_QUIZ_SCORE_PREFIX = 'quiz-score:';
const RESEARCH_META_PREFIX = 'research-progress-meta:';
const LEGACY_RESEARCH_PROGRESS_PREFIX = 'knowledge-progress-';
const LEGACY_RESEARCH_QUIZ_SCORE_PREFIX = 'quiz-score-';
const LEGACY_RESEARCH_META_PREFIX = 'research-progress-meta';

/** Keys stored as raw JSON strings (same as localStorage values). */
export function getSyncedGenerationKeys(): string[] {
  const keys: string[] = [
    'wrp_ai_lab_mental',
    'wrp_ai_lab_physical',
    'wrp_ai_lab_social',
    'social-challenges',
    'wrp_nutrition_plan',
    'wrp_nutrition_log',
    'wrp_nutrition_week', // nutrition-week.ts: 7-day meal plan + Supply List checks
    'wrp_weigh_ins', // weigh-in.ts: weekly weights + calorie correction from the trend
    'wrp_food_profile', // nutrition-lab.ts: halal/diet, allergies, dislikes, budget, cooking time
    'whiteroom_achievements',
    'wrp_codex_entries',
    'whiteroom_activity_ledger',
    'wrp_gates', // merged Gate by Gate on restore, never replaced wholesale (gate-sync.ts)
    GATE_TOMBSTONES_KEY, // gate-sync.ts: deleted/abandoned Gates, so no old copy can revive them
    DELETED_SYNCED_KEYS_KEY, // synced-deletions.ts: deleted synced keys (deletion reaches other devices)
    'wrp_active_penalty_quest',
    PENDING_PENALTY_QUEUE_KEY, // a second Penalty Quest (e.g. a Seal slip while a Daily Quest
    // one is already active) waiting its turn — see penalty-system.ts's activateOrQueuePenaltyQuest.
    'wrp_seals',
    'wrp_notifications',
    'wrp_skill_ledger', // THEIA chain-Gate skill/subject/habit/technique tree — see skill-ledger.ts
    // Found via audit: these four were real gaps, not deliberate exclusions — each is
    // meaningful player data with no reason to be device-local. Missing from here meant (a)
    // it never synced across devices, and (b) clearLocalProtocolData() (subject-auth.ts) never
    // wiped it on a new-subject/full-reset either, since that also just iterates this list —
    // so a new player on the same device could silently inherit the previous player's data.
    'whiteroom_hunter_protocol_config', // physical/mental prefs, custom weekly split + saved templates
    'whiteroom_hunter_inventory', // consumable items' daily-use counts and cooldowns
    'wrp_pending_penalty_assignment', // a missed day queued for Penalty Quest assignment
    PENALTY_CLEARED_IDS_KEY, // penalty-system.ts: ids of cleared Penalty Quests (removal travels too)
    PENALTY_LAST_CLEARED_AT_KEY, // anti-reappearance guard, above — needs to travel with the
    // account too, or a different device's stale pull could still paste a resolved quest back.
    'wrp_directive_misses', // quest-content.ts failure memory (yesterday's abandoned directives)
    'wrp_declared_absences', // absences.ts — the push tick (api/push.ts) reads these too
    QUEST_RANK_KEY, // rank-load.ts: the rank today's Daily Quest was built for
    DAILY_CLEAR_KEY, // rank-load.ts: date the daily clear reward was last claimed (anti-farm)
    'wrp_guide_state', // system-guide.ts: new-player tour + first-contact cards already seen
    'wrp_training_program', // training-architect.ts: THEIA goal program (phases, benchmarks, results)
    'wrp_setup_prompts', // setup-prompts.ts: just-in-time setup questions still to ask (book, study, routine)
    'wrp_field_notes', // field-notes.ts: session takeaways / combat logs / gratitude (60 days, capped)
    'wrp_adaptive_durations', // adaptive-durations.ts: per-directive duration level + streaks
    'wrp_day_snapshot', // daily-report.ts: profile snapshot at the day's reset (EXP/stats gained today)
    'wrp_clear_streak', // daily-report.ts: consecutive days the clear reward was claimed
    'wrp_daily_variable', // daily-variable.ts: the Daily Variable per date (+ claimed flag)
    'wrp_daily_verdict', // theia-evening.ts: today's verdict (one AI request per day)
    'wrp_morning_brief', // morning-brief.ts: the day's intent + timed priorities (14 days)
    'wrp_retention_checks', // retention.ts: spaced retention checks for cleared subject directives
    'wrp_mental_skills_log', // mental-skills.ts: breathing / thought check / rehearsal drills (60 days)
    'wrp_readiness', // readiness.ts: morning sleep + readiness check-ins (30 days)
    'wrp_effort_days', // field-fuel.ts: declared long effort days (extra energy + fuelling plan)
    'wrp_day_outcomes', // day-outcomes.ts: cleared / missed / excused per past day (Weekly Report)
    'wrp_share_readiness', // readiness.ts: opt-in to show today's readiness level to the Party
    'wrp_whats_new_seen', // whats-new.ts: last "what's new" version seen (one card per update)
    'wrp_study_progress', // study-progress.ts: Field Mastery bookmark/pace/mastery (file text stays on device)
    'wrp_intel', // intel-course.ts: active Intel course + lessons done + mastered courses
    'wrp_weekly_analysis', // theia-companion.ts: last weekly Combat Log analysis (one request a week)
    'wrp_license_photo', // hunter-license.ts: Hunter License photo {at, url} (~5–20 KB JPEG data URL; url '' = removed)
    'wrp_license_rank', // hunter-license.ts: rank printed on the last issued license (re-issue ceremony)
    'wrp_system_events_seen', // ambient [SYSTEM] notice dedupe — same local-only-marker bug
    // class as the old wrp_last_seen_rank issue: without this, a new device replays every
    // fatigue/streak/rank-approach notice the player already saw elsewhere.
  ];
  for (const d of SYNCED_KNOWLEDGE_DOMAINS) {
    keys.push(`wrp_knowledge_topic_${d}`);
    keys.push(`wrp_knowledge_quiz_${d}`);
    keys.push(`${KNOWLEDGE_DATA_PREFIX}_${d}`);
  }
  return keys;
}

export function mergeGenerationKeysIntoSyncBlob(target: Record<string, unknown>): void {
  for (const key of getSyncedGenerationKeys()) {
    const v = localStorage.getItem(key);
    if (v != null && v !== '') {
      target[key] = v;
    }
  }

  // Include user-scoped Research/Kinnu lab keys (dynamic keyspace).
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (
        !key.startsWith(RESEARCH_PROGRESS_PREFIX) &&
        !key.startsWith(RESEARCH_QUIZ_SCORE_PREFIX) &&
        !key.startsWith(RESEARCH_META_PREFIX)
      ) {
        continue;
      }
      const v = localStorage.getItem(key);
      if (v != null && v !== '') {
        target[key] = v;
      }
    }
  } catch {
    // ignore
  }
}

/** Set when a restore kept local data that is NEWER than the pulled copy (a later penalty clear,
 * a Gate not on the server yet): the device must then upload, or the other device never gets it.
 * Read (and reset) by sync-manager.ts after each restore. */
let restoreKeptLocalNewer = false;
export function consumeRestoreKeptLocal(): boolean {
  const v = restoreKeptLocalNewer;
  restoreKeptLocalNewer = false;
  return v;
}

const parseIdList = (raw: unknown): string[] => {
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
};
const msOf = (raw: unknown): number => {
  const t = typeof raw === 'string' ? Date.parse(raw) : NaN;
  return Number.isFinite(t) ? t : 0;
};

export function restoreGenerationKeysFromSyncBlob(source: Record<string, unknown>): void {
  // Deleted synced keys (synced-deletions.ts), merged from both sides: a copy matching a deleted
  // fingerprint is never restored, and a local one is removed below.
  const localDeletions = parseDeletionRecords(localStorage.getItem(DELETED_SYNCED_KEYS_KEY));
  const deletions = mergeDeletionRecords(localDeletions, source[DELETED_SYNCED_KEYS_KEY]);
  const incomingDeletions = parseDeletionRecords(source[DELETED_SYNCED_KEYS_KEY]);
  if (Object.entries(localDeletions).some(([k, r]) => !incomingDeletions[k] || incomingDeletions[k].at < r.at)) {
    restoreKeptLocalNewer = true;
  }
  // Penalty Quests — decided once for the whole restore, from BOTH sides: which quests were
  // cleared (ids, union) and the latest clear time (only ever moves forward).
  const localClearedAt = localStorage.getItem(PENALTY_LAST_CLEARED_AT_KEY);
  const incomingClearedAt = typeof source[PENALTY_LAST_CLEARED_AT_KEY] === 'string' ? (source[PENALTY_LAST_CLEARED_AT_KEY] as string) : null;
  const clearedAtMs = Math.max(msOf(localClearedAt), msOf(incomingClearedAt));
  const localIds = parseIdList(localStorage.getItem(PENALTY_CLEARED_IDS_KEY));
  const incomingIds = parseIdList(source[PENALTY_CLEARED_IDS_KEY]);
  const clearedIds = new Set([...incomingIds, ...localIds]);
  if (msOf(localClearedAt) > msOf(incomingClearedAt) || localIds.some((id) => !incomingIds.includes(id))) {
    restoreKeptLocalNewer = true;
  }
  /** A penalty that was cleared (here or on another device). Quests from before activation was
   * stamped fall back to the clear time. */
  const isClearedPenalty = (q: any): boolean => {
    if (!q || typeof q !== 'object') return false;
    if (q.id && clearedIds.has(String(q.id))) return true;
    return !q.activatedAt && clearedAtMs > 0 && msOf(q.assignedAt) > 0 && msOf(q.assignedAt) <= clearedAtMs;
  };

  for (const key of getSyncedGenerationKeys()) {
    const v = source[key];
    if (typeof v === 'string' && v.length > 0) {
      // ACTIVE_PENALTY_KEY has no per-key staleness protection like the profile object does
      // (see restoreToLocalStorage's lastSeenRank guard in sync-manager.ts) — it's just a flat
      // string overwritten unconditionally. Completing a Penalty Quest clears it locally and
      // pushes that in the background; if a pull lands before that push does, this would
      // otherwise paste the old, pre-completion quest right back. Skip restoring it if we've
      // already resolved a quest at least as new as the one being pulled.
      // Date-stamped markers only move forward: a stale pull carrying an older date must not
      // reopen today's clear reward (double claim) or rewind today's quest rank.
      if (key === DAILY_CLEAR_KEY || key === QUEST_RANK_KEY) {
        try {
          const dateOf = (raw: string | null) =>
            !raw ? '' : key === DAILY_CLEAR_KEY ? raw : String(JSON.parse(raw)?.date || '');
          if (dateOf(localStorage.getItem(key)) > dateOf(v)) continue;
        } catch {
          // unparseable: restore as-is
        }
      }
      // Gates: merged Gate by Gate (newer copy wins, deletions honoured) instead of replacing
      // the local list — a pull between a local change and its push used to bring abandoned
      // Gates back and drop ones created on another device. See gate-sync.ts.
      if (key === GATE_TOMBSTONES_KEY) {
        localStorage.setItem(key, JSON.stringify(mergeTombstones(localStorage.getItem(key), v)));
        continue;
      }
      if (key === 'wrp_gates') {
        try {
          const tombstones = mergeTombstones(localStorage.getItem(GATE_TOMBSTONES_KEY), source[GATE_TOMBSTONES_KEY]);
          const merged = mergeGateLists(localStorage.getItem(key), v, tombstones);
          if (JSON.stringify(merged) !== JSON.stringify(mergeGateLists('[]', v, tombstones))) restoreKeptLocalNewer = true;
          localStorage.setItem(key, JSON.stringify(merged));
          if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('wrp:gates-updated')); // gates.ts GATES_UPDATED_EVENT
          continue;
        } catch {
          // unparseable: restore as-is
        }
      }
      // Hunter License: rank only moves forward; the newer photo change wins.
      if ((key === LICENSE_RANK_KEY || key === LICENSE_PHOTO_KEY) && keepLocalLicenseValue(key, localStorage.getItem(key), v)) {
        continue;
      }
      // A claimed Daily Variable stays claimed: an older pull must not reopen its bonus.
      if (key === 'wrp_daily_variable') {
        try {
          const local = JSON.parse(localStorage.getItem(key) || '{}') || {};
          const incoming = JSON.parse(v) || {};
          for (const [date, entry] of Object.entries<any>(local)) {
            if (entry?.claimed) incoming[date] = { ...(incoming[date] || entry), claimed: true };
          }
          localStorage.setItem(key, JSON.stringify(incoming));
          continue;
        } catch {
          // unparseable: restore as-is
        }
      }
      if (key === DELETED_SYNCED_KEYS_KEY) {
        localStorage.setItem(key, JSON.stringify(deletions));
        continue;
      }
      // A pulled copy of something deleted on a device (same content) is a stale leftover.
      if (deletions[key] && fingerprint(v) === deletions[key].hash) continue;
      // Penalty clear time only moves forward; cleared ids are a union (removal must travel).
      if (key === PENALTY_LAST_CLEARED_AT_KEY) {
        if (msOf(v) >= msOf(localClearedAt)) localStorage.setItem(key, v);
        continue;
      }
      if (key === PENALTY_CLEARED_IDS_KEY) {
        localStorage.setItem(key, JSON.stringify([...clearedIds].slice(-50)));
        continue;
      }
      // A pulled Penalty Quest that was already cleared (on any device) is not restored.
      if (key === ACTIVE_PENALTY_KEY) {
        try {
          if (isClearedPenalty(JSON.parse(v))) continue;
        } catch {
          // Not parseable as a quest — fall through and restore as-is.
        }
      }
      // Same for each queued one (by id only: a queued quest assigned before an unrelated clear
      // is still owed).
      if (key === PENDING_PENALTY_QUEUE_KEY) {
        try {
          const incomingQueue = JSON.parse(v);
          if (Array.isArray(incomingQueue)) {
            const filtered = incomingQueue.filter((q) => !(q?.id && clearedIds.has(String(q.id))));
            localStorage.setItem(key, JSON.stringify(filtered));
            continue;
          }
        } catch {
          // Not parseable as a queue — fall through and restore as-is.
        }
      }
      localStorage.setItem(key, v);
    }
  }

  // Deletions made on the other device: remove the local copy if it is the deleted content.
  try {
    let removedPenaltyFlag = false;
    for (const [k, r] of Object.entries(deletions)) {
      if (fingerprint(localStorage.getItem(k)) === r.hash) {
        localStorage.removeItem(k);
        if (k === 'wrp_pending_penalty_assignment') removedPenaltyFlag = true;
      }
    }
    if (Object.keys(deletions).length > 0 && !localStorage.getItem(DELETED_SYNCED_KEYS_KEY)) {
      localStorage.setItem(DELETED_SYNCED_KEYS_KEY, JSON.stringify(deletions));
    }
    if (removedPenaltyFlag && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PENALTY_UPDATED_EVENT));
  } catch {
    // ignore
  }

  // The pulled copy may simply not contain the penalty any more (cleared on the other device):
  // the main loop then never touches the local one, so remove it here if it was cleared.
  try {
    let changed = false;
    const active = JSON.parse(localStorage.getItem(ACTIVE_PENALTY_KEY) || 'null');
    if (active && isClearedPenalty(active)) {
      localStorage.removeItem(ACTIVE_PENALTY_KEY);
      changed = true;
    }
    const queue = JSON.parse(localStorage.getItem(PENDING_PENALTY_QUEUE_KEY) || '[]');
    if (Array.isArray(queue) && queue.length > 0) {
      const activeNow = JSON.parse(localStorage.getItem(ACTIVE_PENALTY_KEY) || 'null');
      const kept = queue.filter((q) => !(q?.id && clearedIds.has(String(q.id))) && !(activeNow && q?.id === activeNow.id));
      if (kept.length !== queue.length) {
        if (kept.length > 0) localStorage.setItem(PENDING_PENALTY_QUEUE_KEY, JSON.stringify(kept));
        else localStorage.removeItem(PENDING_PENALTY_QUEUE_KEY);
        changed = true;
      }
    }
    if (clearedIds.size > 0 && !localStorage.getItem(PENALTY_CLEARED_IDS_KEY)) {
      localStorage.setItem(PENALTY_CLEARED_IDS_KEY, JSON.stringify([...clearedIds].slice(-50)));
    }
    if (changed && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PENALTY_UPDATED_EVENT));
  } catch {
    // unreadable: leave as-is
  }

  // Restore dynamic Research/Kinnu lab keys from sync blob.
  for (const [key, value] of Object.entries(source)) {
    if (
      (
        key.startsWith(RESEARCH_PROGRESS_PREFIX) ||
        key.startsWith(RESEARCH_QUIZ_SCORE_PREFIX) ||
        key.startsWith(RESEARCH_META_PREFIX)
      ) &&
      typeof value === 'string' &&
      value.length > 0
    ) {
      localStorage.setItem(key, value);
    }
  }
}

/** New subject / full reset: remove generated content so a fresh subject does not inherit lab caches. */
export function clearSyncedGenerationKeys(): void {
  for (const key of getSyncedGenerationKeys()) {
    localStorage.removeItem(key);
  }

  // Clear dynamic Research/Kinnu lab keys.
  try {
    const dynamicKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (
        k.startsWith(RESEARCH_PROGRESS_PREFIX) ||
        k.startsWith(RESEARCH_QUIZ_SCORE_PREFIX) ||
        k.startsWith(RESEARCH_META_PREFIX) ||
        k.startsWith(LEGACY_RESEARCH_PROGRESS_PREFIX) ||
        k.startsWith(LEGACY_RESEARCH_QUIZ_SCORE_PREFIX) ||
        k === LEGACY_RESEARCH_META_PREFIX
      ) {
        dynamicKeys.push(k);
      }
    }
    dynamicKeys.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }

  // Also clear any per-subject calendar keys (these are synced too).
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('whiteroom_calendar_events:')) {
        toRemove.push(k);
      }
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}
