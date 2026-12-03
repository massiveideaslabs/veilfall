/** Live no-value testnet contract proof. All generated private keys and resume state are ignored. */
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {RougeChain,Wallet} from '@rougechain/sdk';
import {TESTNET_API,assertTestnet,nodeJson} from '../server/chain-client.js';
const NETWORK='rougechain-devnet-1',flags=process.argv.slice(2),flag=flags.indexOf('--issuer-file');if(flag<0||!flags[flag+1])throw Error('Pass --issuer-file <ignored testnet key file>.');
await assertTestnet();const rc=new RougeChain(TESTNET_API,{chainId:NETWORK}),issuerKeys=JSON.parse(await readFile(resolve(flags[flag+1]),'utf8')),issuer=Wallet.fromKeys(issuerKeys.publicKey,issuerKeys.privateKey);
const market=JSON.parse(await readFile('contracts/marketplace/deployment-fee-free.json','utf8')),relic=JSON.parse(await readFile('contracts/veilfall/deployment.json','utf8'));
if(market.network!==NETWORK||relic.network!==NETWORK)throw Error('Testnet only.');
const metadata=await nodeJson(`/contract/${market.contractAddress}`);assert.equal(metadata.contract.code_hash,market.codeHash);assert.equal(metadata.contract.deployer,issuer.publicKey);
await mkdir('.chain-secrets',{recursive:true,mode:0o700});
const hash=s=>createHash('sha256').update(s).digest('hex');
async function wallet(label){const file=`.chain-secrets/market-${label}.json`;let k=await readFile(file,'utf8').then(JSON.parse).catch(()=>null);if(!k){k=Wallet.generateRandom().toJSON();await writeFile(file,JSON.stringify({network:NETWORK,...k}),{mode:0o600});}const w=Wallet.fromKeys(k.publicKey,k.privateKey);if(Number((await rc.getBalance(w.publicKey)).balance)<10){const f=await rc.faucet(w);if(!f.success)throw Error(`Faucet refused for ${label}: ${f.error}`);}return w;}
const seller=await wallet('seller'),buyer=await wallet('buyer'),challenger=await wallet('challenger'),sellerAddress=await seller.address(),buyerAddress=await buyer.address(),challengerAddress=await challenger.address();
const progressFile='.chain-secrets/market-fee-free-smoke-progress.json';let progress=await readFile(progressFile,'utf8').then(JSON.parse).catch(()=>({contract:market.contractAddress,steps:{}}));assert.equal(progress.contract,market.contractAddress);
const save=()=>writeFile(progressFile,JSON.stringify(progress,null,2)+'\n',{mode:0o600});
const report={purpose:'Synthetic seller/buyers and no-value RougeChain testnet tokens; not production trading',network:NETWORK,contract:market.contractAddress,codeHash:market.codeHash,seller:sellerAddress,buyer:buyerAddress,challenger:challengerAddress,startedAt:new Date().toISOString(),checks:[]};
const query=async(method,args={})=>{const r=await nodeJson(`/contract/${market.contractAddress}/query`,{method:'POST',body:{method,args}});if(!r.success||r.error)throw Error(`Query ${method}: ${r.error}`);return r.returnData;};
async function receipt(txId,key,type='contract_call'){
 for(let n=0;n<40;n++){const r=await nodeJson(`/tx/${txId}/receipt`).catch(()=>null),s=await assertTestnet();if(r?.receipt){assert.equal(r.receipt.tx_hash,txId);assert.equal(r.receipt.from,key);assert.equal(r.receipt.tx_type,type);if(r.receipt.status!=='Success')throw Error(`Execution failed: ${JSON.stringify(r.receipt.status)}`);if(s.finalized_height>=r.receipt.block_height)return{txId,height:r.receipt.block_height,finalizedHeight:s.finalized_height};}await new Promise(r=>setTimeout(r,500));}throw Error('Waiting for execution/finality; rerun to reconcile.');
}
function txId(result){const id=result.txId||result.txHash||result.tx_hash||result.hash;if(!/^[0-9a-f]{64}$/.test(id||''))throw Error(`No transaction ID; response fields ${Object.keys(result).join(',')}`);return id;}
async function gasFor(w,method,args,attach){const q=await nodeJson(`/contract/${market.contractAddress}/query`,{method:'POST',body:{method,args,caller:w.publicKey,...(attach?{attach:{symbol:'XRGE',amount:attach}}:{})}});if(!q.success||q.error||!Number.isSafeInteger(q.gasUsed))throw Error(`Gas quote ${method}: ${q.error||'invalid quote'}`);const limit=Math.ceil(q.gasUsed*1.5)+1000;if(limit>3000000)throw Error(`Gas quote exceeds the application's 3M cap: ${limit}`);return limit;}
async function execute(label,w,method,args,attach){
 if(progress.steps[label]){await receipt(progress.steps[label].txId,w.publicKey);return progress.steps[label];}
 const gasLimit=await gasFor(w,method,args,attach);const r=await rc.contracts.execute(w,market.contractAddress,method,args,{gasLimit,...(attach?{attach:{symbol:'XRGE',amount:attach}}:{})});if(!r.success)throw Error(`${label}: ${r.error}`);
 progress.steps[label]={txId:txId(r),method,gasLimit,feeXrge:r.fee};await save();const checked=await receipt(progress.steps[label].txId,w.publicKey);return {...progress.steps[label],...checked};
}
async function mint(label){
 const reward=hash(`${market.contractAddress}|escrow-smoke-${label}`);let q=await nodeJson(`/contract/${relic.contractAddress}/query`,{method:'POST',body:{method:'reward',args:{reward_id:reward}}});
 if(!q.returnData?.exists){const a={network:NETWORK,contract:relic.contractAddress,reward_id:reward,owner:sellerAddress,template:'riftblade',receipt_hash:hash(`Synthetic escrow test ${label}`),character_hash:hash('Synthetic seller, no gameplay entitlement'),sequence:label==='sale'?1:2,level:12,chapter:1};const r=await rc.contracts.execute(issuer,relic.contractAddress,'mint_item',a,{gasLimit:5000000});if(!r.success)throw Error(`Smoke mint failed ${r.error}`);progress.steps[`mint-${label}`]={txId:txId(r)};await save();await receipt(txId(r),issuer.publicKey);q=await nodeJson(`/contract/${relic.contractAddress}/query`,{method:'POST',body:{method:'reward',args:{reward_id:reward}}});}
 assert.equal(q.returnData.owner,sellerAddress);return q.returnData.tokenId;
}
async function deposit(label,token){
 const nft=await nodeJson(`/nft/token/${encodeURIComponent(market.collection)}/${token}`);
 if(nft.owner===market.contractAddress)return progress.steps[label];
 if(progress.steps[label])return progress.steps[label];
 assert.equal(nft.owner,sellerAddress);const r=await rc.nft.transfer(seller,{collectionId:market.collection,tokenId:token,to:market.contractAddress});if(!r.success){
  const info=await query('info'),owned=await nodeJson(`/nft/owner/${market.contractAddress}`),balance=await rc.getBalance(market.contractAddress),stats=await assertTestnet();
  Object.assign(report,{success:false,blocked:true,blockedStage:'native-nft-deposit',error:String(r.error),finishedAt:new Date().toISOString(),collection:market.collection,tokenId:token,owner:nft.owner,expectedSignerAddress:sellerAddress,signerPublicKeySha256:hash(seller.publicKey),info,contractNftOwnerResponse:owned,contractBalance:balance,finalizedHeight:stats.finalized_height,steps:progress.steps});
  await writeFile('contracts/marketplace/smoke.json',JSON.stringify(report,null,2)+'\n');throw Error(`Deposit refused: ${r.error}`);
 }
 progress.steps[label]={txId:txId(r)};await save();await receipt(txId(r),seller.publicKey,'nft_transfer');const after=await nodeJson(`/nft/token/${encodeURIComponent(market.collection)}/${token}`);assert.equal(after.owner,market.contractAddress);return progress.steps[label];
}
const domain={network:NETWORK,contract:market.contractAddress},saleId=hash(`${market.contractAddress}|sale-v1`),cancelId=hash(`${market.contractAddress}|cancel-v1`),saleArgs={...domain,listingId:saleId},cancelArgs={...domain,listingId:cancelId},price=1234567891,fee=0,proceeds=price;
const saleToken=await mint('sale'),cancelToken=await mint('cancel');
await execute('reserve-sale',seller,'reserve_listing',{...saleArgs,tokenId:saleToken,price});await deposit('deposit-sale',saleToken);
let listing=await query('listing',{listingId:saleId});if(listing.status!=='sold')await execute('activate-sale',seller,'activate_listing',saleArgs);
listing=await query('listing',{listingId:saleId});
if(listing.status!=='sold'){
 const beforeOwner=(await nodeJson(`/nft/token/${encodeURIComponent(market.collection)}/${saleToken}`)).owner;assert.equal(beforeOwner,market.contractAddress);
 for(const [name,w,amount]of[['underpayment',buyer,price-1],['overpayment',buyer,price+1],['self-trade',seller,price]]){const bad=await rc.contracts.execute(w,market.contractAddress,'buy',saleArgs,{gasLimit:5000000,attach:{symbol:'XRGE',amount}});assert.equal(bad.success,false,`${name} must be rejected`);report.checks.push({check:name,rejected:true});}
 const balancesBefore={seller:Math.round((await rc.getBalance(seller.publicKey)).balance*1e9),treasury:Math.round((await rc.getBalance(issuer.publicKey)).balance*1e9)};progress.balancesBefore=balancesBefore;await save();
 // Competing signed buyers use one immutable listing. At most one can execute successfully.
 const buyGas=await gasFor(buyer,'buy',saleArgs,price);progress.buyGas=buyGas;await save();const attempts=await Promise.all([buyer,challenger].map(w=>rc.contracts.execute(w,market.contractAddress,'buy',saleArgs,{gasLimit:buyGas,attach:{symbol:'XRGE',amount:price}})));
 progress.purchaseAttempts=attempts.map((r,i)=>({wallet:i===0?'buyer':'challenger',success:r.success,txId:r.success?txId(r):null,error:r.success?null:r.error}));await save();
 for(let i=0;i<attempts.length;i++){if(attempts[i].success){try{await receipt(txId(attempts[i]),[buyer,challenger][i].publicKey);progress.steps.sale={txId:txId(attempts[i]),wallet:i===0?'buyer':'challenger'};}catch(e){if(!/Execution failed/.test(e.message))throw e;}}}await save();
 listing=await query('listing',{listingId:saleId});assert.equal(listing.status,'sold');
 const after={seller:Math.round((await rc.getBalance(seller.publicKey)).balance*1e9),treasury:Math.round((await rc.getBalance(issuer.publicKey)).balance*1e9)};
 assert.equal(after.seller-balancesBefore.seller,proceeds);assert.equal(after.treasury-balancesBefore.treasury,0,'the marketplace must not pay a platform treasury');progress.payouts={priceQuanta:price,sellerProceedsQuanta:proceeds,feeQuanta:fee,sellerObservedDelta:after.seller-balancesBefore.seller,treasuryObservedDelta:after.treasury-balancesBefore.treasury};await save();
}
assert.equal(listing.status,'sold');const winner=listing.buyer;assert.ok([buyerAddress,challengerAddress].includes(winner));assert.equal((await nodeJson(`/nft/token/${encodeURIComponent(market.collection)}/${saleToken}`)).owner,winner);
const duplicate=await rc.contracts.execute(winner===buyerAddress?buyer:challenger,market.contractAddress,'buy',saleArgs,{gasLimit:5000000,attach:{symbol:'XRGE',amount:price}});assert.equal(duplicate.success,false);
report.checks.push({check:'atomic-sale-single-winner-full-seller-payout-no-marketplace-fee',success:true,listingId:saleId,tokenId:saleToken,winner,txId:progress.steps.sale?.txId,payouts:progress.payouts,attempts:progress.purchaseAttempts});
await execute('reserve-cancel',seller,'reserve_listing',{...cancelArgs,tokenId:cancelToken,price});await deposit('deposit-cancel',cancelToken);
let cancelled=await query('listing',{listingId:cancelId});if(cancelled.status!=='cancelled'){
 await execute('activate-cancel',seller,'activate_listing',cancelArgs);const wrong=await rc.contracts.execute(buyer,market.contractAddress,'cancel_listing',cancelArgs,{gasLimit:5000000});assert.equal(wrong.success,false);
 await execute('cancel',seller,'cancel_listing',cancelArgs);
}
assert.equal((await query('listing',{listingId:cancelId})).status,'cancelled');assert.equal((await nodeJson(`/nft/token/${encodeURIComponent(market.collection)}/${cancelToken}`)).owner,sellerAddress);
report.checks.push({check:'seller-only-cancel-returns-escrow',success:true,listingId:cancelId,tokenId:cancelToken,txId:progress.steps.cancel.txId});
const lateId=hash(`${market.contractAddress}|late-v1`),lateArgs={...domain,listingId:lateId};
await execute('reserve-late',seller,'reserve_listing',{...lateArgs,tokenId:cancelToken,price});await execute('cancel-before-deposit',seller,'cancel_listing',lateArgs);await deposit('late-deposit',cancelToken);await execute('recover-late',seller,'cancel_listing',lateArgs);
assert.equal((await nodeJson(`/nft/token/${encodeURIComponent(market.collection)}/${cancelToken}`)).owner,sellerAddress);
report.checks.push({check:'late-deposit-recovery-after-cancellation',success:true,listingId:lateId,txId:progress.steps['recover-late'].txId});
report.gas=Object.fromEntries(Object.entries(progress.steps).filter(([,v])=>v.gasLimit).map(([k,v])=>[k,{gasLimit:v.gasLimit,feeXrge:v.feeXrge}]));report.gas.buy={gasLimit:progress.buyGas,feeXrge:progress.buyGas/1000000};report.gas.nativeDepositFeeXrge=1;report.info=await query('info');report.finalizedHeight=(await assertTestnet()).finalized_height;report.finishedAt=new Date().toISOString();report.success=true;
await writeFile('contracts/marketplace/smoke.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({success:true,contract:market.contractAddress,soldToken:saleToken,saleTx:progress.steps.sale.txId,cancelTx:progress.steps.cancel.txId,lateRecoveryTx:progress.steps['recover-late'].txId,payouts:progress.payouts,finalizedHeight:report.finalizedHeight}));
