import { test } from 'node:test';
import assert from 'node:assert/strict';
import { averageStressDrop, breathState, mostCommonTrap, validateReframe, validateRehearsal, type DrillLog } from '../src/lib/mental-skills';

test('box breathing walks in / hold / out / hold, 4 seconds each', () => {
  assert.deepEqual(
    [0, 3.9, 4, 8, 12, 16].map((s) => breathState(s).label),
    ['Breathe in', 'Breathe in', 'Hold', 'Breathe out', 'Hold', 'Breathe in']
  );
  assert.equal(breathState(0).secondsLeft, 4);
  assert.equal(breathState(3).secondsLeft, 1);
  assert.equal(breathState(16).round, 2);
  assert.equal(breathState(6 * 16).done, true);
  assert.equal(breathState(6 * 16 - 1).done, false);
});

test('a thought check needs every part, a real trap, and a different replacement', () => {
  const base = { event: 'Failed the quiz', thought: 'I am stupid', consequence: 'Quit studying', trapId: 'overgeneralizing', replacement: 'Review the 3 misses tomorrow at 8' };
  assert.ok('entry' in validateReframe(base));
  assert.ok('error' in validateReframe({ ...base, trapId: 'made-up' }));
  assert.ok('error' in validateReframe({ ...base, consequence: ' ' }));
  assert.ok('error' in validateReframe({ ...base, replacement: 'I AM STUPID' }));
});

test('a rehearsal needs the event, the problem and the response', () => {
  assert.ok('error' in validateRehearsal({ event: 'Interview', problem: '', response: 'Breathe' }));
  assert.ok('entry' in validateRehearsal({ event: 'Interview', problem: 'Blank mind', response: 'Breathe, restate' }));
});

test('the log shows the average stress drop and the most common trap', () => {
  const r = (trapId: string): DrillLog => ({
    id: trapId + Math.random(),
    date: '2026-11-29',
    kind: 'reframe',
    createdAt: '',
    reframe: { event: 'e', thought: 't', consequence: 'c', trapId, replacement: 'rrrrrrrr' },
  });
  const b = (before: number, after: number): DrillLog => ({ id: String(before), date: '2026-11-29', kind: 'breathing', createdAt: '', stressBefore: before, stressAfter: after });
  const log = [b(8, 4), b(6, 5), r('should'), r('catastrophizing'), r('should')];
  assert.equal(averageStressDrop(log), 2.5);
  assert.equal(mostCommonTrap(log)?.id, 'should');
  assert.equal(averageStressDrop([]), null);
  assert.equal(mostCommonTrap([]), null);
});
