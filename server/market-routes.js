import { pubkeyToAddress } from '@rougechain/sdk';
import { RECIPES } from '../src/game-state.js';
import { TESTNET_CHAIN_ID, sha256Text } from './chain-auth.js';
import { nodeJson, queryContract, assertTestnet } from './chain-client.js';
import { linkedWallet, readRelic, importRelic, reconcileImports, marketAccountItems, validTokenId } from './imports.js';
import { marketConfig, marketInfo, checkedPrice, feeFor, readListing, checkedListing, estimateCall, validateMarketSignature, verifiedMarketTx, marketNetworkFee, stable } from './market-client.js';

const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const hex64=/^[a-f0-9]{64}$/;
const message=e=>String(e?.message||'Marketplace request failed.').slice(0,260);
const changes=r=>Number(r?.meta?.changes||0);
const itemTemplates=new Map(RECIPES.map(r=>[r.id,r.item]));
export const safeIntent=row=>({id:row.id,listingId:row.listing_id,operation:row.operation,status:row.status,request:JSON.parse(row.request),review:JSON.parse(row.review),txId:row.tx_id,error:row.last_error,expiresAt:row.expires_at,createdAt:row.created_at,updatedAt:row.updated_at});
function publicListing(record){if(!record)return null;const {sellerKey,...l}=record;return {...l,priceQuanta:String(l.price),feeQuanta:String(l.fee),sellerProceedsQuanta:String(l.sellerProceeds)};}
async function enrichedListing(config,record,fetchImpl=fetch){if(!record)return null;let nft=null;try{const result=await nodeJson(`/nft/token/${encodeURIComponent(config.collection)}/${record.tokenId}`,{fetchImpl});nft=result.nft||result.token||result;}catch(error){if(error.httpStatus!==404)throw error;}const template=nft?.collection_id===config.collection&&nft?.creator===config.relicContract?itemTemplates.get(nft.attributes?.template):null;return {...publicListing(record),name:template?.name||`Relic #${record.tokenId}`,templateId:template?.templateId||null,rarity:template?.rarity||'epic',type:template?.type||'relic',metadataAvailable:Boolean(template)};}
async function findIntent(db,id,accountId){const row=await db.prepare('SELECT * FROM market_intents WHERE id=? AND account_id=?').bind(id,accountId).first();if(!row)throw Error('Marketplace intent not found.');return row;}
async function requireSanctuary(db,id){const a=await db.prepare('SELECT current_room FROM accounts WHERE id=?').bind(id).first();if(!a||a.current_room)throw Error('Return to the sanctuary before trading.');}

