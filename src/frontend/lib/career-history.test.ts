import assert from 'node:assert/strict';
import { careerHistoryTimeline } from './career-history';
import { buildTransferEvents, describeTransferEvent } from './transfer-events';

const date = (day: string) => new Date(`${day}T00:00:00Z`);
const parent = { id: 45, name: 'Players', blazon: 'players.svg' };
const host = { id: 162, name: 'Morningstar', blazon: 'morningstar.svg' };
const bench = {
  id: 10, teamId: parent.id, team: parent, starter: false, isTrial: false,
  startedAt: date('2026-02-14'), endedAt: null as Date | null,
};
const trial = {
  id: 11, teamId: host.id, team: host, starter: true, isTrial: true,
  startedAt: date('2026-02-14'), endedAt: date('2026-03-01') as Date | null,
};
const player = (careerStints: typeof bench[]) => ({ id: 1, name: 'rxpevzao', avatar: null as string | null, careerStints });

// Existing saves keep the parent bench contract open throughout the trial.
const history = careerHistoryTimeline([trial, bench]);
assert.deepEqual(history.map((s) => [s.teamId, s.starter, s.isTrial]), [
  [45, false, false], [162, true, true], [45, false, false],
]);
assert.equal(+history[0].endedAt!, +trial.startedAt);
assert.equal(+history[2].startedAt, +trial.endedAt!);
assert.equal(history[2].endedAt, null);
assert.equal(new Set(history.map((s) => s.id)).size, history.length);
assert.equal(bench.endedAt, null, 'display projection must not mutate the contract');

const events = buildTransferEvents([player([bench, trial])]);
const departure = events.find((e) => e.toTrial)!;
assert.equal(departure.fromBenched, true);
assert.match(describeTransferEvent(departure), /joins Morningstar on trial from Players’s bench/);
const returned = events.find((e) => e.kind === 'trial-return')!;
assert.equal(returned.fromTrial, true);
assert.equal(returned.toBenched, true);
assert.equal(returned.toTrial, false);
assert.equal(+returned.date, +trial.endedAt!);
assert.match(describeTransferEvent(returned), /returns from trial at Morningstar to Players on the bench/);
assert.ok(!events.some((e) => e.kind === 'release'), 'return is not a release');

const active = careerHistoryTimeline([bench, { ...trial, endedAt: null }]);
assert.equal(active.length, 2, 'active trial must not show a premature return');
assert.ok(!buildTransferEvents([player([bench, { ...trial, endedAt: null }])]).some((e) => e.kind === 'trial-return'));

const expired = { ...bench, endedAt: date('2026-02-20') };
assert.equal(careerHistoryTimeline([expired, trial]).length, 2, 'expired parent contract must not resume');
assert.ok(!buildTransferEvents([player([expired, trial])]).some((e) => e.kind === 'trial-return'));

const secondTrial = { ...trial, id: 12, startedAt: date('2026-04-01'), endedAt: date('2026-04-10') };
assert.equal(careerHistoryTimeline([bench, trial, secondTrial]).length, 5);
assert.equal(buildTransferEvents([player([bench, trial, secondTrial])]).filter((e) => e.kind === 'trial-return').length, 2);
assert.deepEqual(careerHistoryTimeline([]), []);
assert.deepEqual(careerHistoryTimeline([bench]), [bench]);

const starter = { ...bench, id: 9, starter: true, startedAt: date('2026-02-01'), endedAt: bench.startedAt };
const sameDay = buildTransferEvents([player([starter, bench, { ...trial, endedAt: null }])]);
assert.equal(sameDay[0].toTrial, true, 'same-day trial follows bench in newest-first feed');
const signed = { ...trial, id: 12, isTrial: false, startedAt: trial.endedAt!, endedAt: null as Date | null };
assert.ok(buildTransferEvents([player([trial, signed])]).some((e) => e.kind === 'trial-signing'));
const otherClub = { ...signed, teamId: 99, team: { ...parent, id: 99, name: 'Other club' } };
assert.ok(!buildTransferEvents([player([trial, otherClub])]).some((e) => e.kind === 'trial-return'));
console.log('Career trial departure, return, expiry and ordering regressions passed.');
