/** Isolated SQLite API harness. Never opens production DB or submits a mainnet transaction. */
import { readFile,writeFile,mkdir,access,chmod } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Wallet,signMessage } from '@rougechain/sdk';
import { testDatabase } from '../tests/backend-db.js';
import { handleApi } from '../server/api.js';
import { assertTestnet } from '../server/chain-client.js';
const flags=process.argv.slice(2),i=flags.indexOf('--issuer-file');
if(i<0||!flags[i+1])throw Error('Pass --issuer-file <ignored local testnet issuer file>.');
await assertTestnet();
const issuer=JSON.parse(await readFile(resolve(flags[i+1]),'utf8'));
const deployment=JSON.parse(await readFile('contracts/veilfall/deployment.json','utf8'));
if(deployment.network!=='rougechain-devnet-1'||deployment.issuerPublicKey!==issuer.publicKey)throw Error('Wrong testnet deployment/issuer.');
await mkdir('.chain-secrets',{recursive:true,mode:0o700});
const playerFile='.chain-secrets/smoke-player.json',databaseFile='.chain-secrets/smoke.sqlite';
let raw=await readFile(playerFile,'utf8').then(JSON.parse).catch(()=>null);
if(!raw){const w=Wallet.generateRandom();raw={publicKey:w.publicKey,privateKey:w.privateKey};await writeFile(playerFile,JSON.stringify(raw),{mode:0o600});}
const player=Wallet.fromKeys(raw.publicKey,raw.privateKey);if(!player.verify())throw Error('Invalid smoke player key.');
const exists=await access(databaseFile).then(()=>true).catch(()=>false),DB=testDatabase(databaseFile,{migrate:!exists});await chmod(databaseFile,0o600);
const env={DB,ROUGECHAIN_CONTRACT_ADDRESS:deployment.contractAddress,ROUGECHAIN_CONTRACT_CODE_HASH:deployment.codeHash,ROUGECHAIN_ISSUER_PUBLIC_KEY:issuer.publicKey,ROUGECHAIN_ISSUER_PRIVATE_KEY:issuer.privateKey};
const origin='https://veilfall-smoke.invalid',identity='isolated-chain-smoke-player-v1';
const report={purpose:'Isolated API harness with synthetic resources, no production account or monetary value',network:deployment.network,contract:deployment.contractAddress,playerAddress:await player.address(),startedAt:new Date().toISOString(),steps:[]};
async function api(path,body,expected=200){
 const method=body===undefined?'GET':'POST';
 // This header is injected by the trusted Sites proxy in production. Here handleApi runs IN PROCESS.
 const request=new Request(`${origin}${path}`,{method,headers:{'oai-authenticated-user-id':identity,...body===undefined?{}:{Origin:origin,'Content-Type':'application/json'}},...body===undefined?{}:{body:JSON.stringify(body)}});
 const response=await handleApi(request,env,{}),data=await response.json();
 if(response.status!==expected)throw Error(`${path} returned ${response.status}: ${data.error||JSON.stringify(data)}`);
 return data;
}
async function settle(job){
 for(let n=0;n<12&&job.status!=='confirmed';n++){await new Promise(r=>setTimeout(r,700));job=(await api('/api/chain/settle',{jobId:job.id})).job;}
 if(job.status!=='confirmed')throw Error(`Settlement ${job.id} is ${job.status}: ${job.last_error||''}`);
 return job;
}
try{
 const me=await api('/api/me'),accountId=me.account.id;
 report.steps.push({step:'persistent-account',success:true});
 if(!DB.sql.prepare('SELECT address FROM wallet_links WHERE account_id=?').get(accountId)){
  const challenge=await api('/api/chain/challenge',{publicKey:player.publicKey});
  const proof={challengeId:challenge.challengeId,publicKey:player.publicKey,signature:signMessage(player.privateKey,challenge.message)};
  const linked=await api('/api/chain/link',proof);if(linked.wallet.address!==report.playerAddress)throw Error('Linked address mismatch');
  await api('/api/chain/link',proof,401);
 }
 report.steps.push({step:'real-ML-DSA-wallet-link-and-single-use-challenge',success:true});
 let craft=DB.sql.prepare("SELECT payload FROM reward_receipts WHERE account_id=? AND kind='craft' LIMIT 1").get(accountId);
 if(!craft){
  // Only this isolated disposable fixture database receives synthetic resources. The HTTP API
  // does not accept resource mutations; real hosted players must earn materials in expeditions.
  const row=DB.sql.prepare('SELECT state FROM accounts WHERE id=?').get(accountId),state=JSON.parse(row.state);
  state.materials.ore=6;state.materials.essence=2;
  DB.sql.prepare('UPDATE accounts SET state=? WHERE id=?').run(JSON.stringify(state),accountId);
  await api('/api/action',{type:'craft',payload:{recipeId:'riftblade'},requestId:'chain-smoke-craft-v1'});
  craft=DB.sql.prepare("SELECT payload FROM reward_receipts WHERE account_id=? AND kind='craft' LIMIT 1").get(accountId);
 }
 const itemId=JSON.parse(craft.payload).itemId;
 const minted=await settle((await api('/api/chain/mint',{itemId})).job);
 const replay=(await api('/api/chain/mint',{itemId})).job;if(replay.id!==minted.id||replay.tx_id!==minted.tx_id)throw Error('Repeated mint changed settlement identity');
 await api('/api/action',{type:'sell',payload:{itemId},requestId:'chain-smoke-sell-v1'},409);
 await api('/api/action',{type:'equip',payload:{id:itemId},requestId:'chain-smoke-equip-v1'});
 report.steps.push({step:'server-craft-native-NFT-mint-replay-encumbrance-and-equipment',success:true,jobId:minted.id,txId:minted.tx_id,itemId});
 const checkpoint=await settle((await api('/api/chain/checkpoint',{})).job);
 report.steps.push({step:'character-skills-quests-checkpoint',success:true,jobId:checkpoint.id,txId:checkpoint.tx_id});
 const status=await api('/api/chain/status');if(status.wallet.address!==report.playerAddress||!status.configured)throw Error('Chain status mismatch');
 if(status.eligibleItems.some(item=>item.id===itemId))throw Error('Settled item still eligible');
 report.steps.push({step:'API-status-verified',success:true,finalizedHeight:status.node.finalizedHeight});
 report.finishedAt=new Date().toISOString();report.success=true;
 await writeFile('docs/CHAIN-SMOKE.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{DB.close();}
