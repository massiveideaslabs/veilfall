import { pubkeyToAddress, verifyTransaction, serializePayload, hexToBytes, contractCallFee } from '@rougechain/sdk';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { chainConfig, assertTestnet, nodeJson, queryContract, assertDeployment } from './chain-client.js';
import { TESTNET_CHAIN_ID } from './chain-auth.js';

export const MARKET_FEE_BPS=0,MIN_PRICE=1000,MAX_PRICE=1_000_000_000_000,MARKET_MAX_GAS=3_000_000;
export const stable=value=>value===null||typeof value!=='object'?JSON.stringify(value):Array.isArray(value)?`[${value.map(stable).join(',')}]`:`{${Object.keys(value).sort().map(k=>`${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
export function marketConfig(env){const relic=chainConfig(env),contract=env.ROUGECHAIN_MARKET_CONTRACT_ADDRESS||'',codeHash=env.ROUGECHAIN_MARKET_CONTRACT_CODE_HASH||'';return {...relic,contract,codeHash,tradingEnabled:env.ROUGECHAIN_MARKET_TRADING_ENABLED==='true',relicContract:relic.contract,collection:`col:${relic.contract.slice(0,16)}:VFR`,configured:relic.configured&&/^[a-f0-9]{40}$/.test(contract)&&/^[a-f0-9]{64}$/.test(codeHash)};}
export function checkedPrice(value){if(typeof value!=='string'||!/^[1-9][0-9]{0,12}$/.test(value))throw Error('Price must be an integer quanta amount.');const n=Number(value);if(n<MIN_PRICE||n>MAX_PRICE)throw Error('Price must be between 1,000 and 1,000,000,000,000 quanta.');return n;}
export function feeFor(_price){return 0;}
export async function marketInfo(env,fetchImpl=fetch){
  const config=marketConfig(env);if(!config.configured)throw Error('Marketplace escrow is not configured.');
  await assertDeployment(config,fetchImpl);const result=await queryContract(config,'info',{}, {fetchImpl});const info=result.returnData;
  const treasury=await pubkeyToAddress(config.publicKey);
  if(info?.game!=='Veilfall'||info.schema!==1||info.network!==TESTNET_CHAIN_ID||info.collection!==config.collection||info.feeBps!==MARKET_FEE_BPS||info.minPrice!==MIN_PRICE||info.maxPrice!==MAX_PRICE||info.feeRounding!=='ceil')throw Error('Marketplace policy or deployment differs from the pinned release.');
  return {config,info};
}
export function checkedListing(value,config){
  if(!value||!value.exists&& !value.listingId)return null;
  if(!/^[a-f0-9]{64}$/.test(value.listingId||'')||value.collection!==config.collection||!Number.isSafeInteger(value.tokenId)||value.tokenId<1||!Number.isSafeInteger(value.price)||value.price<MIN_PRICE||value.price>MAX_PRICE||value.fee!==feeFor(value.price)||value.sellerProceeds!==value.price-value.fee||!['reserved','active','sold','cancelled','superseded'].includes(value.status)||typeof value.seller!=='string')throw Error('Invalid escrow listing record.');
  return value;
}
export async function readListing(config,listingId,fetchImpl=fetch){if(!/^[a-f0-9]{64}$/.test(listingId||''))throw Error('Invalid listing ID.');const r=await queryContract(config,'listing',{listingId},{fetchImpl});return checkedListing(r.returnData,config);}
export async function estimateCall(config,payload,fetchImpl=fetch){const r=await nodeJson(`/contract/${config.contract}/query`,{method:'POST',body:{method:payload.method,args:payload.args,caller:payload.from,...payload.attach?{attach:payload.attach}:{}},fetchImpl});if(!r.success||r.error)throw Error(`Escrow rejected the proposed action: ${String(r.error||'invalid action').slice(0,180)}`);if(!Number.isSafeInteger(r.gasUsed)||r.gasUsed<0)throw Error('Invalid gas estimate.');const gas=Math.ceil(r.gasUsed*1.5)+5000;if(gas>MARKET_MAX_GAS)throw Error('Escrow action exceeds the testnet fee cap.');return gas;}
export function payloadFor(request){const {kind,...payload}=request;return payload;}
export function validateMarketSignature(intent,signed,publicKey,now=Date.now()){
  if(!signed||typeof signed!=='object'||Object.keys(signed).some(k=>!['payload','signature','public_key','payload_bytes_hex'].includes(k)))throw Error('Unsupported signed transaction envelope.');
  if(signed.public_key!==publicKey||!/^[a-f0-9]{6618}$/i.test(signed.signature||''))throw Error('The linked wallet must sign this transaction.');
  const expected=payloadFor(JSON.parse(intent.request));
  if(stable(signed.payload)!==stable(expected)||expected.chainId!==TESTNET_CHAIN_ID||expected.from!==publicKey)throw Error('Signed transaction differs from the reviewed marketplace intent.');
  if(now>intent.expires_at||now-expected.timestamp>240000||expected.timestamp>now+5000)throw Error('This authorization expired. Review a new intent before signing.');
  let valid;
  if(signed.payload_bytes_hex!==undefined){
    if(!/^(?:[a-f0-9]{2}){1,14000}$/i.test(signed.payload_bytes_hex))throw Error('Malformed signed payload bytes.');
    const bytes=hexToBytes(signed.payload_bytes_hex),text=new TextDecoder('utf-8',{fatal:true}).decode(bytes),parsed=JSON.parse(text);
    // Compact round-trip excludes duplicate keys and ambiguous serialization while preserving wallet key order.
    if(JSON.stringify(parsed)!==text||stable(parsed)!==stable(expected))throw Error('Signed bytes do not unambiguously encode the reviewed transaction.');
    valid=ml_dsa65.verify(hexToBytes(signed.signature),bytes,hexToBytes(publicKey));
  }else valid=verifyTransaction(signed);
  if(!valid)throw Error('Invalid marketplace transaction signature.');
  return structuredClone(signed);
}
export function marketNetworkFee(request){return request.kind==='nft_transfer'?'1':String(contractCallFee(request.gasLimit));}
export async function verifiedMarketTx(config,intent,txId,fetchImpl=fetch){
  if(!/^[a-f0-9]{64}$/.test(txId||''))throw Error('Invalid transaction ID.');
  const lookup=await nodeJson(`/tx/${txId}`,{fetchImpl});if(!lookup.success||lookup.txId!==txId||!lookup.tx?.signed_payload)return {confirmed:false,identityVerified:false,reason:'Transaction has not been indexed yet.'};
  const tx=lookup.tx,expected=payloadFor(JSON.parse(intent.request));let payload;
  try{payload=JSON.parse(tx.signed_payload);}catch{throw Error('Indexed signed payload is unreadable.');}
  if(stable(payload)!==stable(expected)||tx.from_pub_key!==expected.from||tx.tx_type!==expected.type)throw Error('Transaction does not match this exact reviewed intent.');
  const signed={payload,signature:tx.sig,public_key:tx.from_pub_key,payload_bytes_hex:Array.from(new TextEncoder().encode(tx.signed_payload),b=>b.toString(16).padStart(2,'0')).join('')};
  validateMarketSignature({...intent,expires_at:Number.MAX_SAFE_INTEGER},signed,expected.from,expected.timestamp);
  const receipt=lookup.receipt||(await nodeJson(`/tx/${txId}/receipt`,{fetchImpl})).receipt;
  if(!receipt||receipt.tx_hash!==txId||receipt.from!==expected.from||receipt.tx_type!==expected.type||!Number.isSafeInteger(receipt.block_height)||!/^[a-f0-9]{64}$/.test(receipt.block_hash||''))throw Error('Execution receipt identity mismatch.');
  if(receipt.status!=='Success')return {confirmed:false,identityVerified:true,failed:true,reason:'The transaction executed unsuccessfully; no trade is credited.'};
  const stats=await assertTestnet(fetchImpl);if(stats.finalized_height<receipt.block_height)return {confirmed:false,identityVerified:true,reason:'Waiting for reported finality.'};
  const listing=await readListing(config,intent.listing_id,fetchImpl);if(!listing)throw Error('Escrow listing is absent after successful execution.');
  const operation=intent.operation,walletAddress=await pubkeyToAddress(expected.from);
  if(operation==='reserve'&&(listing.tokenId!==expected.args.tokenId||listing.price!==expected.args.price))throw Error('Reserved token or price differs from the authorization.');
  if(operation==='deposit'){
    if(listing.tokenId!==expected.tokenId||listing.collection!==expected.collectionId||expected.to!==config.contract)throw Error('Deposited token differs from the reserved asset.');
    if(listing.status==='reserved'&&!listing.escrowed)return {confirmed:false,identityVerified:true,reason:'Successful transfer receipt is present; escrow ownership is not reflected yet.'};
  }
  if(operation==='activate'&&listing.status==='reserved')return {confirmed:false,identityVerified:true,reason:'Successful execution is present; activation state is not reflected yet.'};
  if(operation==='buy'&&(listing.status!=='sold'||listing.buyer!==walletAddress))throw Error('Purchase execution does not match the escrow sale.');
  if(['reserve','deposit','activate','cancel'].includes(operation)&&listing.seller!==walletAddress)throw Error('Escrow seller does not match the authorizing wallet.');
  // Later legitimate actions can supersede reservation/deposit/activation; the exact successful transaction remains authoritative.
  if(operation==='cancel'&&!['cancelled','superseded'].includes(listing.status))throw Error('Cancellation is not reflected by the contract.');
  if(operation==='buy'){
    // Buyer may already have transferred onward; this confirms a historical sale, never an equipment entitlement.
    if(listing.price!==expected.attach?.amount||expected.attach.symbol!=='XRGE')throw Error('Settled price does not match authorized payment.');
  }
  return {confirmed:true,identityVerified:true,txId,blockHeight:receipt.block_height,listing,verification:'Operator-node transaction, successful execution receipt and escrow state'};
}
