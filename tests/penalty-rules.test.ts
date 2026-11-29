import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AFTER_ACTION_REVIEW,
  buildDetoxTasks,
  buildPenaltyTasks,
  buildSealSlipTasks,
  FOCUS_MINUTES_BY_RANK,
  remedialPhysicalMinutes,
} from '../src/lib/penalty-rules';
import type { HunterRank } from '../src/lib/types';

const RANKS: HunterRank[] = ['E', 'D', 'C', 'B', 'A', 'S'];
const DANGER = /marathon|\b\d+\s?km\b|unbroken|without stopping|no stop|no rest/i;

test('remedial physical work is half a session, between 15 and 30 minutes', () => {
  assert.equal(remedialPhysicalMinutes(30), 15);
  assert.equal(remedialPhysicalMinutes(45), 25); // 22.5 rounds to the nearest 5
  assert.equal(remedialPhysicalMinutes(120), 30);
  assert.equal(remedialPhysicalMinutes(10), 15);
  assert.equal(remedialPhysicalMinutes(NaN), 15);
});

test('physical work never scales with rank', () => {
  const minutes = RANKS.map((r) => buildPenaltyTasks(['physical'], r, 60).find((t) => t.domain === 'physical')!.minutes);
  assert.deepEqual(new Set(minutes), new Set([30]));
});

test('no penalty, detox or seal task contains dangerous wording', () => {
  for (const rank of RANKS) {
    const all = [
      ...buildPenaltyTasks(['physical', 'work1', 'reading', 'meditation'], rank, 120),
      ...buildPenaltyTasks([], rank, 60),
      ...buildDetoxTasks(rank),
      ...buildSealSlipTasks(rank),
    ];
    for (const t of all) assert.doesNotMatch(t.label, DANGER, `${rank}: ${t.label}`);
  }
});

test('every physical task allows rest and says to stop if unwell, except the easy walk', () => {
  for (const rank of RANKS) {
    const t = buildPenaltyTasks(['physical'], rank, 60).find((x) => x.domain === 'physical')!;
    assert.match(t.label, /stop if you feel pain/i);
  }
});

test('a penalty always ends with the After-Action Review', () => {
  for (const missed of [[], ['physical'], ['study', 'work2']] as const) {
    const tasks = buildPenaltyTasks([...missed], 'C', 45);
    assert.equal(tasks[tasks.length - 1], AFTER_ACTION_REVIEW);
  }
});

test('several missed focus directives are repaid by one focus block, scaled by rank', () => {
  const tasks = buildPenaltyTasks(['work1', 'work2', 'study', 'intel'], 'A', 45);
  const focus = tasks.filter((t) => t.label.startsWith('Remedial focus block'));
  assert.equal(focus.length, 1);
  assert.equal(focus[0].minutes, FOCUS_MINUTES_BY_RANK.A);
});

test('not opening the System at all means reporting in, with no physical task', () => {
  const tasks = buildPenaltyTasks([], 'S', 60);
  assert.ok(tasks[0].label.startsWith('Report in'));
  assert.ok(tasks.every((t) => t.domain !== 'physical'));
});

test('a Seal slip penalty is never physical', () => {
  for (const rank of RANKS) assert.ok(buildSealSlipTasks(rank).every((t) => t.domain !== 'physical'));
});

test('the detox walk is easy and at most 30 minutes', () => {
  for (const rank of RANKS) {
    const walk = buildDetoxTasks(rank).find((t) => t.domain === 'physical')!;
    assert.ok(walk.minutes <= 30);
    assert.match(walk.label, /easy pace/);
  }
});
