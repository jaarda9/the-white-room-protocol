import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gatePhaseLines, gateScheduleStatus, phaseLines, scheduleStatus, validateAAR, validateMissionPlan, validateReplanDate } from '../src/lib/mission-plan';

const DAY = 86_400_000;
const start = '2026-01-01T00:00:00.000Z';
const end = '2026-01-31T00:00:00.000Z'; // 30 days

test('phase lines split the time evenly, the last one is the deadline', () => {
  const lines = phaseLines(start, end, 3);
  assert.equal(lines.length, 3);
  assert.equal(lines[0].toISOString(), '2026-01-11T00:00:00.000Z');
  assert.equal(lines[2].toISOString(), end);
  assert.deepEqual(phaseLines(end, start, 3), []); // deadline before creation
});

test('schedule status compares waves done with waves due', () => {
  const t = new Date(start).getTime();
  const behind = scheduleStatus(start, end, [false, false, false], t + 21 * DAY)!;
  assert.equal(behind.state, 'behind');
  assert.equal(behind.delta, -2);
  const on = scheduleStatus(start, end, [true, false, false], t + 12 * DAY)!;
  assert.equal(on.state, 'on-track');
  assert.equal(on.nextLine?.toISOString(), '2026-01-21T00:00:00.000Z');
  assert.equal(scheduleStatus(start, end, [true, true, false], t + 5 * DAY)!.state, 'ahead');
});

test('after a re-plan, the open Waves are spread from the re-plan date', () => {
  const gate = {
    createdAt: '2026-01-01T00:00:00.000Z',
    targetDate: '2026-03-02T00:00:00.000Z',
    replannedAt: '2026-02-20T00:00:00.000Z', // 10 days before the new deadline
    wavesDoneAtReplan: 2,
    milestones: [{ completed: true }, { completed: true }, { completed: false }, { completed: false }],
  };
  const lines = gatePhaseLines(gate);
  assert.equal(lines[0], null);
  assert.equal(lines[1], null);
  assert.equal(lines[2]?.toISOString(), '2026-02-25T00:00:00.000Z');
  assert.equal(lines[3]?.toISOString(), gate.targetDate);
  // Right after the re-plan it is on schedule, not "behind" against the old creation date.
  assert.equal(gateScheduleStatus(gate, new Date('2026-02-21T00:00:00.000Z').getTime())?.state, 'on-track');
  // Without a re-plan, nothing changes.
  const plain = { ...gate, replannedAt: undefined };
  assert.equal(gatePhaseLines(plain).filter(Boolean).length, 4);
});

test('a mission plan needs an intent, a primary and an emergency plan', () => {
  const pace = { primary: 'Mon/Wed/Fri 7pm, one Wave task', alternate: '', contingency: '', emergency: '10 minutes' };
  assert.ok('error' in validateMissionPlan({ intent: 'x', risks: [], pace }));
  assert.ok('error' in validateMissionPlan({ intent: 'Get the job offer', risks: [], pace: { ...pace, emergency: '' } }));
  assert.ok('plan' in validateMissionPlan({ intent: 'Get the job offer', risks: [], pace }));
});

test('every named risk needs a mitigation; empty risk rows are dropped', () => {
  const pace = { primary: 'p', alternate: '', contingency: '', emergency: 'e' };
  assert.ok('error' in validateMissionPlan({ intent: 'A real intent', risks: [{ risk: 'Exams', mitigation: '' }], pace }));
  const ok = validateMissionPlan({ intent: 'A real intent', risks: [{ risk: '', mitigation: '' }, { risk: 'Exams', mitigation: 'Front-load' }], pace });
  assert.ok('plan' in ok && ok.plan.risks.length === 1);
});

test('an AAR needs all three lines', () => {
  assert.ok('error' in validateAAR('cleared', '2026-01-31', { sustain: 'a', gapCause: '', improve: 'c' }));
  assert.ok('aar' in validateAAR('breached', '2026-01-31', { sustain: 'a', gapCause: 'b', improve: 'c' }));
});

test('a re-plan date must be after today and within a year', () => {
  const now = new Date(2026, 0, 15, 12).getTime();
  assert.ok('error' in validateReplanDate('2026-01-14', now));
  assert.ok('target' in validateReplanDate('2026-01-15', now)); // end of today still ahead
  assert.ok('target' in validateReplanDate('2026-03-01', now));
  assert.ok('error' in validateReplanDate('2027-03-01', now));
  assert.ok('error' in validateReplanDate('soon', now));
});
