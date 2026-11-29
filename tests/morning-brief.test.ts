import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeBrief, validateBrief } from '../src/lib/morning-brief';

test('a brief needs an intent, a priority, and a start time for each priority', () => {
  assert.ok('error' in validateBrief('2026-11-29', '', [{ text: 'Report', time: '09:00' }]));
  assert.ok('error' in validateBrief('2026-11-29', 'Ship the report', [{ text: '', time: '' }]));
  const noTime = validateBrief('2026-11-29', 'Ship the report', [{ text: 'Report', time: '' }]);
  assert.ok('error' in noTime && /time/.test(noTime.error));
});

test('priorities are cleaned, capped at three and sorted by time', () => {
  const res = validateBrief('2026-11-29', '  Ship   the report  ', [
    { text: 'Train', time: '18:00' },
    { text: 'Report', time: '9:05' },
    { text: 'Read', time: '21:30' },
    { text: 'Extra', time: '22:00' },
  ]);
  assert.ok('brief' in res);
  if (!('brief' in res)) return;
  assert.equal(res.brief.intent, 'Ship the report');
  assert.deepEqual(res.brief.priorities.map((p) => `${p.time} ${p.text}`), ['09:05 Report', '18:00 Train', '21:30 Read']);
});

test('an invalid time is rejected rather than guessed', () => {
  assert.ok('error' in validateBrief('2026-11-29', 'Intent', [{ text: 'X', time: '25:00' }]));
});

test('describeBrief gives THEIA the plan, or says there was none', () => {
  assert.equal(describeBrief(null), 'no morning brief was written');
  const res = validateBrief('2026-11-29', 'Train and write', [{ text: 'Write', time: '08:00' }]);
  if ('brief' in res) assert.match(describeBrief(res.brief), /intent "Train and write"; priorities: 08:00 Write \(not done\)/);
});
