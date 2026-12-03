import test from 'node:test';
import assert from 'node:assert/strict';
import { GameStore, MARKET_LISTINGS, SAVE_KEY } from '../src/game-state.js';
import { getChainStatus } from '../src/rougechain.js';
const memory = () => { const data = new Map(); return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }; };
const supply = s => s.gold + s.market.treasury + s.economy.rewardTreasury + s.economy.sinks;
const finishRift = store => { for (let i = 0; i < 3; i++) store.action('kill'); for (let i = 0; i < 2; i++) store.action('gather', { resource: 'ore' }); return store.action('rift'); };
test('quest reward is paid once and conserved', () => {
  const store = new GameStore(memory()); for (let i = 0; i < 3; i++) store.action('kill');
  const before = store.getState(); assert.equal(store.action('claimQuest', { id: 'hollow' }).ok, true);
  const after = store.getState(); assert.equal(after.gold, before.gold + 100); assert.equal(after.economy.rewardTreasury, before.economy.rewardTreasury - 100);
  assert.equal(store.action('claimQuest', { id: 'hollow' }).ok, false); assert.equal(store.getState().gold, after.gold); assert.equal(supply(after), 25240);
});
test('trade debits merchant liquidity, pays full value, and prevents duplicate sale', () => {
  const store = new GameStore(memory()); const before = store.getState();
  assert.equal(store.action('sell', { itemId: 'dawnblade' }).ok, false);
  assert.equal(store.action('sell', { itemId: 'iron-blade' }).ok, true);
  const after = store.getState(); assert.equal(after.gold, before.gold + 65); assert.equal(after.market.treasury, before.market.treasury - 65);
  assert.equal(after.economy.sinks, 0); assert.equal(store.action('sell', { itemId: 'iron-blade' }).ok, false); assert.equal(supply(after), 25240);
});
test('merchant has finite stock and no buy/sell arbitrage', () => {
  const store = new GameStore(memory()); const listing = MARKET_LISTINGS.find(l => l.id === 'merchant-cloak');
  for (let i = 0; i < listing.stock; i++) {
    const before = store.getState().gold; assert.equal(store.action('buy', { listingId: listing.id }).ok, true);
    const purchased = store.getState().inventory.find(i => i.templateId === 'verdant-cloak');
    assert.equal(store.action('sell', { itemId: purchased.id }).ok, true); assert.ok(store.getState().gold < before);
  }
  assert.equal(store.action('buy', { listingId: listing.id }).ok, false); assert.equal(supply(store.getState()), 25240);
});
test('craft consumes exact inputs and persists unique gear with equipment stats', () => {
  const storage = memory(), store = new GameStore(storage); finishRift(store);
  const before = store.getState(); assert.equal(store.action('craft', { recipeId: 'riftblade' }).ok, true);
  let after = store.getState(); assert.equal(after.materials.ore, before.materials.ore - 6); assert.equal(after.gold, before.gold - 180);
  const made = after.inventory.find(i => i.templateId === 'riftblade'); assert.ok(made);
  const oldPower = after.character.power; assert.equal(store.action('equip', { id: made.id }).ok, true);
  after = store.getState(); assert.equal(after.character.power, oldPower + 12); assert.deepEqual(new GameStore(storage).getState(), after); assert.equal(supply(after), 25240);
});
test('rift reward cannot be replayed and moving endgame retains character', () => {
  const store = new GameStore(memory()); assert.equal(store.action('rift').ok, false);
  assert.equal(finishRift(store).ok, true); assert.equal(store.action('rift').ok, false);
  finishRift(store); finishRift(store);
  assert.equal(store.action('advanceChapter').ok, false);
  for (const q of store.getState().quests) store.action('claimQuest', { id: q.id });
  const before = store.getState(); assert.equal(store.action('advanceChapter').ok, true);
  const after = store.getState(); assert.equal(after.season.chapter, 2); assert.equal(after.season.contribution, 0); assert.deepEqual(after.inventory, before.inventory); assert.equal(after.character.level, before.character.level);
});
test('invalid actions do not mutate state; snapshots cannot mutate the store', () => {
  const store = new GameStore(memory()); const before = store.getState();
  for (const [type, payload] of [['gather', { resource: '__proto__' }], ['craft', { recipeId: 'oops' }], ['buy', { listingId: 'oops' }], ['kill', null]]) assert.equal(store.action(type, payload).ok, false);
  const snapshot = store.getState(); snapshot.gold = -1; assert.deepEqual(store.getState(), before);
});
test('corrupt saves recover and unavailable persistence does not break gameplay', () => {
  const storage = memory(); storage.setItem(SAVE_KEY, '{broken');
  const store = new GameStore(storage); assert.equal(store.recoveredSave, true); assert.equal(store.getState().gold, 1240);
  storage.setItem(SAVE_KEY, JSON.stringify({ ...store.getState(), gold: 999999 })); assert.equal(new GameStore(storage).recoveredSave, true);
  const blocked = new GameStore({ getItem() { throw Error('denied'); }, setItem() { throw Error('quota'); } });
  assert.equal(blocked.action('kill').ok, true); assert.equal(blocked.persistenceAvailable, false);
});
test('skill training drains gold and cannot exceed its rank cap', () => {
  const store = new GameStore(memory()); const before = store.getState();
  assert.equal(store.action('upgradeSkill', { id: 'rift-cleave' }).ok, true);
  const after = store.getState(); assert.equal(after.character.power, before.character.power + 4); assert.equal(after.gold, before.gold - 160); assert.equal(supply(after), 25240);
});
test('chain adapter accepts expected chain and rejects untrusted schema', async () => {
  const live = await getChainStatus({ fetchImpl: async () => ({ ok: true, json: async () => ({ chain_id: 'rougechain-mainnet-1', network_height: 123, finalized_height: 122 }) }) });
  assert.equal(live.online, true); assert.equal(live.height, 123);
  const wrong = await getChainStatus({ fetchImpl: async () => ({ ok: true, json: async () => ({ chain_id: 'other', network_height: 123 }) }) }); assert.equal(wrong.online, false);
  const unavailable = await getChainStatus({ fetchImpl: async () => { throw Error('network'); } }); assert.equal(unavailable.online, false); assert.equal(unavailable.height, null);
});
test('merchant liquidity and player balance reject unfunded trades without mutation', () => {
  const store = new GameStore(memory()); const before = store.getState();
  assert.equal(store.action('buy', { listingId: 'merchant-starfall' }).ok, false); assert.deepEqual(store.getState(), before);
  const storage = memory(), emptyMerchant = store.getState(); emptyMerchant.gold += emptyMerchant.market.treasury; emptyMerchant.market.treasury = 0;
  storage.setItem(SAVE_KEY, JSON.stringify(emptyMerchant)); const poorMerchant = new GameStore(storage);
  assert.equal(poorMerchant.action('sell', { itemId: 'iron-blade' }).ok, false); assert.deepEqual(poorMerchant.getState(), emptyMerchant);
});
test('mastered skill cannot be purchased again', () => {
  const storage = memory(), s = new GameStore(storage).getState(); s.skills[0].rank = s.skills[0].maxRank;
  storage.setItem(SAVE_KEY, JSON.stringify(s)); const store = new GameStore(storage), before = store.getState();
  assert.equal(store.action('upgradeSkill', { id: 'rift-cleave' }).ok, false); assert.deepEqual(store.getState(), before);
});
test('quest awards cannot mint gold after the funded reserve is spent', () => {
  const storage = memory(), s = new GameStore(storage).getState(); s.gold += s.economy.rewardTreasury; s.economy.rewardTreasury = 0;
  storage.setItem(SAVE_KEY, JSON.stringify(s)); const store = new GameStore(storage);
  for (let i = 0; i < 3; i++) store.action('kill'); const before = store.getState();
  assert.equal(store.action('claimQuest', { id: 'hollow' }).ok, false); assert.deepEqual(store.getState(), before); assert.equal(supply(before), 25240);
});
test('world chapters can continue after the demonstration reward reserve is exhausted', () => {
  const storage = memory(), s = new GameStore(storage).getState(); s.gold += s.economy.rewardTreasury; s.economy.rewardTreasury = 0;
  storage.setItem(SAVE_KEY, JSON.stringify(s)); const store = new GameStore(storage);
  finishRift(store); finishRift(store); finishRift(store);
  assert.equal(store.action('advanceChapter').ok, true); assert.equal(store.getState().season.chapter, 2); assert.equal(supply(store.getState()), 25240);
});


test('empty equipment slots persist and do not retain transferred gear statistics', () => {
  const model = new GameStore(null);
  const before = model.getState().character.power;
  assert.equal(model.action('unequip', { slot: 'weapon' }).ok, true);
  const state = model.getState();
  assert.equal(state.equipped.weapon, null);
  assert.equal(state.character.power, before - 24);
  const restored = new GameStore({ getItem: () => JSON.stringify(state), setItem() {} });
  assert.equal(restored.recoveredSave, false);
  assert.equal(restored.getState().equipped.weapon, null);
  assert.equal(restored.action('unequip', { slot: '__proto__' }).ok, false);
});
