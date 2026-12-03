import { createWalletChallenge, verifyWalletChallenge, sha256Text, TESTNET_CHAIN_ID } from './chain-auth.js';
import { chainConfig, assertTestnet, prepareContractCall, submitSignedCall, reconcileJob } from './chain-client.js';

const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const safeJob=j=>({id:j.id,itemId:j.item_id,item_id:j.item_id,kind:j.kind,status:j.status,txId:j.tx_id,tx_id:j.tx_id,error:j.last_error,last_error:j.last_error,createdAt:j.created_at,updatedAt:j.updated_at,verification:j.status==='confirmed'?'Operator-node execution receipt and resulting state':'Pending execution verification'});
const message=e=>String(e?.message||'Chain request failed.').slice(0,250);
const countChanges=result=>Number(result?.meta?.changes||0);

export async function assertEquipmentOwnership(env,accountId,state,{newItemId,fetchImpl=fetch}={}) {
  const targets=new Set(newItemId?[newItemId]:Object.values(state.equipped||{}));
  const jobs=await env.DB.prepare("SELECT * FROM chain_outbox WHERE account_id=? AND kind='item'").bind(accountId).all();
  const linked=jobs.results.filter(j=>targets.has(j.item_id));
  if(!linked.length)return;
  const wallet=await env.DB.prepare('SELECT address,chain_id FROM wallet_links WHERE account_id=?').bind(accountId).first();
  const config=chainConfig(env);
  if(!config.configured||wallet?.chain_id!==TESTNET_CHAIN_ID)throw Error('Linked equipment ownership cannot be verified. Equip another item.');
  for(const job of linked){
    if(job.status!=='confirmed'||JSON.parse(job.payload).owner!==wallet.address)throw Error('Linked equipment is pending settlement. Equip another item until it is confirmed.');
    const result=await reconcileJob(config,job,fetchImpl);
    if(!result.confirmed)throw Error('Linked equipment ownership cannot be verified. Equip another item.');
  }
}

