import test from 'node:test';
import assert from 'node:assert/strict';
import { Wallet,signMessage,createSignInMessage,parseSignInMessage } from '@rougechain/sdk';
import { createWalletChallenge,verifyWalletChallenge,CHALLENGE_TTL_MS } from '../server/chain-auth.js';
import { chainConfig, validateExecutionReceipt, submitSignedCall } from '../server/chain-client.js';
const wallet=Wallet.generateRandom(),origin='https://veilfall.example',accountId='account-1',now=Date.now();
const make=()=>createWalletChallenge({origin,publicKey:wallet.publicKey,accountId,now});
const sign=c=>({publicKey:wallet.publicKey,signature:signMessage(wallet.privateKey,c.message)});
test('real ML-DSA wallet proof binds account, domain, nonce, network, expiry',async()=>{
 const c=await make(),signed=sign(c);
 const valid=await verifyWalletChallenge(c,signed,{origin,accountId,now});assert.equal(valid.address,await wallet.address());
 await assert.rejects(verifyWalletChallenge(c,signed,{origin:'https://other.example',accountId,now}));
 await assert.rejects(verifyWalletChallenge(c,signed,{origin,accountId:'other',now}));
 await assert.rejects(verifyWalletChallenge({...c,nonce:'z'.repeat(32)},signed,{origin,accountId,now}));
 await assert.rejects(verifyWalletChallenge({...c,consumed_at:now},signed,{origin,accountId,now}));
 await assert.rejects(verifyWalletChallenge(c,signed,{origin,accountId,now:now+CHALLENGE_TTL_MS}));
 const fields=parseSignInMessage(c.message);const wrong={...c,message:createSignInMessage({...fields,chainId:'rougechain-mainnet-1'})};
 await assert.rejects(verifyWalletChallenge(wrong,sign(wrong),{origin,accountId,now}));
});
test('tampered signatures and address substitutions are rejected',async()=>{
 const c=await make(),signed=sign(c);
 await assert.rejects(verifyWalletChallenge(c,{...signed,signature:'0'.repeat(6618)},{origin,accountId,now}));
 await assert.rejects(verifyWalletChallenge(c,{...signed,address:'rouge1'+'q'.repeat(58)},{origin,accountId,now}));
});
test('receipt validation never equates included or failed with successful final settlement',()=>{
 const txId='1'.repeat(64),config={publicKey:wallet.publicKey};const stats={chain_id:'rougechain-devnet-1',finalized_height:5};
 const receipt={tx_hash:txId,tx_type:'contract_call',from:wallet.publicKey,block_height:5,block_hash:'2'.repeat(64),status:'Success'};
 assert.equal(validateExecutionReceipt(receipt,txId,stats,config),true);
 assert.equal(validateExecutionReceipt(receipt,txId,{...stats,finalized_height:4},config),false);
 assert.throws(()=>validateExecutionReceipt({...receipt,status:{Failed:'revert'}},txId,stats,config));
 assert.throws(()=>validateExecutionReceipt({...receipt,tx_hash:'3'.repeat(64)},txId,stats,config));
 assert.equal(validateExecutionReceipt(receipt,txId,{...stats,chain_id:'rougechain-mainnet-1'},config),false);
});
test('unsigned/unconfigured settlement and wrong-network envelopes fail closed',async()=>{
 assert.throws(()=>chainConfig({}, {requireSigner:true}));
 await assert.rejects(submitSignedCall({publicKey:wallet.publicKey,contract:'c'.repeat(40)},{payload:{chainId:'rougechain-mainnet-1'}},()=>{throw Error('must not request network');}));
});
test('split secret bindings reconstruct the issuer key and incomplete bindings fail closed',()=>{
 const base={ROUGECHAIN_CONTRACT_ADDRESS:'c'.repeat(40),ROUGECHAIN_CONTRACT_CODE_HASH:'d'.repeat(64),ROUGECHAIN_ISSUER_PUBLIC_KEY:wallet.publicKey};
 const split={...base,ROUGECHAIN_ISSUER_PRIVATE_KEY_PART_1:wallet.privateKey.slice(0,4032),ROUGECHAIN_ISSUER_PRIVATE_KEY_PART_2:wallet.privateKey.slice(4032)};
 const config=chainConfig(split,{requireSigner:true});assert.equal(config.privateKey,wallet.privateKey);assert.equal(config.signingEnabled,true);
 assert.throws(()=>chainConfig({...split,ROUGECHAIN_ISSUER_PRIVATE_KEY_PART_2:''},{requireSigner:true}));
 assert.equal(chainConfig({...base,ROUGECHAIN_ISSUER_PRIVATE_KEY:wallet.privateKey},{requireSigner:true}).privateKey,wallet.privateKey);
});