export async function prepareMarketIntent(env,accountId,body,{fetchImpl=fetch,now=Date.now()}={}){
  if(!body||Object.keys(body).some(k=>!['operation','tokenId','priceQuanta','listingId'].includes(k)))throw Error('Invalid marketplace intent parameters.');
  if(!['reserve','deposit','activate','buy','cancel'].includes(body.operation))throw Error('Unknown marketplace operation.');
  const db=env.DB,wallet=await linkedWallet(db,accountId);if(body.operation!=='cancel'&&!marketConfig(env).tradingEnabled)throw Error('Trading is disabled until RougeChain fixes native NFT transfers for canonical-address owners. Import and cancellation remain available.');if(body.operation!=='cancel')await requireSanctuary(db,accountId);
  const open=await db.prepare("SELECT COUNT(*) AS n FROM market_intents WHERE account_id=? AND status='prepared' AND expires_at>?").bind(accountId,now).first();if(open.n>=12)throw Error('Too many unsigned intents. Wait for them to expire.');
  const {config,info}=await marketInfo(env,fetchImpl);let listingId=body.listingId,listing,asset,price;
  if(body.operation==='reserve'){
    if(body.listingId!==undefined||!validTokenId(body.tokenId))throw Error('Choose a valid wallet-owned relic.');
    price=checkedPrice(body.priceQuanta);asset=await readRelic(env,body.tokenId,{expectedOwner:wallet.address,fetchImpl});
    listingId=await sha256Text(`${TESTNET_CHAIN_ID}|${config.contract}|${wallet.address}|${asset.tokenId}|${crypto.randomUUID()}`);
  }else{
    if(!hex64.test(listingId||'')||body.tokenId!==undefined||body.priceQuanta!==undefined)throw Error('Choose an existing listing without altering its price or token.');
    listing=await readListing(config,listingId,fetchImpl);if(!listing)throw Error('Listing not found.');price=listing.price;
    if(body.operation==='buy'){
      if(listing.status!=='active'||!listing.escrowed||listing.seller===wallet.address)throw Error('This listing cannot be purchased by your wallet.');
      asset=await readRelic(env,listing.tokenId,{expectedOwner:config.contract,fetchImpl});
    }else{
      if(listing.seller!==wallet.address||listing.sellerKey!==wallet.public_key)throw Error('Only the listing seller can perform this action.');
      if(body.operation==='deposit'){
        if(listing.status!=='reserved'||listing.escrowed)throw Error('A current unfilled reservation is required before depositing.');
        const current=(await queryContract(config,'token_listing',{tokenId:listing.tokenId},{fetchImpl})).returnData;
        if(current.listingId!==listingId)throw Error('This reservation was superseded. Do not deposit.');
        asset=await readRelic(env,listing.tokenId,{expectedOwner:wallet.address,fetchImpl});
      }
      if(body.operation==='activate'&&(listing.status!=='reserved'||!listing.escrowed))throw Error('Deposit the reserved NFT before activating the listing.');
      if(body.operation==='cancel'&&!['reserved','active','cancelled'].includes(listing.status))throw Error('This listing can no longer be cancelled.');
    }
  }
  const operation=body.operation,nonce=crypto.randomUUID().replaceAll('-',''),args={network:TESTNET_CHAIN_ID,contract:config.contract,listingId};
  const request=operation==='deposit'?{kind:'nft_transfer',type:'nft_transfer',from:wallet.public_key,chainId:TESTNET_CHAIN_ID,collectionId:config.collection,tokenId:listing.tokenId,to:config.contract,fee:1,timestamp:now,nonce}:{kind:'contract',type:'contract_call',from:wallet.public_key,chainId:TESTNET_CHAIN_ID,contractAddr:config.contract,method:{reserve:'reserve_listing',activate:'activate_listing',buy:'buy',cancel:'cancel_listing'}[operation],args:{...args,...operation==='reserve'?{tokenId:asset.tokenId,price}:{}},gasLimit:0,timestamp:now,nonce,...operation==='buy'?{attach:{symbol:'XRGE',amount:price}}:{}};
  if(request.kind==='contract')request.gasLimit=await estimateCall(config,request,fetchImpl);
  const fee=feeFor(price),review={network:'RougeChain testnet — no monetary value',priceQuanta:String(price),feeQuanta:String(fee),sellerProceedsQuanta:String(price-fee),feeBps:0,feeRounding:'ceil',networkFeeMaxXrge:marketNetworkFee(request),recipient:operation==='deposit'?config.contract:operation==='buy'?listing.seller:wallet.address,treasury:info.treasury,tokenId:asset?.tokenId||listing.tokenId,collection:config.collection,warning:operation==='deposit'?'Transfer only after the confirmed reservation. Activation is a separate signature.':'Each action requires your wallet approval. No game gold or issuer funds pay this trade.'};
  const id=await sha256Text(`${accountId}|${nonce}`),expiresAt=now+240000;
  await db.prepare('INSERT INTO market_intents(id,account_id,listing_id,operation,request,review,status,expires_at,created_at,updated_at) VALUES(?,?,?,?,?,?,\'prepared\',?,?,?)').bind(id,accountId,listingId,operation,JSON.stringify(request),JSON.stringify(review),expiresAt,now,now).run();
  return safeIntent(await findIntent(db,id,accountId));
}
async function recoveredTx(config,intent,fetchImpl){
  if(intent.tx_id)return intent.tx_id;
  // Exact signed payload must be verified after this hint. Events never authorize funds or entitlements.
  if(intent.operation==='deposit')return null;
  const result=await nodeJson(`/contract/${config.contract}/events?limit=100`,{fetchImpl});
  for(const event of result.events||[]){let data;try{data=typeof event.data==='string'?JSON.parse(event.data):event.data;}catch{continue;}if(data?.listingId===intent.listing_id&&data?.operation===intent.operation&&hex64.test(event.tx_hash||'')){
    try{const valid=await verifiedMarketTx(config,intent,event.tx_hash,fetchImpl);if(valid.confirmed)return event.tx_hash;}catch{/* Another authorization for the same operation is not this intent. */}
  }}return null;
}
export async function processMarketIntent(env,accountId,intentId,{fetchImpl=fetch,now=()=>Date.now(),txHint}={}){
  const db=env.DB;let row=await findIntent(db,intentId,accountId);if(['confirmed','failed'].includes(row.status))return safeIntent(row);
  let hintResult=null,hintConfig=null;
  if(txHint){
    // Caller-supplied hashes are untrusted lookup hints, never durable transaction identities.
    // Validate before even acquiring a lease so an unknown/wrong hint cannot mutate or wedge the intent.
    if(!row.signed_request)throw Error('Record the reviewed wallet authorization before recovering a transaction.');
    if(row.tx_id&&row.tx_id!==txHint)throw Error('This intent already tracks a different transaction.');
    hintConfig=(await marketInfo(env,fetchImpl)).config;
    hintResult=await verifiedMarketTx(hintConfig,row,txHint,fetchImpl);
    if(!hintResult.identityVerified)throw Error('Recovery transaction is not indexed or its signed identity cannot yet be verified. Retry without changing the intent.');
  }
  const lease=crypto.randomUUID(),at=now();
  const lock=await db.prepare("UPDATE market_intents SET lease=?,lease_until=?,updated_at=? WHERE id=? AND account_id=? AND status NOT IN ('confirmed','failed') AND (lease_until IS NULL OR lease_until<?)").bind(lease,at+60000,at,intentId,accountId,at).run();if(!changes(lock))return safeIntent(row);
  row=await findIntent(db,intentId,accountId);
  const fenced=async(sql,values=[])=>{const r=await db.prepare(sql+' WHERE id=? AND account_id=? AND lease=?').bind(...values,intentId,accountId,lease).run();if(!changes(r)){const e=Error('A newer settlement attempt owns this intent.');e.leaseLost=true;throw e;}};
  try{
    const config=hintConfig||(await marketInfo(env,fetchImpl)).config;let txId=txHint||await recoveredTx(config,row,fetchImpl);
    if(txId){const result=hintResult||await verifiedMarketTx(config,row,txId,fetchImpl);await fenced('UPDATE market_intents SET status=?,tx_id=?,last_error=?,lease=NULL,lease_until=NULL,updated_at=?',[result.confirmed?'confirmed':result.failed?'failed':'submitted',txId,result.confirmed?null:result.reason,now()]);}
    else{
      if(row.status==='submitted'&&!row.tx_id){await fenced('UPDATE market_intents SET lease=NULL,lease_until=NULL,updated_at=?',[now()]);return safeIntent(await findIntent(db,intentId,accountId));}
      if(!row.signed_request)throw Error('This intent needs a wallet signature before submission.');
      if(row.operation!=='cancel'){if(!marketConfig(env).tradingEnabled)throw Error('New marketplace broadcasts are disabled pending the RougeChain ownership fix.');await requireSanctuary(db,accountId);}
      if(now()>row.expires_at)throw Error('Signed intent expired. Use transaction recovery if it was broadcast; never sign a duplicate blindly.');
      if(row.attempts>=4)throw Error('Retry limit reached. Recover the known transaction ID or contact the operator.');
      const signed=JSON.parse(row.signed_request),request=JSON.parse(row.request);
      // No new signature is created. Every retry sends the same persisted wallet authorization.
      await fenced("UPDATE market_intents SET status='submitting',attempts=attempts+1,last_error=NULL");
      const result=await nodeJson(request.kind==='nft_transfer'?'/v2/nft/transfer':'/v2/contract/execute',{method:'POST',body:signed,fetchImpl});
      if(!result.success)throw Error(`Node did not confirm acceptance: ${String(result.error||'rejected request').slice(0,150)}`);
      if(!hex64.test(result.txId||'')){await fenced("UPDATE market_intents SET status='submitted',last_error=?,lease=NULL,lease_until=NULL,updated_at=?",['Node accepted this authorization without a transaction ID. Recover its exact transaction before any further submission.',now()]);return safeIntent(await findIntent(db,intentId,accountId));}
      txId=result.txId;await fenced("UPDATE market_intents SET tx_id=?,status='submitted'",[txId]);row={...row,tx_id:txId};
      const verified=await verifiedMarketTx(config,row,txId,fetchImpl);
      await fenced('UPDATE market_intents SET status=?,last_error=?,lease=NULL,lease_until=NULL,updated_at=?',[verified.confirmed?'confirmed':verified.failed?'failed':'submitted',verified.confirmed?null:verified.reason,now()]);
    }
  }catch(error){if(!error.leaseLost)try{await fenced('UPDATE market_intents SET status=?,last_error=?,lease=NULL,lease_until=NULL,updated_at=?',[row.tx_id?'submitted':row.signed_request?'uncertain':'prepared',message(error),now()]);}catch{}}
  return safeIntent(await findIntent(db,intentId,accountId));
}
export async function submitMarketIntent(env,accountId,intentId,signed,{fetchImpl=fetch}={}){
  const db=env.DB,row=await findIntent(db,intentId,accountId),wallet=await linkedWallet(db,accountId);
  if(row.signed_request){if(stable(JSON.parse(row.signed_request))!==stable(signed))throw Error('This intent already contains a different authorization.');return processMarketIntent(env,accountId,intentId,{fetchImpl});}
  if(row.operation!=='cancel'){if(!marketConfig(env).tradingEnabled)throw Error('New marketplace broadcasts are disabled pending the RougeChain ownership fix.');await requireSanctuary(db,accountId);}
  const verified=validateMarketSignature(row,signed,wallet.public_key);
  await db.prepare("UPDATE market_intents SET signed_request=?,status='signed',updated_at=? WHERE id=? AND account_id=? AND signed_request IS NULL").bind(JSON.stringify(verified),Date.now(),intentId,accountId).run();
  const current=await findIntent(db,intentId,accountId);if(stable(JSON.parse(current.signed_request))!==stable(verified))throw Error('A different authorization already owns this intent.');
  return processMarketIntent(env,accountId,intentId,{fetchImpl});
}
async function marketStatus(env,accountId,fetchImpl=fetch){
  const db=env.DB,config=marketConfig(env),wallet=await db.prepare('SELECT address,public_key,chain_id FROM wallet_links WHERE account_id=?').bind(accountId).first();
  const rows=await db.prepare('SELECT * FROM market_intents WHERE account_id=? ORDER BY created_at DESC LIMIT 30').bind(accountId).all();
  const result={configured:config.configured,tradingEnabled:config.configured&&config.tradingEnabled,tradingDisabledReason:config.tradingEnabled?null:'RougeChain native NFT transfer currently rejects canonical-address NFT owners. Escrow deposits and new trades are paused until the node fix is verified.',network:'RougeChain testnet',chainId:TESTNET_CHAIN_ID,contractAddress:config.contract||null,collection:config.collection,feeBps:0,wallet:wallet?{address:wallet.address,publicKey:wallet.public_key}:null,intents:rows.results.map(safeIntent),holdings:[],myListings:[],node:{online:false},economy:null};
  result.tradeBlockReason=result.tradingDisabledReason;
  if(!config.configured)return result;
  const {info}=await marketInfo(env,fetchImpl),stats=await assertTestnet(fetchImpl);result.node={online:true,height:stats.network_height,finalizedHeight:stats.finalized_height};result.treasury=info.treasury;result.economy={...info,settlementAsset:'Testnet XRGE',redeemable:false};
  const ids=[...new Set(rows.results.map(r=>r.listing_id))].slice(0,20);
  result.myListings=(await Promise.all(ids.map(id=>readListing(config,id,fetchImpl).then(l=>l&&l.seller===wallet?.address?enrichedListing(config,l,fetchImpl):null)))).filter(Boolean);
  if(wallet){
    const entitlements=await marketAccountItems(db,accountId),owned=await nodeJson(`/nft/owner/${encodeURIComponent(wallet.address)}`,{fetchImpl});
    const tokens=(owned.nfts||[]).filter(n=>n.collection_id===config.collection&&n.creator===config.relicContract&&n.owner===wallet.address&&itemTemplates.has(n.attributes?.template)).slice(0,40);
    result.holdings=tokens.map(n=>{const template=itemTemplates.get(n.attributes.template),record=entitlements.find(e=>e.tokenId===Number(n.token_id));return {tokenId:Number(n.token_id),collection:n.collection_id,name:template.name,templateId:n.attributes.template,rarity:template.rarity,type:template.type,itemId:record?.itemId||null,imported:Boolean(record),owned:true,status:record?'imported':'wallet',verification:'Discovered in linked wallet; import and listing revalidate provenance.'};});
  }
  return result;
}
export async function handleMarketApi(request,env,account,body){
  const url=new URL(request.url),path=url.pathname;if(!path.startsWith('/api/market/'))return null;
  if(!account?.id)return json({error:'Sign in before trading.'},401);
  try{
    if(path==='/api/market/status'&&request.method==='GET')return json(await marketStatus(env,account.id));
    if(path==='/api/market/listings'&&request.method==='GET'){
      const cursor=Number(url.searchParams.get('cursor')||0);if(!Number.isSafeInteger(cursor)||cursor<0||cursor>100000)throw Error('Invalid listing cursor.');
      const {config}=await marketInfo(env),page=(await queryContract(config,'listing_page',{cursor,limit:20})).returnData;
      if(!Array.isArray(page.listings)||page.listings.length>20)throw Error('Invalid listing page.');
      const listings=await Promise.all(page.listings.map(l=>enrichedListing(config,checkedListing(l,config))));return json({listings,nextCursor:page.nextCursor??null,total:page.total});
    }
    if(path==='/api/market/listing'&&request.method==='GET'){const {config}=await marketInfo(env);return json({listing:await enrichedListing(config,await readListing(config,url.searchParams.get('listingId')))});}
    if(request.method!=='POST')return json({error:'Marketplace route not found.'},404);
    if(path==='/api/market/import'){if(Object.keys(body||{}).some(k=>k!=='tokenId'))throw Error('Only the token ID is required.');return json({ok:true,item:await importRelic(env,account.id,body.tokenId)});}
    if(path==='/api/market/reconcile')return json({ok:true,...await reconcileImports(env,account.id)});
    if(path==='/api/market/intent')return json({intent:await prepareMarketIntent(env,account.id,body)});
    if(path==='/api/market/submit'){if(!hex64.test(body?.intentId||''))throw Error('Invalid intent ID.');return json({intent:await submitMarketIntent(env,account.id,body.intentId,body.signed)});}
    if(path==='/api/market/settle'||path==='/api/market/observe'){if(!hex64.test(body?.intentId||'')||(body.txId!==undefined&&!hex64.test(body.txId)))throw Error('Invalid settlement reference.');return json({intent:await processMarketIntent(env,account.id,body.intentId,{txHint:body.txId})});}
    return json({error:'Marketplace route not found.'},404);
  }catch(error){return json({error:message(error)},400);}
}
