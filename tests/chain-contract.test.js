import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
execFileSync(process.execPath,['scripts/chain-build.mjs','--test-fixture'],{stdio:'pipe'});
const wasm=await readFile(new URL('../contracts/veilfall/build/test-fixture.wasm',import.meta.url));
const ISSUER='a'.repeat(3904), CONTRACT='c'.repeat(40), OWNER='rouge1'+'q'.repeat(58);
const defaults={network:'rougechain-devnet-1',contract:CONTRACT,reward_id:'1'.repeat(64),owner:OWNER,template:'riftblade',receipt_hash:'2'.repeat(64),character_hash:'3'.repeat(64),sequence:1,level:12,chapter:1};
async function harness(){
 let storage=new Map(),nfts=[],collection=false;
 async function call(method,args={},caller=ISSUER,attachment=0n){
   let instance,output,staged=new Map(storage),minted=[...nfts],created=collection;
   const input=new TextEncoder().encode(JSON.stringify(args));
   const read=(p,n)=>new TextDecoder().decode(new Uint8Array(instance.exports.memory.buffer,p,n));
   const put=(p,cap,value)=>{const bytes=new TextEncoder().encode(value);if(bytes.length>cap)return -1;new Uint8Array(instance.exports.memory.buffer,p,bytes.length).set(bytes);return bytes.length;};
   const env={
     host_get_caller:(p,c)=>put(p,c,caller),host_get_self_addr:(p,c)=>put(p,c,CONTRACT),
     host_get_args_len:()=>input.length,host_read_args:(p,c)=>{if(c<input.length)return -1;new Uint8Array(instance.exports.memory.buffer,p,input.length).set(input);return input.length;},
     host_storage_read:(k,kl,p,c)=>staged.has(read(k,kl))?put(p,c,staged.get(read(k,kl))):-1,
     host_storage_write:(k,kl,v,vl)=>staged.set(read(k,kl),read(v,vl)),
     host_get_attached_amount:()=>attachment,
     host_nft_create_collection:(sym,sl,name,nl,max,p,c)=>{if(created)return -1;created=true;return put(p,c,`col:${CONTRACT.slice(0,16)}:VFR`);},
     host_nft_mint:(col,cl,owner,ol,name,nl,meta,ml)=>{if(!created)return -1n;const token={collection:read(col,cl),owner:read(owner,ol),name:read(name,nl),metadata:JSON.parse(read(meta,ml)),tokenId:minted.length+1};minted.push(token);return BigInt(token.tokenId);},
     host_emit_event:()=>{},host_set_return:(p,n)=>{output=JSON.parse(read(p,n));},
   };
   instance=(await WebAssembly.instantiate(wasm,{env})).instance;
   instance.exports[method]();storage=staged;nfts=minted;collection=created;
   return output;
 }
 return{call,get nfts(){return nfts;}};
}
test('WASM setup is issuer-only and bound to deployment/network',async()=>{
 const h=await harness();await assert.rejects(h.call('setup',defaults,'b'.repeat(3904)),WebAssembly.RuntimeError);
 await assert.rejects(h.call('setup',{...defaults,contract:'d'.repeat(40)}),WebAssembly.RuntimeError);
 await assert.rejects(h.call('setup',{...defaults,network:'rougechain-mainnet-1'}),WebAssembly.RuntimeError);
 assert.equal((await h.call('setup',defaults)).ready,true);
 assert.equal((await h.call('setup',defaults)).ready,true);
});
test('WASM earned mint is idempotent and rejects changed replay contents',async()=>{
 const h=await harness();await h.call('setup',defaults);
 const one=await h.call('mint_item',defaults);assert.equal(one.tokenId,1);assert.equal(h.nfts.length,1);
 const replay=await h.call('mint_item',defaults);assert.equal(replay.tokenId,1);assert.equal(h.nfts.length,1);
 await assert.rejects(h.call('mint_item',{...defaults,receipt_hash:'4'.repeat(64)}),WebAssembly.RuntimeError);
 assert.equal(h.nfts.length,1);
 const read=await h.call('reward',{reward_id:defaults.reward_id},'visitor');assert.equal(read.exists,true);assert.equal(read.owner,OWNER);
});
test('WASM refuses attached payment, invalid template and malformed fields atomically',async()=>{
 const h=await harness();await h.call('setup',defaults);
 for(const args of [{...defaults,template:'mint-anything'},{...defaults,sequence:1.5},{...defaults,character_hash:'fake'},{...defaults,level:999},{...defaults,owner:'evil"quoted'}])await assert.rejects(h.call('mint_item',args),WebAssembly.RuntimeError);
 await assert.rejects(h.call('mint_item',defaults,ISSUER,1n),WebAssembly.RuntimeError);assert.equal(h.nfts.length,0);
});
test('WASM character checkpoints cannot regress and changed replay fails',async()=>{
 const h=await harness();await h.call('checkpoint',{...defaults,sequence:3,level:14});
 await h.call('checkpoint',{...defaults,reward_id:'5'.repeat(64),sequence:2,level:13});
 assert.equal((await h.call('character',{owner:OWNER},'visitor')).level,14);
 await assert.rejects(h.call('checkpoint',{...defaults,sequence:4,level:15}),WebAssembly.RuntimeError);
});
