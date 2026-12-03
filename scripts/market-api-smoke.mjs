/** Explicit no-value testnet API exercise. Isolated SQLite; never opens hosted player data. */
import { readFile,writeFile,mkdir,access,chmod } from 'node:fs/promises';
import { Wallet,RougeChain,signMessage,signTransaction } from '@rougechain/sdk';
import { testDatabase } from '../tests/backend-db.js';
import { handleApi } from '../server/api.js';
import { TESTNET_API,assertTestnet,queryContract,chainConfig } from '../server/chain-client.js';
import { payloadFor } from '../server/market-client.js';
const flags=process.argv.slice(2),i=flags.indexOf('--issuer-file');if(i<0||!flags[i+1])throw Error('Pass --issuer-file <ignored testnet issuer file>.');
await assertTestnet();
const issuer=JSON.parse(await readFile(flags[i+1],'utf8')),relic=JSON.parse(await readFile('contracts/veilfall/deployment.json','utf8')),market=JSON.parse(await readFile('contracts/marketplace/deployment-fee-free.json','utf8'));
if(relic.network!=='rougechain-devnet-1'||market.network!=='rougechain-devnet-1')throw Error('Only the deployed testnet is allowed.');
await mkdir('.chain-secrets',{recursive:true,mode:0o700});
const file='.chain-secrets/market-api.sqlite',exists=await access(file).then(()=>true).catch(()=>false),DB=testDatabase(file,{migrate:!exists});await chmod(file,0o600);
const env={DB,ROUGECHAIN_MARKET_TRADING_ENABLED:flags.includes('--verify-node-fix')?'true':'false',ROUGECHAIN_CONTRACT_ADDRESS:relic.contractAddress,ROUGECHAIN_CONTRACT_CODE_HASH:relic.codeHash,ROUGECHAIN_ISSUER_PUBLIC_KEY:issuer.publicKey,ROUGECHAIN_ISSUER_PRIVATE_KEY:issuer.privateKey,ROUGECHAIN_MARKET_CONTRACT_ADDRESS:market.contractAddress,ROUGECHAIN_MARKET_CONTRACT_CODE_HASH:market.codeHash};
const rc=new RougeChain(TESTNET_API,{chainId:'rougechain-devnet-1'}),origin='https://veilfall-market-smoke.invalid';
const reportFile='docs/MARKET-API-SMOKE.json';let report=await readFile(reportFile,'utf8').then(JSON.parse).catch(()=>({purpose:'Isolated synthetic gameplay fixture and no-value RougeChain testnet API marketplace exercise',network:'rougechain-devnet-1',contract:market.contractAddress,startedAt:new Date().toISOString(),steps:[]}));
if(report.contract!==market.contractAddress)throw Error('Existing API smoke belongs to another deployment. Preserve its artifacts before a new run.');
async function save(step){report.steps.push(step);await writeFile(reportFile,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(step));}
async function api(user,path,body,expected=200){const r=await handleApi(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{'oai-authenticated-user-id':`market-api-${user}`,...body===undefined?{}:{Origin:origin,'Content-Type':'application/json'}},...body===undefined?{}:{body:JSON.stringify(body)}}),env,{}),d=await r.json();if(r.status!==expected)throw Error(`${path}: ${r.status} ${d.error||d.message||JSON.stringify(d)}`);return d;}
async function wallet(user){const file=`.chain-secrets/market-api-${user}.json`;let raw=await readFile(file,'utf8').then(JSON.parse).catch(()=>null);if(!raw){const w=Wallet.generateRandom();raw=w.toJSON();await writeFile(file,JSON.stringify(raw),{mode:0o600});}return Wallet.fromKeys(raw.publicKey,raw.privateKey);}
async function link(user,w){const me=await api(user,'/api/me');if(!DB.sql.prepare('SELECT address FROM wallet_links WHERE account_id=?').get(me.account.id)){const c=await api(user,'/api/chain/challenge',{publicKey:w.publicKey});await api(user,'/api/chain/link',{challengeId:c.challengeId,publicKey:w.publicKey,signature:signMessage(w.privateKey,c.message)});}return me.account.id;}
async function settle(user,intent){for(let n=0;n<12&&intent.status!=='confirmed';n++){if(intent.status==='failed')throw Error(intent.error||'Execution failed');await new Promise(r=>setTimeout(r,500));intent=(await api(user,'/api/market/settle',{intentId:intent.id})).intent;}if(intent.status!=='confirmed')throw Error(`Intent ${intent.id}: ${intent.status} ${intent.error||''}`);return intent;}
async function action(user,w,operation,params){let row=DB.sql.prepare('SELECT id FROM market_intents WHERE account_id=(SELECT id FROM accounts WHERE platform_id=?) AND operation=? ORDER BY created_at DESC LIMIT 1').get(`market-api-${user}`,operation),intent;
 if(row){const r=DB.sql.prepare('SELECT * FROM market_intents WHERE id=?').get(row.id);intent={id:r.id,status:r.status,request:JSON.parse(r.request),error:r.last_error};}
 else intent=(await api(user,'/api/market/intent',{operation,...params})).intent;
 if(intent.status==='prepared'){const signed=signTransaction(payloadFor(intent.request),w.privateKey,w.publicKey);intent=(await api(user,'/api/market/submit',{intentId:intent.id,signed})).intent;}
 return settle(user,intent);
}
try{
 const seller=await wallet('seller'),buyer=await wallet('buyer'),sellerId=await link('seller',seller),buyerId=await link('buyer',buyer);
 for(const [user,w]of [['seller',seller],['buyer',buyer]]){const balance=await rc.getBalance(w.publicKey);if(Number(balance.balance||0)<15){const result=await rc.faucet(w);if(!result.success)throw Error(`Testnet ${user} faucet failed: ${result.error}`);}}
 await save({step:'two-persistent-accounts-and-real-wallet-links',success:true,seller:await seller.address(),buyer:await buyer.address()});
 let craft=DB.sql.prepare("SELECT payload FROM reward_receipts WHERE account_id=? AND kind='craft' LIMIT 1").get(sellerId);
 if(!craft){const row=DB.sql.prepare('SELECT state FROM accounts WHERE id=?').get(sellerId),s=JSON.parse(row.state);s.materials.ore=6;s.materials.essence=2;DB.sql.prepare('UPDATE accounts SET state=? WHERE id=?').run(JSON.stringify(s),sellerId);await api('seller','/api/action',{type:'craft',payload:{recipeId:'riftblade'},requestId:'market-api-craft-v1'});craft=DB.sql.prepare("SELECT payload FROM reward_receipts WHERE account_id=? AND kind='craft' LIMIT 1").get(sellerId);}
 const itemId=JSON.parse(craft.payload).itemId;let job=(await api('seller','/api/chain/mint',{itemId})).job;
 for(let n=0;n<12&&job.status!=='confirmed';n++){await new Promise(r=>setTimeout(r,500));job=(await api('seller','/api/chain/settle',{jobId:job.id})).job;}if(job.status!=='confirmed')throw Error(`NFT mint is ${job.status}: ${job.error}`);
 const stored=DB.sql.prepare('SELECT payload FROM chain_outbox WHERE id=?').get(job.id),token=(await queryContract(chainConfig(env),'reward',{reward_id:JSON.parse(stored.payload).reward_id})).returnData;
 await save({step:'authoritative-synthetic-craft-and-native-NFT',success:true,tokenId:token.tokenId,mintTx:job.txId||job.tx_id});
 const reserve=await action('seller',seller,'reserve',{tokenId:token.tokenId,priceQuanta:'1000000001'});const reservation=DB.sql.prepare('SELECT listing_id FROM market_intents WHERE id=?').get(reserve.id).listing_id;
 await save({step:'wallet-authorized-reservation',success:true,listingId:reservation,txId:reserve.txId});
 const deposit=await action('seller',seller,'deposit',{listingId:reservation});await save({step:'native-NFT-escrow-deposit',success:true,txId:deposit.txId});
 const activate=await action('seller',seller,'activate',{listingId:reservation});await save({step:'activate-escrowed-listing',success:true,txId:activate.txId});
 const buy=await action('buyer',buyer,'buy',{listingId:reservation});await save({step:'exact-payment-purchase',success:true,txId:buy.txId});
 const imported=(await api('buyer','/api/market/import',{tokenId:token.tokenId})).item;
 await api('buyer','/api/action',{type:'equip',payload:{id:imported.itemId},requestId:'market-api-equip-v1'});
 await api('buyer','/api/action',{type:'sell',payload:{itemId:imported.itemId},requestId:'market-api-sell-v1'},409);
 const repeated=(await api('buyer','/api/market/import',{tokenId:token.tokenId})).item;if(repeated.itemId!==imported.itemId)throw Error('Import duplicated item');
 await api('seller','/api/market/import',{tokenId:token.tokenId},400);
 const status=await api('buyer','/api/market/status');if(!status.holdings.some(h=>h.tokenId===token.tokenId&&h.imported))throw Error('Buyer wallet holdings not indexed');
 await save({step:'buyer-import-equip-no-NPC-cashout-and-duplicate-protection',success:true,itemId:imported.itemId,verifiedHeight:imported.verifiedHeight});
 report.finishedAt=new Date().toISOString();report.success=true;await writeFile(reportFile,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({success:true,contract:market.contractAddress,listingId:reservation,tokenId:token.tokenId,proofFile:reportFile}));
}catch(error){report.success=false;report.blocked=true;report.blockedReason=String(error.message).slice(0,500);report.finishedAt=new Date().toISOString();await writeFile(reportFile,JSON.stringify(report,null,2)+'\n');console.error(JSON.stringify({success:false,blocked:true,reason:report.blockedReason,proofFile:reportFile}));process.exitCode=1;}finally{DB.close();}
