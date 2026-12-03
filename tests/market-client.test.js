import test from 'node:test';
import assert from 'node:assert/strict';
import { parseXrgePrice,formatQuanta,calculateTradeAmounts,validateMarketIntent,validateWalletResponse,transactionForIntent } from '../src/marketplace.js';
const chainId='rougechain-devnet-1',from='a'.repeat(3904),contractAddress='b'.repeat(40),listingId='c'.repeat(64),collection='col:389d22319506c832:VFR';
const config={chainId,contractAddress,collection,tradingEnabled:true};
const selected={operation:'buy',listingId,tokenId:7,priceQuanta:'1000000001'};
function intent(){return {id:'d'.repeat(64),operation:'buy',listingId,expiresAt:Date.now()+240000,request:{kind:'contract',type:'contract_call',chainId,from,timestamp:Date.now(),nonce:'test-nonce-12345',contractAddr:contractAddress,method:'buy',args:{network:chainId,contract:contractAddress,listingId},gasLimit:450000,attach:{symbol:'XRGE',amount:1000000001}},review:{...calculateTradeAmounts('1000000001'),networkFeeMaxXrge:0.45}};}
test('market prices preserve integer quanta and enforce nine-decimal testnet price bounds',()=>{
 assert.equal(parseXrgePrice('1.000000001'),'1000000001');assert.equal(parseXrgePrice('0.000001'),'1000');assert.equal(formatQuanta('1000000001'),'1.000000001');
 for(const value of ['1e3','0','-1','0.000000999','1000.000000001','1.1234567890','Infinity','1,000'])assert.throws(()=>parseXrgePrice(value));
 assert.equal(formatQuanta(Number.MAX_SAFE_INTEGER+1),'Unavailable');
 assert.deepEqual(calculateTradeAmounts('1001'),{priceQuanta:'1001',feeQuanta:'0',sellerProceedsQuanta:'1001'});
});
test('review rejects a changed purchase price, chain, destination, method, fee or extra call argument',()=>{
 assert.equal(validateMarketIntent(intent(),selected,config).attach.amount,1000000001);
 for(const alter of [i=>i.request.attach.amount++,i=>i.request.chainId='rougechain-mainnet-1',i=>i.request.contractAddr='f'.repeat(40),i=>i.request.method='withdraw',i=>i.request.args.recipient='attacker',i=>i.request.attach.recipient='attacker',i=>i.request.type='transfer',i=>i.request.gasLimit=3000001,i=>i.review.networkFeeMaxXrge=0.1,i=>i.review.feeQuanta='1',i=>i.expiresAt=Date.now()-1]){
  const i=intent();alter(i);assert.throws(()=>validateMarketIntent(i,selected,config));
 }
});
test('deposit review pins the token, approved collection, escrow destination and native fee',()=>{
 const i=intent();i.operation='deposit';i.request={kind:'nft_transfer',type:'nft_transfer',from,chainId,collectionId:collection,tokenId:7,to:contractAddress,fee:1,timestamp:Date.now(),nonce:'deposit-nonce-123'};i.review.networkFeeMaxXrge=1;
 const selection={operation:'deposit',listingId,tokenId:7};assert.equal(validateMarketIntent(i,selection,config).type,'nft_transfer');
 for(const alter of [v=>v.request.tokenId=8,v=>v.request.to='a'.repeat(40),v=>v.request.fee=2,v=>v.request.salePrice=1]){const changed=structuredClone(i);alter(changed);assert.throws(()=>validateMarketIntent(changed,selection,config));}
});
test('wallet response must sign the exact reviewed payload with the linked public key',()=>{
 const p=transactionForIntent(intent());const response={payload:p,signature:'a'.repeat(6618),publicKey:from,signedPayload:JSON.stringify(p)};
 const envelope=validateWalletResponse(response,p);assert.equal(envelope.public_key,from);assert.equal(Buffer.from(envelope.payload_bytes_hex,'hex').toString(),response.signedPayload);
 assert.throws(()=>validateWalletResponse({...response,publicKey:'b'.repeat(3904)},p));
 assert.throws(()=>validateWalletResponse({...response,payload:{...p,chainId:'rougechain-mainnet-1'}},p));
 assert.throws(()=>validateWalletResponse({...response,signedPayload:JSON.stringify({...p,attach:{symbol:'XRGE',amount:2000000000}})},p));
});
test('reservation review matches exact relic and asking price without attached payment',()=>{
 const i=intent();i.operation='reserve';i.request.method='reserve_listing';i.request.args={network:chainId,contract:contractAddress,listingId,tokenId:7,price:1000000001};delete i.request.attach;
 const selection={operation:'reserve',tokenId:7,priceQuanta:'1000000001'};
 assert.equal(validateMarketIntent(i,selection,config).method,'reserve_listing');
 for(const alter of [v=>v.request.args.tokenId=8,v=>v.request.args.price=1000000002,v=>v.request.attach={symbol:'XRGE',amount:1},v=>v.request.timestamp=Date.now()-241000]){const changed=structuredClone(i);alter(changed);assert.throws(()=>validateMarketIntent(changed,selection,config));}
});

test('paused or missing trading authorization prevents purchase signing but preserves cancellation',()=>{
 for(const tradingEnabled of [false,undefined,null,'true'])assert.throws(()=>validateMarketIntent(intent(),selected,{...config,tradingEnabled}));
 const i=intent();i.operation='cancel';i.request.method='cancel_listing';delete i.request.attach;
 assert.equal(validateMarketIntent(i,{operation:'cancel',listingId,tokenId:7},{...config,tradingEnabled:false}).method,'cancel_listing');
});
