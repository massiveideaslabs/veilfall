import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { testDatabase } from './backend-db.js';
import { handleApi } from '../server/api.js';
const origin='https://veilfall.example';
async function call(db,path,{user='platform-alice',method='GET',body,headers={},env={}}={}){
 const h={...user?{'oai-authenticated-user-id':user}:{},...method==='POST'?{'Origin':origin,'Content-Type':'application/json'}:{},...headers};
 const response=await handleApi(new Request(`${origin}${path}`,{method,headers:h,...body!==undefined?{body:JSON.stringify(body)}:{}}),{DB:db,...env},{});
 return {status:response.status,data:await response.json()};
}
const get=(db,user)=>call(db,'/api/me',{user});
const command=(db,type,payload,id=crypto.randomUUID(),user)=>call(db,'/api/action',{user,method:'POST',body:{type,payload,requestId:id}});
function seedRoom(db,code,edit){const row=db.sql.prepare('SELECT state FROM rooms WHERE code=?').get(code),state=JSON.parse(row.state);edit(state);db.sql.prepare('UPDATE rooms SET state=? WHERE code=?').run(JSON.stringify(state),code);}
test('native identity creates durable isolated accounts and no platform ID is disclosed',async()=>{
 const db=testDatabase();try{
  assert.equal((await get(db,null)).status,401);
  const a=await get(db),b=await get(db,'platform-bob');assert.equal(a.status,200);assert.notEqual(a.data.account.id,b.data.account.id);assert.equal(a.data.account.platform_id,undefined);
  const renamed=await call(db,'/api/account',{method:'POST',body:{name:'Marin Ash'}});assert.equal(renamed.data.account.name,'Marin Ash');
  assert.equal((await get(db)).data.account.name,'Marin Ash');assert.equal((await get(db,'platform-bob')).data.account.name,'Aelric');
  assert.equal(a.data.state.authority,'server');assert.equal(a.data.state.realm,'server-development');
 }finally{db.close();}
});
test('cross-origin, missing origin, wrong content type and forged gameplay rewards are rejected',async()=>{
 const db=testDatabase();try{
  assert.equal((await call(db,'/api/account',{method:'POST',body:{name:'Valid Name'},headers:{Origin:'https://evil.test'}})).status,403);
  assert.equal((await call(db,'/api/account',{method:'POST',body:{name:'Valid Name'},headers:{Origin:''}})).status,403);
  assert.equal((await call(db,'/api/account',{method:'POST',body:{name:'Valid Name'},headers:{'Content-Type':'text/plain'}})).status,415);
  const before=(await get(db)).data;assert.equal((await command(db,'kill',{})).status,400);assert.equal((await command(db,'gather',{resource:'ore'})).status,400);
  assert.equal((await command(db,'rift',{})).status,400);assert.deepEqual((await get(db)).data.state,before.state);
 }finally{db.close();}
});
test('command replay is idempotent and payload mismatch is rejected',async()=>{
 const db=testDatabase();try{
  const id=crypto.randomUUID(),a=await command(db,'upgradeSkill',{id:'rift-cleave'},id),b=await command(db,'upgradeSkill',{id:'rift-cleave'},id);
  assert.equal(a.status,200);assert.equal(b.data.replayed,true);assert.equal(a.data.state.gold,1080);assert.equal(b.data.version,a.data.version);
  assert.equal((await command(db,'upgradeSkill',{id:'veil-step'},id)).status,409);
  assert.equal((await get(db)).data.state.skills[0].rank,2);
 }finally{db.close();}
});
test('concurrent independent commands serialize without losing updates',async()=>{
 const db=testDatabase();try{
  await get(db);const result=await Promise.all([command(db,'upgradeSkill',{id:'rift-cleave'}),command(db,'upgradeSkill',{id:'veil-step'})]);
  assert.ok(result.every(r=>r.status===200));const state=(await get(db)).data.state;assert.equal(state.gold,940);assert.equal(state.skills[0].rank,2);assert.equal(state.skills[1].rank,2);
 }finally{db.close();}
});
test('concurrent duplicate command commits once',async()=>{
 const db=testDatabase();try{
  await get(db);const id=crypto.randomUUID(),r=await Promise.all([command(db,'buy',{listingId:'merchant-cloak'},id),command(db,'buy',{listingId:'merchant-cloak'},id)]);
  assert.ok(r.every(r=>r.status===200));const state=(await get(db)).data.state;assert.equal(state.gold,910);assert.equal(state.market.stock['merchant-cloak'],1);assert.equal(state.inventory.filter(i=>i.templateId==='verdant-cloak').length,1);
 }finally{db.close();}
});
test('stale CAS guard aborts entire transaction',async()=>{
 const db=testDatabase();try{
  const a=(await get(db)).data.account.id;
  await assert.rejects(db.batch([db.prepare('INSERT INTO mutation_guards(id,ok) VALUES(?,COALESCE((SELECT version=? FROM accounts WHERE id=?),0))').bind('stale',100,a),db.prepare("UPDATE accounts SET name='Corrupt' WHERE id=?").bind(a)]));
  assert.equal((await get(db)).data.account.name,'Aelric');assert.equal(db.sql.prepare('SELECT count(*) n FROM mutation_guards').get().n,0);
 }finally{db.close();}
});
test('two authenticated accounts join one room, observe one world, and cannot access another room',async()=>{
 const db=testDatabase();try{
  const first=await call(db,'/api/rooms/join',{method:'POST',body:{}});assert.equal(first.status,200);const code=first.data.snapshot.code;
  const second=await call(db,'/api/rooms/join',{user:'platform-bob',method:'POST',body:{roomCode:code}});assert.equal(second.data.snapshot.players.length,2);
  const observed=await call(db,`/api/rooms/${code}`);assert.equal(observed.data.snapshot.players.length,2);assert.notEqual(first.data.playerId,second.data.playerId);
  assert.equal((await call(db,`/api/rooms/${code}`,{user:'platform-eve'})).status,403);
  assert.equal((await command(db,'upgradeSkill',{id:'rift-cleave'})).status,409);
  assert.equal((await get(db)).data.currentRoom,code);
 }finally{db.close();}
});
test('authoritative cooperative kills are persisted atomically for both players, then replayed without duplication',async()=>{
 const db=testDatabase();try{
  const a=await call(db,'/api/rooms/join',{method:'POST',body:{}}),code=a.data.snapshot.code;
  const b=await call(db,'/api/rooms/join',{user:'platform-bob',method:'POST',body:{roomCode:code}});
  seedRoom(db,code,r=>{for(const p of r.players){p.x=1;p.z=8;}r.lastTick=Date.now();});
  const packet={seq:1,move:{x:0,z:0},action:'attack'};
  const won=await call(db,`/api/rooms/${code}/input`,{method:'POST',body:packet});assert.equal(won.status,200);assert.equal(won.data.snapshot.teamKills,1);
  assert.equal((await get(db)).data.state.totals.kills,1);assert.equal((await get(db,'platform-bob')).data.state.totals.kills,1);
  await call(db,`/api/rooms/${code}/input`,{method:'POST',body:packet});assert.equal((await get(db)).data.state.totals.kills,1);
  assert.equal(db.sql.prepare('SELECT count(*) n FROM reward_receipts').get().n,2);
 }finally{db.close();}
});
test('rift requires contribution, produces durable one-time rewards, and cannot reward rejoining spectators',async()=>{
 const db=testDatabase();try{
  const a=await call(db,'/api/rooms/join',{method:'POST',body:{}}),code=a.data.snapshot.code;
  await call(db,'/api/rooms/join',{user:'platform-bob',method:'POST',body:{roomCode:code}});
  seedRoom(db,code,r=>{r.teamKills=3;r.teamOre=2;for(const p of r.players){p.x=0;p.z=-18;}r.players[0].participation=1;});
  const sealed=await call(db,`/api/rooms/${code}/input`,{method:'POST',body:{seq:1,move:{x:0,z:0},action:'interact'}});
  assert.equal(sealed.data.snapshot.sealed,true);assert.equal((await get(db)).data.state.totals.rifts,1);assert.equal((await get(db,'platform-bob')).data.state.totals.rifts,0);
  await call(db,`/api/rooms/${code}/input`,{method:'POST',body:{seq:2,move:{x:0,z:0},action:'interact'}});assert.equal((await get(db)).data.state.totals.rifts,1);
  await call(db,`/api/rooms/${code}/leave`,{method:'POST',body:{}});assert.equal((await get(db)).data.currentRoom,null);
  const rejoined=await call(db,'/api/rooms/join',{method:'POST',body:{roomCode:code}});assert.equal(rejoined.status,200);assert.equal(rejoined.data.snapshot.sealed,true);
  await call(db,`/api/rooms/${code}/input`,{method:'POST',body:{seq:3,move:{x:0,z:0},action:'interact'}});assert.equal((await get(db)).data.state.totals.rifts,1);
 }finally{db.close();}
});
test('encumbered blockchain items cannot be sold or deleted and checkpoint jobs do not lock unrelated inventory',async()=>{
 const db=testDatabase();try{
  const account=(await get(db)).data.account.id,now=Date.now();
  db.sql.prepare('INSERT INTO chain_outbox(id,account_id,item_id,kind,payload,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run('job',account,'iron-blade','item','{}','blocked',now,now);
  assert.equal((await command(db,'sell',{itemId:'iron-blade'})).status,409);
  const row=db.sql.prepare('SELECT state FROM accounts WHERE id=?').get(account),state=JSON.parse(row.state);state.inventory=state.inventory.filter(i=>i.id!=='iron-blade');
  assert.throws(()=>db.sql.prepare('UPDATE accounts SET state=? WHERE id=?').run(JSON.stringify(state),account),/encumbered/);
  db.sql.prepare('INSERT INTO chain_outbox(id,account_id,item_id,kind,payload,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run('check',account,'checkpoint-0','checkpoint','{}','blocked',now,now);
  assert.equal((await command(db,'upgradeSkill',{id:'rift-cleave'})).status,200);
 }finally{db.close();}
});
test('database persistence survives a new API invocation and malformed input never changes account',async()=>{
 const db=testDatabase();try{
  const before=(await get(db)).data;
  const malicious=await call(db,'/api/account',{method:'POST',body:{name:'New Name',state:{gold:999999}}});assert.equal(malicious.status,400);
  assert.deepEqual((await get(db)).data.state,before.state);
  const cmd=await command(db,'sell',{itemId:'iron-blade'});assert.equal(cmd.status,200);assert.equal((await get(db)).data.state.gold,1301);
  const raw=JSON.parse(db.sql.prepare('SELECT state FROM accounts WHERE id=?').get(before.account.id).state);assert.equal(raw.gold,1301);
 }finally{db.close();}
});
test('oversized bodies are rejected before creating or mutating accounts',async()=>{
 const db=testDatabase();try{
  const response=await call(db,'/api/account',{method:'POST',body:{name:'a'.repeat(40000)}});assert.equal(response.status,413);assert.equal(db.sql.prepare('SELECT count(*) n FROM accounts').get().n,0);
 }finally{db.close();}
});


test('crafted item has an atomic earning receipt, unlike a merchant purchase',async()=>{
 const db=testDatabase();try{
  const account=(await get(db)).data.account.id;
  // Fixture represents resources earned before this request; the API cannot accept this mutation.
  const row=db.sql.prepare('SELECT state FROM accounts WHERE id=?').get(account),state=JSON.parse(row.state);
  state.materials.ore=6;state.materials.essence=2;db.sql.prepare('UPDATE accounts SET state=? WHERE id=?').run(JSON.stringify(state),account);
  const crafted=await command(db,'craft',{recipeId:'riftblade'});assert.equal(crafted.status,200);
  const receipt=db.sql.prepare("SELECT * FROM reward_receipts WHERE account_id=? AND kind='craft'").get(account);assert.ok(receipt);
  const payload=JSON.parse(receipt.payload);assert.equal(payload.templateId,'riftblade');assert.ok(crafted.data.state.inventory.some(i=>i.id===payload.itemId));
  await command(db,'buy',{listingId:'merchant-cloak'});assert.equal(db.sql.prepare("SELECT count(*) n FROM reward_receipts WHERE kind='craft'").get().n,1);
 }finally{db.close();}
});
test('persistent account and command receipt survive closing and reopening the database',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'veilfall-db-')),file=join(folder,'realm.sqlite');let db;
 try{
  db=testDatabase(file);const initial=await get(db),id=crypto.randomUUID();await command(db,'upgradeSkill',{id:'renewal'},id);db.close();
  db=testDatabase(file,{migrate:false});const reloaded=await get(db);assert.equal(reloaded.data.account.id,initial.data.account.id);assert.equal(reloaded.data.state.skills[2].rank,2);assert.equal(reloaded.data.state.gold,1120);
  const retry=await command(db,'upgradeSkill',{id:'renewal'},id);assert.equal(retry.data.replayed,true);assert.equal((await get(db)).data.state.gold,1120);
 }finally{db?.close();rmSync(folder,{recursive:true,force:true});}
});
test('malformed persisted state fails closed instead of silently replacing a character',async()=>{
 const db=testDatabase();try{
  const account=(await get(db)).data.account.id;db.sql.prepare("UPDATE accounts SET state='{}' WHERE id=?").run(account);
  const response=await get(db);assert.equal(response.status,500);assert.equal(db.sql.prepare('SELECT state FROM accounts WHERE id=?').get(account).state,'{}');
 }finally{db.close();}
});

