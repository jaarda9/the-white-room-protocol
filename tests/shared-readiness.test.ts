import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sharedReadiness } from '../api/lib/mongodb';

// The synced save stores localStorage values as raw strings, as the client wrote them.
const ls = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, JSON.stringify(v)]));
const checkIns = [{ date: '2026-11-29', sleepHours: 4, quality: 2, soreness: 4, level: 'red' }];

test('nothing is shared unless the member opted in', () => {
  assert.equal(sharedReadiness(ls({ wrp_readiness: checkIns }), '2026-11-29'), null);
  assert.equal(sharedReadiness(ls({ wrp_share_readiness: false, wrp_readiness: checkIns }), '2026-11-29'), null);
  assert.equal(sharedReadiness({}, '2026-11-29'), null);
});

test('when shared, only the level and the unfit flag come out: never the details', () => {
  const r = sharedReadiness(ls({ wrp_share_readiness: true, wrp_readiness: checkIns }), '2026-11-29');
  assert.deepEqual(r, { level: 'red', unfit: false });
  assert.deepEqual(Object.keys(r!).sort(), ['level', 'unfit']);
});

test('no check-in today is level null; an unfit declaration covering today is flagged', () => {
  const save = ls({
    wrp_share_readiness: true,
    wrp_readiness: checkIns,
    wrp_declared_absences: [
      { id: 'a', from: '2026-11-30', to: '2026-12-01', reason: 'illness', kind: 'unfit' },
      { id: 'b', from: '2026-12-10', to: '2026-12-12', reason: 'travel' },
    ],
  });
  assert.deepEqual(sharedReadiness(save, '2026-11-30'), { level: null, unfit: true });
  assert.deepEqual(sharedReadiness(save, '2026-12-11'), { level: null, unfit: false }); // travel is not unfit
});

test('broken data never throws', () => {
  assert.deepEqual(sharedReadiness({ wrp_share_readiness: 'true', wrp_readiness: '{bad', wrp_declared_absences: '7' }, '2026-11-29'), {
    level: null,
    unfit: false,
  });
});
