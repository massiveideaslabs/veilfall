import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
execFileSync(process.execPath,['scripts/market-build.mjs','--test-fixture'],{stdio:'pipe'});
const wasm=await readFile(new URL('../contracts/marketplace/build/test-fixture.wasm',import.meta.url));
const manifest=JSON.parse(await readFile(new URL('../contracts/marketplace/build/test-fixture-manifest.json',import.meta.url)));
const KEY_A='a'.repeat(3904),KEY_B='b'.repeat(3904),KEY_C='d'.repeat(3904),ADDR_A='rouge1'+'a'.repeat(58),ADDR_B='rouge1'+'b'.repeat(58),ADDR_C='rouge1'+'d'.repeat(58),CONTRACT='c'.repeat(40),COLLECTION=manifest.collection,TREASURY=manifest.treasury;
const addresses=new Map([[KEY_A,ADDR_A],[KEY_B,ADDR_B],[KEY_C,ADDR_C]]);
const base={network:'rougechain-devnet-1',contract:CONTRACT,listingId:'1'.repeat(64)},reserve={...base,tokenId:1,price:1000001};
async function harness(){
 let storage=new Map(),nfts=new Map([[1,ADDR_A]]),balances=new Map([[ADDR_A,100000000000000n],[ADDR_B,100000000000000n],[ADDR_C,100000000000000n],[CONTRACT,0n],[TREASURY,0n]]),events=[];
 let refusePay='',refuseNft=false;
 async function call(method,args={},caller=KEY_A,attachment=0n,symbol='XRGE'){
   let instance,output;const staged=new Map(storage),owners=new Map(nfts),bank=new Map(balances),emitted=[...events];
   const callerAddress=addresses.get(caller);if(attachment){bank.set(callerAddress,bank.get(callerAddress)-attachment);bank.set(CONTRACT,bank.get(CONTRACT)+attachment);}
   const input=new TextEncoder().encode(JSON.stringify(args));
   const read=(p,n)=>new TextDecoder().decode(new Uint8Array(instance.exports.memory.buffer,p,n));
   const put=(p,n,s)=>{const b=new TextEncoder().encode(s);if(b.length>n)return -2;new Uint8Array(instance.exports.memory.buffer,p,b.length).set(b);return b.length;};
   const env={
     host_get_caller:(p,n)=>put(p,n,caller),host_get_self_addr:(p,n)=>put(p,n,CONTRACT),host_get_args_len:()=>input.length,
     host_read_args:(p,n)=>{if(n<input.length)return-1;new Uint8Array(instance.exports.memory.buffer,p,input.length).set(input);return input.length;},
     host_storage_read:(k,kl,p,n)=>staged.has(read(k,kl))?put(p,n,staged.get(read(k,kl))):-1,
     host_storage_write:(k,kl,v,vl)=>staged.set(read(k,kl),read(v,vl)),host_get_attached_amount:()=>attachment,host_get_attached_symbol:(p,n)=>attachment?put(p,n,symbol):0,
     host_get_block_time:()=>1795060800n,host_pqc_pubkey_to_address:(k,kl,p,n)=>{assert.equal(kl,1952,'host ABI requires raw public-key bytes, never hex text');const hex=Buffer.from(new Uint8Array(instance.exports.memory.buffer,k,kl)).toString('hex');return addresses.has(hex)?put(p,n,addresses.get(hex)):-1;},
     host_nft_owner:(c,cl,t,p,n)=>read(c,cl)===COLLECTION&&owners.has(Number(t))?put(p,n,owners.get(Number(t))):-1,
     host_nft_transfer:(c,cl,t,to,tl)=>{if(refuseNft||read(c,cl)!==COLLECTION||owners.get(Number(t))!==CONTRACT)return 1;owners.set(Number(t),read(to,tl));return 0;},
     host_transfer:(to,tl,amount)=>{const dest=read(to,tl);if(dest===refusePay||amount<0n||bank.get(CONTRACT)<amount)return return1();bank.set(CONTRACT,bank.get(CONTRACT)-amount);bank.set(dest,(bank.get(dest)||0n)+amount);return 0;},
     host_emit_event:(t,tl,d,dl)=>emitted.push({topic:read(t,tl),data:JSON.parse(read(d,dl))}),host_set_return:(p,n)=>output=JSON.parse(read(p,n)),
   };
   instance=(await WebAssembly.instantiate(wasm,{env})).instance;instance.exports[method]();storage=staged;nfts=owners;balances=bank;events=emitted;return output;
 }
 function return1(){return 1;}
 return{call,deposit:(id=1)=>nfts.set(id,CONTRACT),setOwner:(id,owner)=>owner?nfts.set(id,owner):nfts.delete(id),get owners(){return nfts;},get bank(){return balances;},get events(){return events;},set refusePay(v){refusePay=v;},set refuseNft(v){refuseNft=v;}};
}
async function active(h){await h.call('reserve_listing',reserve);h.deposit();return h.call('activate_listing',base);}
test('escrow reserve requires wallet ownership before deposit and exact network/deployment',async()=>{
 const h=await harness();await assert.rejects(h.call('reserve_listing',reserve,KEY_B),WebAssembly.RuntimeError);
 await assert.rejects(h.call('reserve_listing',{...reserve,network:'rougechain-mainnet-1'}),WebAssembly.RuntimeError);
 await assert.rejects(h.call('reserve_listing',{...reserve,contract:'e'.repeat(40)}),WebAssembly.RuntimeError);
 h.deposit();await assert.rejects(h.call('reserve_listing',reserve),WebAssembly.RuntimeError);assert.equal(h.owners.get(1),CONTRACT);
});
test('escrow reservation is idempotent, prices immutable, older reservation cannot recover newer custody',async()=>{
 const h=await harness();assert.equal((await h.call('reserve_listing',reserve)).status,'reserved');await h.call('reserve_listing',reserve);assert.equal((await h.call('info')).totalListings,1);
 await assert.rejects(h.call('reserve_listing',{...reserve,price:9999}),WebAssembly.RuntimeError);
 const next={...reserve,listingId:'2'.repeat(64)};await h.call('reserve_listing',next);h.deposit();await h.call('activate_listing',next);
 assert.equal((await h.call('cancel_listing',base)).status,'superseded');assert.equal(h.owners.get(1),CONTRACT);
 await assert.rejects(h.call('reserve_listing',{...reserve,listingId:'3'.repeat(64)}),WebAssembly.RuntimeError);
});
test('escrow activation and cancellation require seller, cancellation returns custody including late deposits',async()=>{
 const h=await harness();await h.call('reserve_listing',reserve);await assert.rejects(h.call('activate_listing',base),WebAssembly.RuntimeError);
 await h.call('cancel_listing',base);h.deposit();await assert.rejects(h.call('cancel_listing',base,KEY_B),WebAssembly.RuntimeError);
 await h.call('cancel_listing',base);assert.equal(h.owners.get(1),ADDR_A);await assert.rejects(h.call('activate_listing',base),WebAssembly.RuntimeError);
 const h2=await harness();await active(h2);await assert.rejects(h2.call('activate_listing',base,KEY_B),WebAssembly.RuntimeError);await h2.call('cancel_listing',base);assert.equal(h2.owners.get(1),ADDR_A);
});
test('escrow purchase enforces exact payment, rejects self-trade, and pays the seller in full with no marketplace fee',async()=>{
 const h=await harness();await active(h);const before=new Map(h.bank);
 for(const [key,pay,sym]of[[KEY_A,1000001n,'XRGE'],[KEY_B,1000000n,'XRGE'],[KEY_B,1000002n,'XRGE'],[KEY_B,1000001n,'EVIL']])await assert.rejects(h.call('buy',base,key,pay,sym),WebAssembly.RuntimeError);
 assert.deepEqual(h.bank,before);assert.equal(h.owners.get(1),CONTRACT);
 const result=await h.call('buy',base,KEY_B,1000001n);assert.equal(result.status,'sold');assert.equal(result.buyer,ADDR_B);assert.equal(result.fee,0);assert.equal(result.sellerProceeds,1000001);
 assert.equal(h.owners.get(1),ADDR_B);assert.equal(h.bank.get(ADDR_A)-before.get(ADDR_A),1000001n);assert.equal(h.bank.get(TREASURY)-before.get(TREASURY),0n);assert.equal(before.get(ADDR_B)-h.bank.get(ADDR_B),1000001n);assert.equal(h.bank.get(CONTRACT),0n);
 const info=await h.call('info');assert.equal(info.completedSales,1);assert.equal(info.totalVolumeQuanta,'1000001');assert.equal(info.totalFeeQuanta,'0');
 await assert.rejects(h.call('buy',base,KEY_C,1000001n),WebAssembly.RuntimeError);await assert.rejects(h.call('cancel_listing',base),WebAssembly.RuntimeError);
});
test('escrow rolls back NFT, money, listing and event changes when any payout fails',async()=>{
 for(const failure of['nft','seller']){
 const h=await harness();await active(h);const bank=new Map(h.bank),events=h.events.length;
 if(failure==='nft')h.refuseNft=true;else h.refusePay=failure==='seller'?ADDR_A:TREASURY;
 await assert.rejects(h.call('buy',base,KEY_B,1000001n),WebAssembly.RuntimeError);assert.deepEqual(h.bank,bank);assert.equal(h.owners.get(1),CONTRACT);assert.equal((await h.call('listing',base)).status,'active');assert.equal(h.events.length,events);assert.equal((await h.call('info')).sales,0);
 }
});
test('escrow rejects malformed or unsafe amounts, attachments to nonpayable methods and arbitrary collection IDs',async()=>{
 const h=await harness();for(const price of[-1,0,999,1000000000001,1000.5,'1000'])await assert.rejects(h.call('reserve_listing',{...reserve,price}),WebAssembly.RuntimeError);
 await assert.rejects(h.call('reserve_listing',reserve,KEY_A,1n),WebAssembly.RuntimeError);
 const reserved=await h.call('reserve_listing',{...reserve,collection:'attacker'});assert.equal(reserved.collection,COLLECTION);
});
test('escrow pages stay bounded, omit large public keys and tolerate burned historical assets',async()=>{
 const h=await harness();for(let i=1;i<=21;i++){h.setOwner(i,ADDR_A);await h.call('reserve_listing',{...reserve,tokenId:i,listingId:i.toString(16).padStart(64,'0')});}
 h.setOwner(1,null);const p=await h.call('listing_page',{cursor:0,limit:20});assert.equal(p.listings.length,20);assert.equal(p.nextCursor,20);assert.equal(p.total,21);assert.equal(p.listings[0].escrowed,false);assert.equal(p.listings[0].sellerKey,undefined);
 assert.equal((await h.call('listing_page',{cursor:20,limit:20})).nextCursor,null);await assert.rejects(h.call('listing_page',{cursor:0,limit:21}),WebAssembly.RuntimeError);
 assert.equal((await h.call('listing',{listingId:'f'.repeat(64)})).exists,false);
});
