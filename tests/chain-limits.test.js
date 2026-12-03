import test from 'node:test';
import assert from 'node:assert/strict';
import { testDatabase } from './backend-db.js';
import { GameStore } from '../src/game-state.js';
import { handleChainApi } from '../server/chain-routes.js';

function setup(count, kind = 'checkpoint', age = 0) {
  const DB = testDatabase(), now = Date.now();
  const account = { id: 'quota-player', name: 'Quota test' };
  DB.sql.prepare('INSERT INTO accounts(id,platform_id,name,state,version,created_at,updated_at) VALUES(?,?,?,?,?,?,?)')
    .run(account.id, 'quota-native', account.name, JSON.stringify(new GameStore(null).getState()), 30, now, now);
  DB.sql.prepare('INSERT INTO wallet_links VALUES(?,?,?,?,?)').run(account.id, 'rouge1testwallet', '0'.repeat(3904), 'rougechain-devnet-1', now);
  const insert = DB.sql.prepare('INSERT INTO chain_outbox(id,account_id,item_id,kind,payload,status,attempts,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)');
  for (let i = 0; i < count; i++) insert.run(`quota-${i}`, account.id, `old-${i}`, kind, '{}', 'confirmed', 1, now - age, now - age);
  const env = { DB, ROUGECHAIN_CONTRACT_ADDRESS: 'a'.repeat(40), ROUGECHAIN_CONTRACT_CODE_HASH: 'b'.repeat(64),
    ROUGECHAIN_ISSUER_PUBLIC_KEY: '0'.repeat(3904), ROUGECHAIN_ISSUER_PRIVATE_KEY: '0'.repeat(8064) };
  return { env, account, DB };
}
test('daily character checkpoint quota rejects new sponsorship before network submission', async () => {
  const { env, account, DB } = setup(10);
  try {
    const response = await handleChainApi(new Request('https://realm.test/api/chain/checkpoint', { method: 'POST' }), env, account, {});
    assert.equal(response.status, 429);
    assert.match((await response.json()).error, /Daily testnet issuance limit/);
    assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM chain_outbox').get().n, 10);
  } finally { DB.close(); }
});
test('global sponsorship cap also bounds a different operation class', async () => {
  const { env, account, DB } = setup(200, 'item');
  try {
    const response = await handleChainApi(new Request('https://realm.test/api/chain/checkpoint', { method: 'POST' }), env, account, {});
    assert.equal(response.status, 429);
    assert.equal(DB.sql.prepare('SELECT COUNT(*) n FROM chain_outbox').get().n, 200);
  } finally { DB.close(); }
});
