/** Explicit no-value testnet deployment. Never prints or transmits a private key. */
import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { RougeChain, Wallet, createSignedContractPublish } from '@rougechain/sdk';
import { TESTNET_API,assertTestnet,nodeJson,assertDeployment,queryContract,reconcileJob } from '../server/chain-client.js';
import { TESTNET_CHAIN_ID,sha256Text } from '../server/chain-auth.js';
const flags=process.argv.slice(2),i=flags.indexOf('--issuer-file');
if(i<0||!flags[i+1])throw Error('Pass --issuer-file <ignored local testnet key file>.');
const raw=JSON.parse(await readFile(resolve(flags[i+1]),'utf8'));
const wallet=Wallet.fromKeys(raw.publicKey,raw.privateKey);
if(!wallet.verify())throw Error('Invalid issuer keypair.');
const stats=await assertTestnet();
const rc=new RougeChain(TESTNET_API,{chainId:TESTNET_CHAIN_ID});
const wasm=await readFile('contracts/veilfall/build/veilfall.wasm');
const manifest=JSON.parse(await readFile('contracts/veilfall/build/manifest.json','utf8'));
if(manifest.fixture||manifest.issuerPublicKey!==wallet.publicKey||manifest.codeHash!==createHash('sha256').update(wasm).digest('hex'))throw Error('Compile the contract for this issuer before deployment.');
await mkdir('.chain-secrets',{recursive:true,mode:0o700});
const publicFile='contracts/veilfall/deployment.json';
let deployment=await readFile(publicFile,'utf8').then(JSON.parse).catch(()=>null);
if(deployment&&deployment.codeHash!==manifest.codeHash)throw Error('Existing deployment has another code hash. Preserve its record before deploying a new version.');
if(!deployment){
 const balance=await rc.getBalance(wallet.publicKey);
 if(Number(balance.balance||balance.xrge||0)<20){
   const faucet=await rc.faucet(wallet);if(!faucet.success)throw Error(`Testnet faucet failed: ${faucet.error||'unknown error'}`);
   console.log(JSON.stringify({step:'testnet-faucet',success:true}));
 }
 let stored=await readFile('.chain-secrets/publish-envelope.json','utf8').then(JSON.parse).catch(()=>null);
 if(!stored){stored=createSignedContractPublish({publicKey:wallet.publicKey,privateKey:wallet.privateKey,chainId:TESTNET_CHAIN_ID},wasm);await writeFile('.chain-secrets/publish-envelope.json',JSON.stringify(stored),{mode:0o600});}
 let metadata=await nodeJson(`/contract/${stored.predictedAddress}`).catch(()=>null);
 let txId=null;
 if(!metadata?.success){
   if(Date.now()-stored.signed.payload.timestamp>240000)throw Error('Stored publish request has expired. Inspect its predicted address before replacing it.');
   const submitted=await nodeJson('/v2/contract/publish',{method:'POST',body:stored.signed});
   if(!submitted.success||submitted.address!==stored.predictedAddress)throw Error(`Testnet publish failed: ${submitted.error||'address mismatch'}`);
   txId=submitted.txId;
   console.log(JSON.stringify({step:'publish-submitted',contract:submitted.address,txId}));
   for(let n=0;n<20;n++){metadata=await nodeJson(`/contract/${stored.predictedAddress}`).catch(()=>null);if(metadata?.success)break;await new Promise(r=>setTimeout(r,500));}
 }
 if(!metadata?.success||metadata.contract.code_hash!==manifest.codeHash)throw Error('Published code is not yet visible; rerun to reconcile without republishing.');
 deployment={network:TESTNET_CHAIN_ID,api:TESTNET_API,contractAddress:stored.predictedAddress,codeHash:manifest.codeHash,issuerPublicKey:wallet.publicKey,issuerAddress:await wallet.address(),deployTxId:txId,createdAt:new Date().toISOString(),state:'deployed-uninitialized'};
 await writeFile(publicFile,JSON.stringify(deployment,null,2)+'\n');
}
const config={api:TESTNET_API,chainId:TESTNET_CHAIN_ID,contract:deployment.contractAddress,codeHash:deployment.codeHash,publicKey:wallet.publicKey,privateKey:wallet.privateKey};
await assertDeployment(config);
let info=await queryContract(config,'info',{});
if(!info.returnData.ready){
 const setup=await rc.contracts.execute(wallet,config.contract,'setup',{network:TESTNET_CHAIN_ID,contract:config.contract},{gasLimit:800000});
 if(!setup.success)throw Error(`Testnet setup failed: ${setup.error}`);
 deployment.setupTxId=setup.txId;
 for(let n=0;n<20;n++){info=await queryContract(config,'info',{});if(info.returnData.ready)break;await new Promise(r=>setTimeout(r,500));}
 if(!info.returnData.ready)throw Error('Setup is submitted but not yet committed. Rerun to reconcile.');
}
deployment.state='ready';deployment.collection=info.returnData.collection;
if(flags.includes('--proof')){
 const id=await sha256Text(`${config.contract}|deployment-smoke-test-v1`);
 const args={network:TESTNET_CHAIN_ID,contract:config.contract,reward_id:id,owner:deployment.issuerAddress,template:'riftblade',receipt_hash:await sha256Text('Synthetic deployment smoke test; not a player reward'),character_hash:await sha256Text('Synthetic test character'),sequence:1,level:12,chapter:1};
 let record=await queryContract(config,'reward',{reward_id:id});let txId=deployment.proof?.txId||null;
 if(!record.returnData.exists){
   const mint=await rc.contracts.execute(wallet,config.contract,'mint_item',args,{gasLimit:800000});
   if(!mint.success)throw Error(`Testnet mint failed: ${mint.error}`);txId=mint.txId;
   deployment.proof={txId,rewardId:id,status:'submitted'};await writeFile(publicFile,JSON.stringify(deployment,null,2)+'\n');
 }
 let result;
 for(let n=0;n<20;n++){result=await reconcileJob(config,{kind:'item',payload:JSON.stringify(args),tx_id:txId});if(result.confirmed)break;await new Promise(r=>setTimeout(r,500));}
 deployment.proof={...deployment.proof,...result,status:result.confirmed?'confirmed':'submitted',rewardId:id,purpose:'Synthetic no-value deployment smoke test, not a gameplay reward'};
 if(!result.confirmed){await writeFile(publicFile,JSON.stringify(deployment,null,2)+'\n');throw Error('Proof transaction is submitted but not yet fully reconciled.');}
}
await writeFile(publicFile,JSON.stringify(deployment,null,2)+'\n');
console.log(JSON.stringify({network:TESTNET_CHAIN_ID,state:deployment.state,contractAddress:deployment.contractAddress,codeHash:deployment.codeHash,collection:deployment.collection,proof:deployment.proof||null}));
