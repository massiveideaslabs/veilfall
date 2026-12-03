import { GameStore, RECIPES } from '../src/game-state.js';
import { chainConfig, assertDeployment, assertTestnet, nodeJson, queryContract } from './chain-client.js';
import { TESTNET_CHAIN_ID, sha256Text } from './chain-auth.js';
import { leavePlayer } from './simulation.js';

const hex64=/^[a-f0-9]{64}$/;
const changes=r=>Number(r?.meta?.changes||0);
export const validTokenId=id=>Number.isSafeInteger(id)&&id>0&&id<=1_000_000_000;
const templates=new Map(RECIPES.map(r=>[r.id,r.item]));
export function modelFromRow(row){const m=new GameStore({getItem:()=>row.state,setItem(){}});if(m.recoveredSave)throw Error('Stored character is invalid.');return m;}
export async function linkedWallet(db,accountId){const w=await db.prepare('SELECT * FROM wallet_links WHERE account_id=?').bind(accountId).first();if(!w||w.chain_id!==TESTNET_CHAIN_ID)throw Error('Link your RougeChain testnet wallet first.');return w;}
export async function readRelic(env,tokenId,{expectedOwner,fetchImpl=fetch}={}){
  if(!validTokenId(tokenId))throw Error('Invalid relic token ID.');
  const config=chainConfig(env);if(!config.configured)throw Error('Relic contract is not configured.');
  await assertDeployment(config,fetchImpl);
  const before=await assertTestnet(fetchImpl);
  if(before.finalized_height<before.network_height)throw Error('Wait for the reported chain tip to finalize before importing or trading.');
  const collection=`col:${config.contract.slice(0,16)}:VFR`;
  const response=await nodeJson(`/nft/token/${encodeURIComponent(collection)}/${tokenId}`,{fetchImpl});
  const token=response.nft||response.token||response,attrs=token.attributes;
  if(token.collection_id!==collection||Number(token.token_id)!==tokenId||token.creator!==config.contract||!templates.has(attrs?.template)||!hex64.test(attrs?.rewardId||'')||!hex64.test(attrs?.receiptHash||'')||typeof token.owner!=='string')throw Error('This NFT is not a verified Veilfall relic.');
  const result=await queryContract(config,'reward',{reward_id:attrs.rewardId},{fetchImpl}),r=result.returnData;
  if(!r?.exists||r.rewardId!==attrs.rewardId||r.network!==TESTNET_CHAIN_ID||r.collection!==collection||r.tokenId!==tokenId||r.template!==attrs.template||r.receiptHash!==attrs.receiptHash)throw Error('Relic provenance does not match the approved issuer contract.');
  const after=await assertTestnet(fetchImpl);
  if(after.network_height!==before.network_height||after.finalized_height<after.network_height)throw Error('Chain state changed during verification. Retry after finality.');
  if(expectedOwner&&token.owner!==expectedOwner)throw Error('Your linked wallet does not currently own this relic.');
  const assetKey=await sha256Text(`${TESTNET_CHAIN_ID}|${collection}|${tokenId}`);
  return {assetKey,collection,tokenId,owner:token.owner,templateId:attrs.template,rewardId:attrs.rewardId,receiptHash:attrs.receiptHash,verifiedHeight:after.finalized_height,item:{...structuredClone(templates.get(attrs.template)),id:`nft-${assetKey}`,provenance:'RougeChain testnet relic'}};
}
function guard(db,id,version){const token=crypto.randomUUID();return[db.prepare('INSERT INTO mutation_guards(id,ok) VALUES(?,COALESCE((SELECT version=? FROM accounts WHERE id=?),0))').bind(token,version,id),db.prepare('DELETE FROM mutation_guards WHERE id=?').bind(token)];}
function entitlementGuard(db,key,previous){const id=crypto.randomUUID();return[db.prepare(previous?'INSERT INTO mutation_guards(id,ok) VALUES(?,COALESCE((SELECT version=? FROM nft_entitlements WHERE asset_key=?),0))':'INSERT INTO mutation_guards(id,ok) VALUES(?,NOT EXISTS(SELECT 1 FROM nft_entitlements WHERE asset_key=?))').bind(...(previous?[id,previous.version,key]:[id,key])),db.prepare('DELETE FROM mutation_guards WHERE id=?').bind(id)];}
function removeImported(row,itemId){const s=modelFromRow(row).getState();if(itemId?.startsWith('nft-'))s.inventory=s.inventory.filter(i=>i.id!==itemId);for(const slot of Object.keys(s.equipped))if(s.equipped[slot]===itemId)s.equipped[slot]=null;return modelFromRow({...row,state:JSON.stringify(s)}).getState();}
export async function importRelic(env,accountId,tokenId,{fetchImpl=fetch}={}){
  const db=env.DB,wallet=await linkedWallet(db,accountId);let asset;
  for(let attempt=0;attempt<4;attempt++){
    asset=await readRelic(env,tokenId,{expectedOwner:wallet.address,fetchImpl});
    const account=await db.prepare('SELECT * FROM accounts WHERE id=?').bind(accountId).first();
    if(account.current_room)throw Error('Return to the sanctuary before importing equipment.');
    const previous=await db.prepare('SELECT * FROM nft_entitlements WHERE asset_key=?').bind(asset.assetKey).first();
    if(previous&&(previous.verified_height>asset.verifiedHeight||(previous.verified_height===asset.verifiedHeight&&previous.owner!==asset.owner)))throw Error('A newer ownership observation already exists. Refresh the chain before importing.');
    const original=await db.prepare("SELECT item_id FROM chain_outbox WHERE account_id=? AND kind='item' AND json_extract(payload,'$.reward_id')=?").bind(accountId,asset.rewardId).first();
    const state=modelFromRow(account).getState();
    // Original issuers keep their immutable mint-encumbered local ID; returning ownership must not make a second replica.
    const itemId=original&&state.inventory.some(i=>i.id===original.item_id)?original.item_id:asset.item.id;
    if(!state.inventory.some(i=>i.id===itemId)){if(state.inventory.length>=2000)throw Error('Your inventory is full.');state.inventory.push({...asset.item,id:itemId});}
    const now=Date.now(),batch=[...guard(db,accountId,account.version),...entitlementGuard(db,asset.assetKey,previous)];
    const sourceJob=await db.prepare("SELECT account_id,item_id FROM chain_outbox WHERE kind='item' AND json_extract(payload,'$.reward_id')=? LIMIT 1").bind(asset.rewardId).first();
    const formerId=previous?.account_id||sourceJob?.account_id,formerItemId=previous?.item_id||sourceJob?.item_id;
    if(formerId&&formerId!==accountId){
      const former=await db.prepare('SELECT * FROM accounts WHERE id=?').bind(formerId).first();
      if(former){
        batch.push(...guard(db,former.id,former.version));
        if(former.current_room){
          const room=await db.prepare('SELECT * FROM rooms WHERE code=?').bind(former.current_room).first();
          if(room){const roomState=JSON.parse(room.state),g=crypto.randomUUID();leavePlayer(roomState,former.id,now);roomState.revision=room.revision+1;
            batch.push(db.prepare('INSERT INTO mutation_guards(id,ok) VALUES(?,COALESCE((SELECT revision=? FROM rooms WHERE code=?),0))').bind(g,room.revision,room.code),db.prepare('DELETE FROM mutation_guards WHERE id=?').bind(g),db.prepare('UPDATE rooms SET state=?,revision=? WHERE code=?').bind(JSON.stringify(roomState),roomState.revision,room.code));}
          batch.push(db.prepare('UPDATE room_members SET left_at=? WHERE code=? AND account_id=? AND left_at IS NULL').bind(now,former.current_room,former.id));
        }
        batch.push(db.prepare('UPDATE accounts SET state=?,current_room=NULL,version=version+1,updated_at=? WHERE id=?').bind(JSON.stringify(removeImported(former,formerItemId)),now,former.id));
      }
    }
    batch.push(db.prepare('UPDATE accounts SET state=?,version=version+1,updated_at=? WHERE id=?').bind(JSON.stringify(state),now,accountId),db.prepare(`INSERT INTO nft_entitlements(asset_key,collection,token_id,account_id,item_id,owner,template_id,reward_id,version,verified_height,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,0,?,?,?) ON CONFLICT(asset_key) DO UPDATE SET account_id=excluded.account_id,item_id=excluded.item_id,owner=excluded.owner,template_id=excluded.template_id,reward_id=excluded.reward_id,version=nft_entitlements.version+1,verified_height=excluded.verified_height,updated_at=excluded.updated_at`).bind(asset.assetKey,asset.collection,asset.tokenId,accountId,itemId,asset.owner,asset.templateId,asset.rewardId,asset.verifiedHeight,now,now));
    try{await db.batch(batch);return {itemId,tokenId,collection:asset.collection,templateId:asset.templateId,name:asset.item.name,verifiedHeight:asset.verifiedHeight,alreadyImported:previous?.account_id===accountId};}
    catch(e){if(!/constraint|mutation_guard_matches/i.test(e.message))throw e;}
  }throw Error('Inventory changed during import. Please retry.');
}
export async function assertImportedOwnership(env,accountId,state,{newItemId,fetchImpl=fetch}={}){
  const ids=newItemId?[newItemId]:Object.values(state.equipped||{}).filter(Boolean);
  const imported=ids.filter(id=>id.startsWith('nft-'));if(!imported.length)return;
  const wallet=await linkedWallet(env.DB,accountId);
  for(const itemId of imported){
    const claim=await env.DB.prepare('SELECT * FROM nft_entitlements WHERE account_id=? AND item_id=?').bind(accountId,itemId).first();
    if(!claim)throw Error('This imported relic is no longer assigned to your wallet. Unequip it and reconcile inventory.');
    const asset=await readRelic(env,claim.token_id,{expectedOwner:wallet.address,fetchImpl});
    if(asset.assetKey!==claim.asset_key||asset.templateId!==state.inventory.find(i=>i.id===itemId)?.templateId)throw Error('Imported equipment does not match its on-chain provenance.');
  }
}
export async function reconcileImports(env,accountId,{fetchImpl=fetch}={}){
  const db=env.DB,wallet=await linkedWallet(db,accountId),initial=await db.prepare('SELECT * FROM accounts WHERE id=?').bind(accountId).first();
  if(initial.current_room)throw Error('Leave the expedition before reconciling transferred equipment.');
  const state=modelFromRow(initial).getState(),revoked=[];
  for(const item of state.inventory.filter(i=>i.id.startsWith('nft-'))){
    const claim=await db.prepare('SELECT * FROM nft_entitlements WHERE asset_key=?').bind(item.id.slice(4)).first();
    if(!claim||claim.account_id!==accountId){revoked.push({itemId:item.id,claim:null});continue;}
    const asset=await readRelic(env,claim.token_id,{fetchImpl});
    if(claim.verified_height>asset.verifiedHeight||(claim.verified_height===asset.verifiedHeight&&claim.owner!==asset.owner))throw Error('A newer ownership observation already exists. Retry reconciliation later.');
    if(asset.owner!==wallet.address)revoked.push({itemId:item.id,claim,asset});
  }
  if(!revoked.length)return {removed:[],message:'Imported equipment matches your wallet.'};
  const latest=await db.prepare('SELECT * FROM accounts WHERE id=?').bind(accountId).first();if(latest.current_room||latest.version!==initial.version)throw Error('Character changed during reconciliation. Retry in the sanctuary.');
  let clean=state;for(const entry of revoked)clean=removeImported({...initial,state:JSON.stringify(clean)},entry.itemId);
  const batch=[...guard(db,accountId,initial.version)];
  for(const entry of revoked)if(entry.claim){batch.push(...entitlementGuard(db,entry.claim.asset_key,entry.claim),db.prepare('UPDATE nft_entitlements SET account_id=NULL,item_id=NULL,owner=?,verified_height=?,version=version+1,updated_at=? WHERE asset_key=?').bind(entry.asset.owner,entry.asset.verifiedHeight,Date.now(),entry.claim.asset_key));}
  batch.push(db.prepare('UPDATE accounts SET state=?,version=version+1,updated_at=? WHERE id=?').bind(JSON.stringify(clean),Date.now(),accountId));await db.batch(batch);
  return {removed:revoked.map(i=>i.itemId),message:'Transferred relics were removed and unequipped.'};
}
export async function marketAccountItems(db,accountId){const rows=await db.prepare('SELECT asset_key,collection,token_id,item_id,owner,template_id,verified_height FROM nft_entitlements WHERE account_id=?').bind(accountId).all();return rows.results.map(r=>({assetKey:r.asset_key,collection:r.collection,tokenId:r.token_id,itemId:r.item_id,owner:r.owner,templateId:r.template_id,verifiedHeight:r.verified_height}));}
