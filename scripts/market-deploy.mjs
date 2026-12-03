/** Testnet-only immutable escrow deployment; signing material stays in ignored local files. */
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {RougeChain,Wallet,createSignedContractPublish} from '@rougechain/sdk';
import {assertTestnet,TESTNET_API,nodeJson} from '../server/chain-client.js';
const NETWORK='rougechain-devnet-1';
const DEPLOYMENT_PATH='contracts/marketplace/deployment-fee-free.json';
const args=process.argv.slice(2),index=args.indexOf('--issuer-file');if(index<0||!args[index+1])throw Error('Pass --issuer-file <ignored testnet key file>.');
const secret=JSON.parse(await readFile(resolve(args[index+1]),'utf8'));const issuer=Wallet.fromKeys(secret.publicKey,secret.privateKey);if(!issuer.verify())throw Error('Invalid testnet issuer.');
await assertTestnet();const rc=new RougeChain(TESTNET_API,{chainId:NETWORK});
const manifest=JSON.parse(await readFile('contracts/marketplace/build/manifest.json','utf8')),wasm=await readFile('contracts/marketplace/build/marketplace.wasm');
if(manifest.fixture||manifest.network!==NETWORK||manifest.treasury!==await issuer.address()||manifest.codeHash!==createHash('sha256').update(wasm).digest('hex'))throw Error('Compile the intended immutable marketplace first.');
await mkdir('.chain-secrets',{recursive:true,mode:0o700});
let deployment=await readFile(DEPLOYMENT_PATH,'utf8').then(JSON.parse).catch(()=>null);
if(deployment&&deployment.codeHash!==manifest.codeHash)throw Error('Preserve previous deployment record before changing contract bytecode.');
if(!deployment){
 const balance=await rc.getBalance(issuer.publicKey);if(Number(balance.balance||0)<20){const faucet=await rc.faucet(issuer);if(!faucet.success)throw Error('Testnet issuer faucet failed.');}
 let envelope=await readFile('.chain-secrets/market-fee-free-publish-envelope.json','utf8').then(JSON.parse).catch(()=>null);
 if(!envelope){envelope=createSignedContractPublish({...issuer.toJSON(),chainId:NETWORK},wasm);await writeFile('.chain-secrets/market-fee-free-publish-envelope.json',JSON.stringify(envelope),{mode:0o600});}
 let metadata=await nodeJson(`/contract/${envelope.predictedAddress}`).catch(()=>null),txId=null;
 if(!metadata?.success){if(Date.now()-envelope.signed.payload.timestamp>240000)throw Error('Publish envelope expired; inspect predicted address before replacement.');const published=await nodeJson('/v2/contract/publish',{method:'POST',body:envelope.signed});if(!published.success||published.address!==envelope.predictedAddress)throw Error(`Publish refused: ${published.error||'address mismatch'}`);txId=published.txId;
  for(let attempt=0;attempt<30;attempt++){metadata=await nodeJson(`/contract/${envelope.predictedAddress}`).catch(()=>null);if(metadata?.success)break;await new Promise(r=>setTimeout(r,500));}}
 if(!metadata?.success||metadata.contract.code_hash!==manifest.codeHash||metadata.contract.deployer!==issuer.publicKey)throw Error('Deployment fingerprint not visible. Rerun reconciliation.');
 deployment={network:NETWORK,api:TESTNET_API,contractAddress:envelope.predictedAddress,codeHash:manifest.codeHash,collection:manifest.collection,treasury:manifest.treasury,feeBps:0,feeRounding:'ceil',deployerPublicKey:issuer.publicKey,deployTxId:txId,createdAt:new Date().toISOString()};
 await writeFile(DEPLOYMENT_PATH,JSON.stringify(deployment,null,2)+'\n');
}
const result=await nodeJson(`/contract/${deployment.contractAddress}/query`,{method:'POST',body:{method:'info',args:{}}});
if(!result.success||result.error||result.returnData.network!==NETWORK||result.returnData.collection!==manifest.collection||result.returnData.treasury!==manifest.treasury||result.returnData.feeBps!==0||result.returnData.feeRounding!=='ceil')throw Error('Escrow info fingerprint failed.');
deployment.state='ready';deployment.info=result.returnData;
await writeFile(DEPLOYMENT_PATH,JSON.stringify(deployment,null,2)+'\n');
console.log(JSON.stringify({ready:true,network:NETWORK,contractAddress:deployment.contractAddress,codeHash:deployment.codeHash,collection:deployment.collection,treasury:deployment.treasury,deployTxId:deployment.deployTxId}));