export async function processChainJob(env, accountId, jobId, { fetchImpl = fetch, now = () => Date.now() } = {}) {
  const db=env.DB, lease=now();
  let job=await db.prepare('SELECT * FROM chain_outbox WHERE id=? AND account_id=?').bind(jobId,accountId).first();
  if(!job)throw Error('Settlement job not found.');
  if(job.status==='confirmed')return safeJob(job);
  const lock=await db.prepare("UPDATE chain_outbox SET status='processing',updated_at=? WHERE id=? AND account_id=? AND status!='confirmed' AND (status!='processing' OR updated_at<?)").bind(lease,jobId,accountId,lease-45000).run();
  if(!countChanges(lock))return safeJob(job);
  // Read AFTER winning the lease: a prior attempt may have persisted signed bytes or a tx ID.
  job=await db.prepare('SELECT * FROM chain_outbox WHERE id=? AND account_id=?').bind(jobId,accountId).first();
  const fenced=async(sql,values=[])=>{
    const result=await db.prepare(sql+" WHERE id=? AND account_id=? AND status='processing' AND updated_at=?").bind(...values,jobId,accountId,lease).run();
    if(!countChanges(result)){const e=Error('Settlement lease was replaced.');e.leaseLost=true;throw e;}
  };
  let signed=job.signed_request?JSON.parse(job.signed_request):null;
  try {
    const config=chainConfig(env,{requireSigner:true});
    const result=await reconcileJob(config,job,fetchImpl);
    if(result.confirmed){
      await fenced("UPDATE chain_outbox SET status='confirmed',tx_id=?,last_error=NULL,updated_at=?",[result.txId,now()]);
    }else if(job.tx_id){
      await fenced("UPDATE chain_outbox SET status='submitted',last_error=?,updated_at=?",[result.reason,now()]);
    }else{
      if(job.attempts>=6)throw Error('Submission retry limit reached. Operator reconciliation is required.');
      if(!signed){
        const args=JSON.parse(job.payload);
        signed=await prepareContractCall(config,job.kind==='item'?'mint_item':'checkpoint',args,fetchImpl);
        // Persist signed bytes BEFORE network I/O; losing a lease prevents this attempt submitting.
        await fenced('UPDATE chain_outbox SET signed_request=?',[JSON.stringify(signed)]);
      }
      if(now()-signed.payload.timestamp>240000)throw Error('Signed request expired. Review chain state before issuing a replacement; no automatic re-signing.');
      await fenced('UPDATE chain_outbox SET attempts=attempts+1');
      const submitted=await submitSignedCall(config,signed,fetchImpl);
      await fenced('UPDATE chain_outbox SET tx_id=?,last_error=NULL',[submitted.txId]);
      job={...job,tx_id:submitted.txId};
      const settled=await reconcileJob(config,job,fetchImpl);
      await fenced("UPDATE chain_outbox SET status=?,last_error=?,updated_at=?",[settled.confirmed?'confirmed':'submitted',settled.confirmed?null:settled.reason,now()]);
    }
  }catch(error){
    // A stale worker cannot overwrite a new owner's result. Unknown outcomes remain encumbered.
    if(!error.leaseLost)try{await fenced('UPDATE chain_outbox SET status=?,last_error=?,updated_at=?',[job.tx_id?'submitted':signed?'uncertain':'blocked',message(error),now()]);}catch{}
  }
  return safeJob(await db.prepare('SELECT * FROM chain_outbox WHERE id=? AND account_id=?').bind(jobId,accountId).first());
}
export async function handleChainApi(request,env,account,body) {
  const path=new URL(request.url).pathname;
  if(!path.startsWith('/api/chain/'))return null;
  if(!account?.id)return json({error:'Sign in before using a wallet.'},401);
  if(request.method==='POST'&&body===undefined)body=await request.json();
  const origin=new URL(request.url).origin;
  const db=env.DB,config=chainConfig(env),now=Date.now();
  try{
    if(path==='/api/chain/status'&&request.method==='GET'){
      const [wallet,jobs,network,crafts,fresh,encumbered]=await Promise.all([
        db.prepare('SELECT address,chain_id,linked_at FROM wallet_links WHERE account_id=?').bind(account.id).first(),
        db.prepare('SELECT id,item_id,kind,status,tx_id,last_error,created_at,updated_at FROM chain_outbox WHERE account_id=? ORDER BY created_at DESC LIMIT 30').bind(account.id).all(),
        assertTestnet().then(s=>({online:true,height:s.network_height,finalizedHeight:s.finalized_height})).catch(()=>({online:false})),
        db.prepare("SELECT payload FROM reward_receipts WHERE account_id=? AND kind='craft'").bind(account.id).all(),
        db.prepare('SELECT state FROM accounts WHERE id=?').bind(account.id).first(),
        db.prepare("SELECT item_id FROM chain_outbox WHERE account_id=? AND kind='item'").bind(account.id).all(),
      ]);
      const earned=new Set(crafts.results.map(c=>JSON.parse(c.payload).itemId));
      const locked=new Set(encumbered.results.map(j=>j.item_id));
      const eligibleItems=JSON.parse(fresh.state).inventory.filter(i=>earned.has(i.id)&&!locked.has(i.id)).map(i=>({id:i.id,name:i.name,templateId:i.templateId}));
      return json({eligibleItems,chainId:TESTNET_CHAIN_ID,network:'RougeChain testnet',contractAddress:config.contract||null,codeHash:config.codeHash||null,configured:config.configured,signingEnabled:config.signingEnabled,wallet,jobs:jobs.results.map(safeJob),node:network,trust:'Operator-controlled RPC receipts and state. Testnet assets have no promised value.'});
    }
    if(path==='/api/chain/challenge'&&request.method==='POST'){
      const existing=await db.prepare('SELECT address FROM wallet_links WHERE account_id=?').bind(account.id).first();
      if(existing)return json({error:'A wallet is already linked. Wallet replacement is not enabled.'},409);
      const rate=await db.prepare('SELECT COUNT(*) AS n FROM wallet_challenges WHERE account_id=? AND expires_at>?').bind(account.id,now).first();
      if(rate.n>=6)return json({error:'Too many wallet challenges. Wait five minutes and try again.'},429);
      const challenge=await createWalletChallenge({origin,address:body?.address,publicKey:body?.publicKey,accountId:account.id,now});
      await db.prepare('INSERT INTO wallet_challenges(id,account_id,address,message,nonce,expires_at,consumed_at) VALUES(?,?,?,?,?,?,NULL)').bind(challenge.id,account.id,challenge.address,challenge.message,challenge.nonce,challenge.expires_at).run();
      return json({challengeId:challenge.id,message:challenge.message,address:challenge.address,chainId:TESTNET_CHAIN_ID,expiresAt:challenge.expires_at});
    }
    if(path==='/api/chain/link'&&request.method==='POST'){
      if(typeof body?.challengeId!=='string')return json({error:'Challenge is required.'},400);
      const challenge=await db.prepare('SELECT * FROM wallet_challenges WHERE id=? AND account_id=?').bind(body.challengeId,account.id).first();
      if(!challenge)return json({error:'Challenge not found.'},401);
      const consumed=await db.prepare('UPDATE wallet_challenges SET consumed_at=? WHERE id=? AND account_id=? AND consumed_at IS NULL AND expires_at>?').bind(now,challenge.id,account.id,now).run();
      if(!countChanges(consumed))return json({error:'Challenge has expired or was already used.'},401);
      const verified=await verifyWalletChallenge(challenge,body,{origin,accountId:account.id,now});
      try{await db.prepare('INSERT INTO wallet_links(account_id,address,public_key,chain_id,linked_at) VALUES(?,?,?,?,?)').bind(account.id,verified.address,verified.publicKey,verified.chainId,now).run();}
      catch{return json({error:'This account or wallet already has a link. It cannot be replaced.'},409);}
      return json({ok:true,wallet:{address:verified.address,chain_id:verified.chainId,linked_at:now}});
    }
    if(['/api/chain/mint','/api/chain/checkpoint'].includes(path)&&request.method==='POST'){
      if(!config.signingEnabled)return json({error:'Testnet issuer and contract must be configured before settlement.'},503);
      const wallet=await db.prepare('SELECT * FROM wallet_links WHERE account_id=?').bind(account.id).first();
      if(!wallet||wallet.chain_id!==TESTNET_CHAIN_ID)return json({error:'Link your RougeChain wallet first.'},409);
      const fresh=await db.prepare('SELECT * FROM accounts WHERE id=?').bind(account.id).first();
      const state=JSON.parse(fresh.state),kind=path.endsWith('/mint')?'item':'checkpoint';
      let itemId=`checkpoint-${fresh.version}`,template,receiptHash;
      if(kind==='item'){
        const item=state.inventory.find(i=>i.id===body?.itemId);
        if(!item||!['riftblade','hollow-mail','moon-sigil'].includes(item.templateId)||!new RegExp(`^${item.templateId}-[0-9]+$`).test(item.id))return json({error:'Only relics crafted by your server account can be minted.'},400);
        const earned=await db.prepare("SELECT payload FROM reward_receipts WHERE id=? AND account_id=? AND kind='craft'").bind(`craft:${account.id}:${item.id}`,account.id).first();
        if(!earned||JSON.parse(earned.payload).itemId!==item.id||JSON.parse(earned.payload).templateId!==item.templateId)return json({error:'This item has no authoritative craft receipt.'},400);
        itemId=item.id;template=item.templateId;receiptHash=await sha256Text(JSON.stringify({itemId,template,power:item.power,armor:item.armor,accountId:account.id}));
      }
      const id=await sha256Text(`${TESTNET_CHAIN_ID}|${config.contract}|${account.id}|${kind}|${itemId}`);
      const args={network:TESTNET_CHAIN_ID,contract:config.contract,reward_id:id,owner:wallet.address,sequence:fresh.version,level:state.character.level,chapter:state.season.chapter,character_hash:await sha256Text(JSON.stringify({character:state.character,skills:state.skills,quests:state.quests,season:state.season,totals:state.totals})),...(kind==='item'?{template,receipt_hash:receiptHash}:{})};
      // The SELECT reads current inventory/version atomically with insertion. A simultaneous sale
      // is also rejected by the database's item-encumbrance trigger.
      const sql=kind==='item'?
        "INSERT OR IGNORE INTO chain_outbox(id,account_id,item_id,kind,payload,status,attempts,created_at,updated_at) SELECT ?,id,?,'item',?,'queued',0,?,? FROM accounts WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM json_each(accounts.state,'$.inventory') WHERE json_extract(value,'$.id')=?)":
        "INSERT OR IGNORE INTO chain_outbox(id,account_id,item_id,kind,payload,status,attempts,created_at,updated_at) SELECT ?,id,?,'checkpoint',?,'queued',0,?,? FROM accounts WHERE id=? AND version=?";
      const dayStart=Math.floor(now/86400000)*86400000;
      const quotaSql=sql+" AND (SELECT COUNT(*) FROM chain_outbox WHERE account_id=? AND kind=? AND created_at>=?)<10 AND (SELECT COUNT(*) FROM chain_outbox WHERE created_at>=?)<200";
      const bind=[id,itemId,JSON.stringify(args),now,now,account.id,fresh.version,...(kind==='item'?[itemId]:[]),account.id,kind,dayStart,dayStart];
      await db.prepare(quotaSql).bind(...bind).run();
      const job=await db.prepare('SELECT id FROM chain_outbox WHERE id=? AND account_id=?').bind(id,account.id).first();
      if(!job){
        const limits=await db.prepare('SELECT SUM(CASE WHEN account_id=? AND kind=? THEN 1 ELSE 0 END) AS personal,COUNT(*) AS total FROM chain_outbox WHERE created_at>=?').bind(account.id,kind,dayStart).first();
        if(limits.personal>=10||limits.total>=200)return json({error:'Daily testnet issuance limit reached. Existing records can still be reconciled. Limits reset at 00:00 UTC.'},429);
        return json({error:'Your character changed. Refresh and retry.'},409);
      }
      return json({ok:true,job:await processChainJob(env,account.id,id)});
    }
    if(path==='/api/chain/settle'&&request.method==='POST'){
      if(!/^[a-f0-9]{64}$/.test(body?.jobId||''))return json({error:'Invalid settlement ID.'},400);
      return json({ok:true,job:await processChainJob(env,account.id,body.jobId)});
    }
    return json({error:'Chain endpoint not found.'},404);
  }catch(e){return json({error:message(e)},400);}
}
