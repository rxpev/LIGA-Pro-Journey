import assert from 'node:assert/strict';
import { selectFaceitCandidates } from './faceit-selection';

let seed = 42;
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const player = (elo: number, id = elo) => ({ id, elo });
const nearby = Array.from({ length: 30 }, (_, id) => player(2000 + id * 5, id));
const pool = [...nearby, player(1500), player(2700)];
const seen = new Set<number>();
for (let match = 0; match < 200; match++) {
  const picks = selectFaceitCandidates(pool, 2100, 9, random);
  assert.equal(picks.length, 9);
  assert.equal(new Set(picks.map(p => p.id)).size, 9);
  assert.ok(picks.every(p => Math.abs(p.elo - 2100) <= 250));
  picks.forEach(p => seen.add(p.id));
}
assert.equal(seen.size, nearby.length, 'variation must reach every nearby candidate');
assert.equal(selectFaceitCandidates([player(1700), player(2500)], 2100, 1, random)[0].elo, 2500);
let higher = 0;
for (let match = 0; match < 2000; match++) {
  if (selectFaceitCandidates([player(2000), player(2200)], 2100, 1, random)[0].elo > 2100) higher++;
}
assert.ok(higher > 1100 && higher < 1300, 'prefer upward gaps while varying picks');
assert.equal(selectFaceitCandidates([player(1000)], 2100, 9, random).length, 1);
assert.deepEqual(selectFaceitCandidates([], 2100, 9, random), []);
console.log('FACEIT selection checks passed');
