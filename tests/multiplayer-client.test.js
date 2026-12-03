import test from 'node:test';
import assert from 'node:assert/strict';
import { OnlineStore, RealmConnection } from '../src/online-store.js';
import { createRoom, addPlayer, advanceRoom } from '../server/simulation.js';
import { GameStore } from '../src/game-state.js';

test('an older command receipt cannot overwrite the current account or room', () => {
  const store = new OnlineStore();
  store.apply({ version: 5, account: { id: 'player', name: 'New name' }, currentRoom: 'ABC234', state: { revision: 5 } });
  store.apply({ version: 2, account: { id: 'player', name: 'Old name' }, currentRoom: null, state: { revision: 2 } });
  assert.equal(store.account.name, 'New name');
  assert.equal(store.currentRoom, 'ABC234');
  assert.deepEqual(store.state, { revision: 5 });
});

test('ordinary game responses preserve verified wallet metadata unless explicitly changed', () => {
  const store = new OnlineStore();
  const wallet = { address: 'rouge1test', chainId: 'rougechain-devnet-1' };
  store.apply({ version: 1, account: { id: 'player', name: 'Aelric', wallet } });
  store.apply({ version: 2, account: { id: 'player', name: 'Aelric' } });
  assert.deepEqual(store.account.wallet, wallet);
  store.apply({ version: 3, account: { id: 'player', name: 'Aelric', wallet: null } });
  assert.equal(store.account.wallet, null);
});

test('a slow snapshot request does not create overlapping polling requests', async t => {
  const previousDocument = globalThis.document;
  globalThis.document = { hidden: false };
  const resolvers = [];
  let requests = 0;
  const snapshot = { code: 'ABC234', revision: 1, players: [{ id: 'player', seq: 0 }] };
  const store = {
    account: { id: 'player' },
    request: () => { requests++; return new Promise(resolve => { resolvers.push(resolve); }); },
    apply() {}, emit() {},
  };
  const connection = new RealmConnection(store, { playerId: 'player', snapshot });
  clearInterval(connection.timer);
  t.after(() => { connection.closed = true; clearInterval(connection.timer); globalThis.document = previousDocument; });
  const first = connection.poll();
  const second = connection.poll();
  // Resolve every started request when testing the defective overlapping implementation.
  const count = requests;
  for (const resolve of resolvers) resolve({ snapshot });
  await second;
  assert.equal(count, 1, 'Only one pending GET should exist for this room connection');
  await first;
});

test('defense upgrades reduce damage above the starting armor rating', () => {
  const now = 1_000_000;
  const damage = armor => {
    const room = createRoom('ABC234', 1, now);
    const state = new GameStore(null).getState();
    state.character.armor = armor;
    const player = addPlayer(room, { id: 'player', name: 'Aelric' }, state, now);
    player.x = 0; player.z = 0;
    room.enemies.forEach((enemy, i) => { enemy.alive = i === 0; enemy.x = 0; enemy.z = 1; });
    advanceRoom(room, now + 50);
    return state.character.maxHp - player.hp;
  };
  assert.ok(damage(65) < damage(41), 'Stronger armor must materially improve combat survival');
});
