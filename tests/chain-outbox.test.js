import test from 'node:test';
import assert from 'node:assert/strict';
import { testDatabase } from './backend-db.js';
import { processChainJob, assertEquipmentOwnership } from '../server/chain-routes.js';
import { TESTNET_CHAIN_ID } from '../server/chain-auth.js';

// Node responses below are explicit fault-injection fixtures. Live deployment proof is separate.
const contract='c'.repeat(40),codeHash='d'.repeat(64),publicKey='a'.repeat(3904),txId='e'.repeat(64),jobId='f'.repeat(64),owner='rouge1fixture';
const args={network:TESTNET_CHAIN_ID,contract,reward_id:jobId,owner,template:'riftblade',receipt_hash:'b'.repeat(64),character_hash:'a'.repeat(64),sequence:1,level:12,chapter:1};
const value={exists:true,rewardId:jobId,owner,network:TESTNET_CHAIN_ID,template:'riftblade',receiptHash:args.receipt_hash,tokenId:1,collection:`col:${contract.slice(0,16)}:VFR`};
function fixture(){
 const DB=testDatabase(),state={inventory:[{id:'riftblade-1'},{id:'native'}],equipped:{weapon:'riftblade-1'}};
 DB.sql.prepare('INSERT INTO accounts(id,platform_id,name,state,created_at,updated_at) VALUES(?,?,?,?,?,?)').run('account','platform','Test',JSON.stringify(state),1,1);
 DB.sql.prepare('INSERT INTO wallet_links(account_id,address,public_key,chain_id,linked_at) VALUES(?,?,?,?,?)').run('account',owner,publicKey,TESTNET_CHAIN_ID,1);
 const signed={public_key:publicKey,payload:{chainId:TESTNET_CHAIN_ID,from:publicKey,contractAddr:contract,method:'mint_item',args,gasLimit:10000,timestamp:100000},signature:'fixture-only'};
 DB.sql.prepare('INSERT INTO chain_outbox(id,account_id,item_id,kind,payload,status,signed_request,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(jobId,'account','riftblade-1','item',JSON.stringify(args),'queued',JSON.stringify(signed),1,1);
 return {DB,state,ROUGECHAIN_CONTRACT_ADDRESS:contract,ROUGECHAIN_CONTRACT_CODE_HASH:codeHash,ROUGECHAIN_ISSUER_PUBLIC_KEY:publicKey,ROUGECHAIN_ISSUER_PRIVATE_KEY:'b'.repeat(8064)};
}
function node({onQuery,onSubmit,failed=false,transferred=false}={}){
 let exists=false,submissions=0,queries=0;
 const fetchImpl=async(url,options)=>{
  const path=new URL(url).pathname.replace('/api','');
  let data;
  if(path==='/stats')data={chain_id:TESTNET_CHAIN_ID,network_height:20,finalized_height:20};
  else if(path===`/contract/${contract}`)data={success:true,contract:{address:contract,code_hash:codeHash,deployer:publicKey}};
  else if(path.endsWith('/query')){queries++;const override=await onQuery?.(queries);data=override??{success:true,returnData:exists?value:{exists:false},gasUsed:1000};}
  else if(path==='/v2/contract/execute'){submissions++;exists=true;await onSubmit?.(JSON.parse(options.body));data={success:true,txId};}
  else if(path.endsWith('/events'))data={events:[{contract_addr:contract,data:JSON.stringify(value),tx_hash:txId}]};
  else if(path===`/tx/${txId}/receipt`)data={receipt:{tx_hash:txId,tx_type:'contract_call',from:publicKey,block_height:19,block_hash:'9'.repeat(64),status:failed?{Failed:'fixture failure'}:'Success'}};
  else if(path.startsWith('/nft/token/'))data={collection_id:value.collection,token_id:1,owner:transferred?'rouge1another':owner,creator:contract,attributes:{rewardId:jobId,receiptHash:args.receipt_hash,template:args.template}};
  else throw Error(`Unexpected fixture path ${path}`);
  return Response.json(data);
 };
 return {fetchImpl,get submissions(){return submissions},setExists(v){exists=v}};
}
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};}
test('concurrent settlement calls acquire one lease and submit once',async()=>{
 const env=fixture(),remote=node();try{
  await Promise.all([processChainJob(env,'account',jobId,{fetchImpl:remote.fetchImpl,now:()=>100000}),processChainJob(env,'account',jobId,{fetchImpl:remote.fetchImpl,now:()=>100000})]);
  assert.equal(remote.submissions,1);assert.equal(env.DB.sql.prepare('SELECT status FROM chain_outbox').get().status,'confirmed');
 }finally{env.DB.close();}
});
test('expired lease rereads durable bytes and prevents stale worker submission or status overwrite',async()=>{
 const env=fixture(),paused=deferred(),resume=deferred();let firstEnvelope;
 const remote=node({onQuery:async n=>{if(n===1){paused.resolve();await resume.promise;return{success:true,returnData:{exists:false}};}},onSubmit:s=>{firstEnvelope=s;}});
 try{
  const old=processChainJob(env,'account',jobId,{fetchImpl:remote.fetchImpl,now:()=>100000});await paused.promise;
  const fresh=await processChainJob(env,'account',jobId,{fetchImpl:remote.fetchImpl,now:()=>146000});assert.equal(fresh.status,'confirmed');
  resume.resolve();await old;
  const final=env.DB.sql.prepare('SELECT * FROM chain_outbox').get();assert.equal(final.status,'confirmed');assert.equal(final.updated_at,146000);assert.equal(final.attempts,1);assert.equal(remote.submissions,1);assert.equal(firstEnvelope.payload.timestamp,100000);
 }finally{resume.resolve();env.DB.close();}
});
test('lost network response recovers state and execution receipt without submitting again',async()=>{
 const env=fixture(),remote=node({onSubmit:()=>{throw Error('Injected lost response after execution');}});try{
  const uncertain=await processChainJob(env,'account',jobId,{fetchImpl:remote.fetchImpl,now:()=>100000});assert.equal(uncertain.status,'uncertain');
  const recovered=await processChainJob(env,'account',jobId,{fetchImpl:remote.fetchImpl,now:()=>101000});assert.equal(recovered.status,'confirmed');assert.equal(recovered.txId,txId);assert.equal(remote.submissions,1);
 }finally{env.DB.close();}
});
test('failed execution cannot become confirmed from inclusion or state alone',async()=>{
 const env=fixture(),remote=node({failed:true});try{
  const result=await processChainJob(env,'account',jobId,{fetchImpl:remote.fetchImpl,now:()=>100000});assert.equal(result.status,'submitted');assert.match(result.error,/did not execute successfully/);
  await processChainJob(env,'account',jobId,{fetchImpl:remote.fetchImpl,now:()=>101000});assert.equal(remote.submissions,1);
 }finally{env.DB.close();}
});
test('expired signed requests stay encumbered and are never automatically re-signed',async()=>{
 const env=fixture(),remote=node();try{
  const result=await processChainJob(env,'account',jobId,{fetchImpl:remote.fetchImpl,now:()=>400001});assert.equal(result.status,'uncertain');assert.match(result.error,/expired/);assert.equal(remote.submissions,0);
  assert.throws(()=>env.DB.sql.prepare('UPDATE accounts SET state=? WHERE id=?').run(JSON.stringify({inventory:[]}), 'account'),/encumbered/);
 }finally{env.DB.close();}
});
test('linked equipment checks live owner and permits replacing transferred equipment with native gear',async()=>{
 const env=fixture(),remote=node();try{
  await assert.rejects(assertEquipmentOwnership(env,'account',env.state,{fetchImpl:remote.fetchImpl}),/pending/);
  await processChainJob(env,'account',jobId,{fetchImpl:remote.fetchImpl,now:()=>100000});
  await assertEquipmentOwnership(env,'account',env.state,{fetchImpl:remote.fetchImpl});
  const transfer=node({transferred:true});transfer.setExists(true);
  await assert.rejects(assertEquipmentOwnership(env,'account',env.state,{fetchImpl:transfer.fetchImpl}),/ownership/);
  await assertEquipmentOwnership(env,'account',env.state,{newItemId:'native',fetchImpl:transfer.fetchImpl});
  await assert.rejects(assertEquipmentOwnership(env,'account',env.state,{fetchImpl:async()=>{throw Error('Node unreachable')}}),/unreachable/);
 }finally{env.DB.close();}
});