test('simultaneous players cannot kill and reward the same shared enemy twice',async()=>{
 const db=testDatabase();try{
  const a=await call(db,'/api/rooms/join',{method:'POST',body:{}}),code=a.data.snapshot.code;
  await call(db,'/api/rooms/join',{user:'platform-bob',method:'POST',body:{roomCode:code}});
  seedRoom(db,code,r=>{for(const p of r.players){p.x=1;p.z=8;}r.lastTick=Date.now();});
  const body={seq:1,move:{x:0,z:0},action:'attack'};
  const responses=await Promise.all([call(db,`/api/rooms/${code}/input`,{method:'POST',body}),call(db,`/api/rooms/${code}/input`,{user:'platform-bob',method:'POST',body})]);
  assert.ok(responses.every(r=>r.status===200));assert.equal((await get(db)).data.state.totals.kills,1);assert.equal((await get(db,'platform-bob')).data.state.totals.kills,1);
  assert.equal(db.sql.prepare('SELECT count(*) n FROM reward_receipts').get().n,2);
 }finally{db.close();}
});


test('unknown chain ownership blocks equipped use but allows switching away without a chain connection',async()=>{
 const db=testDatabase();try{
  const account=(await get(db)).data.account.id,now=Date.now();
  db.sql.prepare('INSERT INTO chain_outbox(id,account_id,item_id,kind,payload,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run('unknown-gear',account,'dawnblade','item','{}','uncertain',now,now);
  const denied=await call(db,'/api/rooms/join',{method:'POST',body:{}});assert.equal(denied.status,409);assert.match(denied.data.message,/ownership/);
  assert.equal((await command(db,'equip',{id:'iron-blade'})).status,200,'switching away must not require the old item to verify');
  assert.equal((await call(db,'/api/rooms/join',{method:'POST',body:{}})).status,200);
 }finally{db.close();}
});
test('transferred NFT blocks equipping, room join and continued reward-producing input; leaving stays available',async()=>{
 const db=testDatabase(),originalFetch=globalThis.fetch;
 const contract='1'.repeat(40),codeHash='2'.repeat(64),publicKey='a'.repeat(3904),txId='3'.repeat(64),owner='rouge1recipient',collection=`col:${contract.slice(0,16)}:VFR`;
 const env={ROUGECHAIN_CONTRACT_ADDRESS:contract,ROUGECHAIN_CONTRACT_CODE_HASH:codeHash,ROUGECHAIN_ISSUER_PUBLIC_KEY:publicKey};let nftOwner=owner;
 globalThis.fetch=async(url)=>{
  const path=new URL(url).pathname;
  let data;
  if(path==='/api/stats')data={chain_id:'rougechain-devnet-1',network_height:100,finalized_height:100};
  else if(path===`/api/contract/${contract}`)data={success:true,contract:{address:contract,code_hash:codeHash,deployer:publicKey}};
  else if(path===`/api/contract/${contract}/query`)data={success:true,returnData:{exists:true,rewardId:'reward',owner,network:'rougechain-devnet-1',template:'riftblade',receiptHash:'hash',tokenId:1,collection}};
  else if(path===`/api/tx/${txId}/receipt`)data={receipt:{tx_hash:txId,tx_type:'contract_call',from:publicKey,block_height:90,block_hash:'4'.repeat(64),status:'Success'}};
  else if(path.startsWith('/api/nft/token/'))data={nft:{collection_id:collection,token_id:1,owner:nftOwner,creator:contract,attributes:{rewardId:'reward',receiptHash:'hash',template:'riftblade'}}};
  else throw Error(`Unexpected test RPC ${path}`);
  return Response.json(data);
 };
 try{
  const account=(await get(db)).data.account.id,now=Date.now();
  db.sql.prepare('INSERT INTO wallet_links(account_id,address,public_key,chain_id,linked_at) VALUES(?,?,?,?,?)').run(account,owner,publicKey,'rougechain-devnet-1',now);
  db.sql.prepare('INSERT INTO chain_outbox(id,account_id,item_id,kind,payload,status,tx_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run('confirmed-gear',account,'dawnblade','item',JSON.stringify({reward_id:'reward',owner,template:'riftblade',receipt_hash:'hash'}),'confirmed',txId,now,now);
  const joined=await call(db,'/api/rooms/join',{method:'POST',body:{},env});assert.equal(joined.status,200,JSON.stringify(joined.data));const code=joined.data.snapshot.code;
  nftOwner='rouge1another-owner';
  const blockedAttack=await call(db,`/api/rooms/${code}/input`,{method:'POST',body:{seq:1,move:{x:0,z:0},action:'attack'},env});assert.equal(blockedAttack.status,409);
  assert.equal((await call(db,`/api/rooms/${code}/leave`,{method:'POST',body:{},env})).status,200);
  assert.equal((await call(db,'/api/rooms/join',{method:'POST',body:{},env})).status,409);
  const equip=async id=>call(db,'/api/action',{method:'POST',body:{type:'equip',payload:{id},requestId:crypto.randomUUID()},env});
  assert.equal((await equip('iron-blade')).status,200);assert.equal((await equip('dawnblade')).status,409);
  assert.equal((await get(db)).data.state.equipped.weapon,'iron-blade');
 }finally{globalThis.fetch=originalFetch;db.close();}
});


test('explicit leave and rejoin preserves one member and spent rewards while freeing an active slot',async()=>{
 const db=testDatabase();try{
  const a=await call(db,'/api/rooms/join',{method:'POST',body:{}}),code=a.data.snapshot.code;
  for(const user of ['platform-bob','platform-cara','platform-dan'])assert.equal((await call(db,'/api/rooms/join',{user,method:'POST',body:{roomCode:code}})).status,200);
  seedRoom(db,code,r=>{for(const p of r.players){p.x=1;p.z=8;}r.lastTick=Date.now();});
  assert.equal((await call(db,`/api/rooms/${code}/input`,{method:'POST',body:{seq:1,move:{x:0,z:0},action:'attack'}})).status,200);
  assert.equal((await get(db)).data.state.totals.kills,1);
  await call(db,`/api/rooms/${code}/leave`,{method:'POST',body:{}});
  assert.equal((await call(db,'/api/rooms/join',{user:'platform-eve',method:'POST',body:{roomCode:code}})).status,200,'a departing player frees an active slot');
  assert.equal((await call(db,'/api/rooms/join',{method:'POST',body:{roomCode:code}})).status,409,'rejoin cannot exceed four concurrent members');
  await call(db,`/api/rooms/${code}/leave`,{user:'platform-eve',method:'POST',body:{}});
  const rejoined=await call(db,'/api/rooms/join',{method:'POST',body:{roomCode:code}});assert.equal(rejoined.status,200);assert.equal(rejoined.data.snapshot.players.length,4);
  assert.equal(rejoined.data.snapshot.players.filter(p=>p.id===a.data.playerId).length,1);assert.equal(rejoined.data.snapshot.players.find(p=>p.id===a.data.playerId).kills,1);
  assert.equal(db.sql.prepare('SELECT count(*) n FROM room_members WHERE code=? AND account_id=?').get(code,a.data.playerId).n,1);
  assert.equal(db.sql.prepare('SELECT left_at FROM room_members WHERE code=? AND account_id=?').get(code,a.data.playerId).left_at,null);
  seedRoom(db,code,r=>{const p=r.players.find(p=>p.id===a.data.playerId);p.x=1;p.z=8;p.attackUntil=0;r.lastTick=Date.now();});
  await call(db,`/api/rooms/${code}/input`,{method:'POST',body:{seq:2,move:{x:0,z:0},action:'attack'}});
  assert.equal((await get(db)).data.state.totals.kills,1,'the already defeated shared enemy cannot pay again');
  assert.equal(db.sql.prepare("SELECT count(*) n FROM reward_receipts WHERE kind='kill' AND account_id=?").get(a.data.playerId).n,1);
 }finally{db.close();}
});
