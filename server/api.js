import { GameStore } from '../src/game-state.js';
import { createRoom, addPlayer, advanceRoom, applyInput, leavePlayer, snapshot, validateInput, refreshPlayer } from './simulation.js';
import { handleChainApi, assertEquipmentOwnership } from './chain-routes.js';
import { handleMarketApi } from './market-routes.js';
import { assertImportedOwnership, marketAccountItems } from './imports.js';

const MAX_BODY=32768;
const ACTIONS=new Set(['craft','equip','unequip','upgradeSkill','claimQuest','buy','sell','advanceChapter']);
const CODE=/^[A-HJ-NP-Z2-9]{6}$/;
class HttpError extends Error { constructor(status,message){super(message);this.status=status;} }
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'}});
const fail=(status,message)=>{throw new HttpError(status,message);};
const parseState=row=>{
  if(typeof row?.state!=='string'||!row.state.trim())throw Error('Persisted character state is missing.');
  const model=new GameStore({getItem:()=>row.state,setItem(){}});
  if(model.recoveredSave)throw Error('Persisted character state failed validation.');
  return model;
};
export function publicState(row){const s=parseState(row).getState();s.realm='server-development';s.authority='server';s.character.name=row.name;s.inventory=s.inventory.map(i=>({...i,provenance:'Server-verified Veilfall realm'}));return s;}
const publicAccount=row=>({id:row.id,name:row.name});
const accountResponse=row=>({account:publicAccount(row),state:publicState(row),version:row.version,currentRoom:row.current_room});
const changes=result=>Number(result?.meta?.changes??result?.changes??0);
const statement=(db,sql,...args)=>db.prepare(sql).bind(...args);
const requestId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{8,80}$/.test(id);
const safeName=name=>typeof name==='string'&&/^[\p{L}\p{N}][\p{L}\p{N} '\-]{1,23}$/u.test(name.trim())?name.trim():null;
const isConflict=e=>/mutation_guard_matches|UNIQUE constraint failed|constraint failed: mutation_guards|item encumbered/i.test(String(e?.message));
async function hash(value){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');}
function stable(value){if(value===null||typeof value!=='object')return JSON.stringify(value);if(Array.isArray(value))return `[${value.map(stable).join(',')}]`;return `{${Object.keys(value).sort().map(k=>`${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;}
function keys(value,allowed){return value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(k=>allowed.includes(k));}
async function bodyJson(request){
  const origin=request.headers.get('Origin');
  if(!origin||origin!==new URL(request.url).origin||request.headers.get('Sec-Fetch-Site')==='cross-site')fail(403,'A same-origin request is required.');
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))fail(415,'Send application/json.');
  if(Number(request.headers.get('Content-Length'))>MAX_BODY)fail(413,'Request is too large.');
  let size=0,text='';const decoder=new TextDecoder();const reader=request.body?.getReader();
  if(reader){while(true){const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.length;if(size>MAX_BODY){await reader.cancel();fail(413,'Request is too large.');}text+=decoder.decode(chunk.value,{stream:true});}text+=decoder.decode();}
  let body;try{body=JSON.parse(text||'{}');}catch{fail(400,'Invalid JSON.');}
  if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Expected a JSON object.');return body;
}
async function rate(db,accountId,scope,limit,windowMs=1000){
  const windowStart=Math.floor(Date.now()/windowMs)*windowMs;
  const result=await statement(db,`INSERT INTO rate_limits(id,window_start,count) VALUES(?,?,1)
    ON CONFLICT(id) DO UPDATE SET window_start=excluded.window_start,
    count=CASE WHEN rate_limits.window_start=excluded.window_start THEN rate_limits.count+1 ELSE 1 END
    WHERE rate_limits.window_start<>excluded.window_start OR rate_limits.count<?`,`${accountId}:${scope}`,windowStart,limit).run();
  if(changes(result)!==1)fail(429,'Too many requests. Please wait a moment.');
}
async function getAccount(db,platformId){
  let account=await statement(db,'SELECT * FROM accounts WHERE platform_id=?',platformId).first();
  if(!account){
    const now=Date.now(),id=crypto.randomUUID(),state=new GameStore(null).getState();
    await statement(db,'INSERT OR IGNORE INTO accounts(id,platform_id,name,state,version,created_at,updated_at) VALUES(?,?,?,?,0,?,?)',id,platformId,'Aelric',JSON.stringify(state),now,now).run();
    account=await statement(db,'SELECT * FROM accounts WHERE platform_id=?',platformId).first();
  }
  if(!account)throw Error('Account provisioning failed.');return account;
}
function guard(db,table,column,id,version){
  const token=crypto.randomUUID();
  return [statement(db,`INSERT INTO mutation_guards(id,ok) VALUES(?,COALESCE((SELECT ${table==='rooms'?'revision':'version'}=? FROM ${table} WHERE ${column}=?),0))`,token,version,id),statement(db,'DELETE FROM mutation_guards WHERE id=?',token)];
}
async function freshAccount(db,id){const row=await statement(db,'SELECT * FROM accounts WHERE id=?',id).first();if(!row)fail(404,'Character not found.');return row;}
async function verifyEquipment(env,account,state,options={}){try{await assertEquipmentOwnership(env,account.id,state,options);await assertImportedOwnership(env,account.id,state,options);}catch(error){fail(409,String(error.message||'Linked equipment ownership could not be verified.').slice(0,250));}}
async function updateAccountName(db,account,body){
  if(!keys(body,['name']))fail(400,'Only the character name can be changed.');const name=safeName(body.name);if(!name)fail(400,'Use 2–24 letters or numbers, spaces, apostrophes, or hyphens.');
  if(account.current_room)fail(409,'Return to the sanctuary before renaming your character.');
  for(let attempt=0;attempt<4;attempt++){
    const a=await freshAccount(db,account.id);if(a.current_room)fail(409,'Return to the sanctuary first.');
    try{await db.batch([...guard(db,'accounts','id',a.id,a.version),statement(db,'UPDATE accounts SET name=?,version=version+1,updated_at=? WHERE id=?',name,Date.now(),a.id)]);return {ok:true,message:'Character name updated.',...accountResponse(await freshAccount(db,a.id))};}
    catch(e){if(!isConflict(e))throw e;}
  }fail(409,'Your character changed elsewhere. Please retry.');
}
async function action(db,account,body,env){
  if(!keys(body,['type','payload','requestId'])||!ACTIONS.has(body.type))fail(400,'That action is not accepted from a client.');
  if(!requestId(body.requestId))fail(400,'A unique requestId is required.');
  const payload=body.payload??{},fields={craft:['recipeId'],equip:['id'],unequip:['slot'],upgradeSkill:['id'],claimQuest:['id'],buy:['listingId'],sell:['itemId'],advanceChapter:[]}[body.type];
  if(!keys(payload,fields)||fields.some(k=>typeof payload[k]!=='string'||!/^[a-z0-9-]{1,80}$/.test(payload[k])))fail(400,'Invalid action parameters.');
  const fingerprint=await hash(stable({type:body.type,payload}));
  for(let attempt=0;attempt<5;attempt++){
    const existing=await statement(db,'SELECT fingerprint,response FROM commands WHERE account_id=? AND request_id=?',account.id,body.requestId).first();
    if(existing){if(existing.fingerprint!==fingerprint)fail(409,'That requestId was used for a different action.');return {...JSON.parse(existing.response),replayed:true};}
    const a=await freshAccount(db,account.id);if(a.current_room)fail(409,'Return to the sanctuary before changing your character or inventory.');
    if(body.type==='sell'&&await statement(db,"SELECT id FROM chain_outbox WHERE account_id=? AND item_id=? AND kind='item' LIMIT 1",a.id,payload.itemId).first())fail(409,'This item is reserved for RougeChain settlement and cannot be sold locally.');
    if(body.type==='sell'&&payload.itemId.startsWith('nft-'))fail(409,'Wallet-owned equipment can only be traded through the player exchange.');
    const model=parseState(a);
    if(body.type==='equip')await verifyEquipment(env,a,model.getState(),{newItemId:payload.id});
    const result=model.action(body.type,payload);
    if(!result.ok)fail(422,result.message);
    const next={...a,state:JSON.stringify(model.getState()),version:a.version+1,updated_at:Date.now()};
    const response={...result,...accountResponse(next)};
    const statements=[...guard(db,'accounts','id',a.id,a.version)];
    if(body.type==='sell'){
      const token=crypto.randomUUID();statements.push(statement(db,"INSERT INTO mutation_guards(id,ok) VALUES(?,NOT EXISTS(SELECT 1 FROM chain_outbox WHERE account_id=? AND item_id=? AND kind='item'))",token,a.id,payload.itemId),statement(db,'DELETE FROM mutation_guards WHERE id=?',token));
    }
    if(body.type==='craft'){
      const before=JSON.parse(a.state),created=model.getState().inventory.find(i=>!before.inventory.some(old=>old.id===i.id));
      if(!created)throw Error('Craft did not produce an item.');
      statements.push(statement(db,'INSERT INTO reward_receipts(id,account_id,room_code,kind,payload,created_at) VALUES(?,?,?,?,?,?)',`craft:${a.id}:${created.id}`,a.id,'craft','craft',JSON.stringify({itemId:created.id,templateId:created.templateId,requestId:body.requestId}),Date.now()));
    }
    statements.push(statement(db,'UPDATE accounts SET state=?,version=?,updated_at=? WHERE id=?',next.state,next.version,next.updated_at,a.id),statement(db,'INSERT INTO commands(account_id,request_id,fingerprint,response,created_at) VALUES(?,?,?,?,?)',a.id,body.requestId,fingerprint,JSON.stringify(response),Date.now()));
    try{await db.batch(statements);return response;}catch(e){if(!isConflict(e))throw e;}
  }fail(409,'Your character changed elsewhere. Retry with the same requestId.');
}
function newCode(){const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',bytes=crypto.getRandomValues(new Uint8Array(6));return Array.from(bytes,b=>alphabet[b%alphabet.length]).join('');}
async function loadRoom(db,code,accountId,{requireMembership=true}={}){
  if(!CODE.test(code))fail(404,'Expedition not found.');
  const row=await statement(db,'SELECT * FROM rooms WHERE code=?',code).first();
  if(!row)fail(404,'Expedition not found.');if(row.expires_at<Date.now())fail(410,'This expedition has expired. Return to the sanctuary and create a new one.');
  if(requireMembership){const member=await statement(db,'SELECT * FROM room_members WHERE code=? AND account_id=? AND left_at IS NULL',code,accountId).first();if(!member)fail(403,'You are not a member of this expedition.');}
  return {row,room:JSON.parse(row.state)};
}
async function roomResponse(db,room,accountId,now=Date.now()){
  const a=await freshAccount(db,accountId);return {snapshot:snapshot(room,now),playerId:accountId,...accountResponse(a)};
}
async function joinRoom(db,account,body,env){
  if(!keys(body,['roomCode']))fail(400,'Invalid join request.');
  const requested=body.roomCode?String(body.roomCode).trim().toUpperCase():null;
  if(requested&&!CODE.test(requested))fail(400,'Enter a six-character expedition code.');
  for(let attempt=0;attempt<5;attempt++){
    const a=await freshAccount(db,account.id),now=Date.now();
    await verifyEquipment(env,a,parseState(a).getState());
    if(a.current_room){
      const current=await statement(db,'SELECT * FROM rooms WHERE code=?',a.current_room).first();
      if(current&&current.expires_at>=now){
        const room=JSON.parse(current.state),player=room.players.find(p=>p.id===a.id&&!p.left);
        if(player){if(requested&&requested!==a.current_room)fail(409,'Leave your current expedition before joining another.');return roomResponse(db,room,a.id,now);}
      }
      // Expired or missing rooms release only this account's membership, under a version guard.
      try{await db.batch([...guard(db,'accounts','id',a.id,a.version),statement(db,'UPDATE accounts SET current_room=NULL,version=version+1,updated_at=? WHERE id=?',now,a.id)]);}catch(e){if(!isConflict(e))throw e;}continue;
    }
    const model=parseState(a);model.action('beginExpedition');const state=model.getState();
    let row,room,code=requested??newCode();
    if(requested){({row,room}=await loadRoom(db,code,a.id,{requireMembership:false}));advanceRoom(room,now);}else room=createRoom(code,state.season.chapter,now);
    try{addPlayer(room,a,state,now);}catch(e){fail(409,e.message);}
    room.revision=(row?.revision??-1)+1;
    const stmts=[...guard(db,'accounts','id',a.id,a.version)];
    if(row)stmts.push(...guard(db,'rooms','code',code,row.revision),statement(db,'UPDATE rooms SET state=?,revision=? WHERE code=?',JSON.stringify(room),room.revision,code));
    else stmts.push(statement(db,'INSERT INTO rooms(code,state,revision,created_at,expires_at) VALUES(?,?,?,?,?)',code,JSON.stringify(room),0,now,now+90*60000));
    stmts.push(statement(db,'INSERT INTO room_members(code,account_id,joined_at,left_at) VALUES(?,?,?,NULL) ON CONFLICT(code,account_id) DO UPDATE SET joined_at=excluded.joined_at,left_at=NULL',code,a.id,now),statement(db,'UPDATE accounts SET state=?,current_room=?,version=version+1,updated_at=? WHERE id=?',JSON.stringify(state),code,now,a.id));
    try{await db.batch(stmts);return roomResponse(db,room,a.id,now);}catch(e){if(!isConflict(e))throw e;}
  }fail(409,'The expedition changed while joining. Please retry.');
}
async function persistRoom(db,row,room,rewards,now){
  room.revision=row.revision+1;
  const stmts=[...guard(db,'rooms','code',room.code,row.revision)];
  const byAccount=new Map();for(const reward of rewards){if(!byAccount.has(reward.accountId))byAccount.set(reward.accountId,[]);byAccount.get(reward.accountId).push(reward);}
  for(const [accountId,events]of byAccount){
    const account=await freshAccount(db,accountId),model=parseState(account);
    stmts.push(...guard(db,'accounts','id',account.id,account.version));
    for(const event of events){
      // A cooperative seal is an earned team result; personal quest counters retain their actual credited totals.
      if(event.type==='rift'){model.state.expedition={kills:3,ore:2};}
      const result=model.action(event.type,event.payload);if(!result.ok)throw Error('Authoritative reward could not be applied.');
      stmts.push(statement(db,'INSERT INTO reward_receipts(id,account_id,room_code,kind,payload,created_at) VALUES(?,?,?,?,?,?)',event.id,accountId,room.code,event.type,JSON.stringify(event.payload),now));
    }
    stmts.push(statement(db,'UPDATE accounts SET state=?,version=version+1,updated_at=? WHERE id=?',JSON.stringify(model.getState()),now,accountId));
  }
  stmts.push(statement(db,'UPDATE rooms SET state=?,revision=? WHERE code=?',JSON.stringify(room),room.revision,room.code));
  await db.batch(stmts);
}
async function roomTick(db,account,code,input,env){
  if(input)try{validateInput(input);}catch(e){fail(400,e.message);}
  if(input&&['attack','interact'].includes(input.action)){const a=await freshAccount(db,account.id);await verifyEquipment(env,a,parseState(a).getState());}
  for(let attempt=0;attempt<5;attempt++){
    const {row,room}=await loadRoom(db,code,account.id),now=Date.now();
    let rewards=[];
    if(input){try{const result=applyInput(room,account.id,input,now);if(result.duplicate)return roomResponse(db,room,account.id,now);rewards=result.rewards;}catch(e){fail(400,e.message);}}
    else {advanceRoom(room,now);const p=room.players.find(p=>p.id===account.id&&!p.left);if(!p)fail(403,'You have left this expedition.');refreshPlayer(room,account.id,now);}
    try{await persistRoom(db,row,room,rewards,now);return roomResponse(db,room,account.id,now);}catch(e){if(!isConflict(e))throw e;}
  }fail(409,'The world is busy. Retry your input with the same sequence.');
}
async function leaveRoom(db,account,code){
  for(let attempt=0;attempt<5;attempt++){
    const a=await freshAccount(db,account.id);if(a.current_room!==code)return {ok:true,message:'Already in the sanctuary.',...accountResponse(a)};
    const row=await statement(db,'SELECT * FROM rooms WHERE code=?',code).first(),now=Date.now();
    const stmts=[...guard(db,'accounts','id',a.id,a.version)];
    if(row){const room=JSON.parse(row.state);leavePlayer(room,a.id,now);room.revision=row.revision+1;stmts.push(...guard(db,'rooms','code',code,row.revision),statement(db,'UPDATE rooms SET state=?,revision=? WHERE code=?',JSON.stringify(room),room.revision,code));}
    stmts.push(statement(db,'UPDATE room_members SET left_at=? WHERE code=? AND account_id=? AND left_at IS NULL',now,code,a.id),statement(db,'UPDATE accounts SET current_room=NULL,version=version+1,updated_at=? WHERE id=?',now,a.id));
    try{await db.batch(stmts);return {ok:true,message:'Returned to the sanctuary.',...accountResponse(await freshAccount(db,a.id))};}catch(e){if(!isConflict(e))throw e;}
  }fail(409,'The world changed while leaving. Please retry.');
}

export async function handleApi(request,env,ctx){
  const url=new URL(request.url);if(!url.pathname.startsWith('/api/'))return null;
  try{
    if(url.pathname==='/api/health'&&request.method==='GET')return json({ok:true,service:'veilfall',persistence:env.DB?'configured':'unavailable',multiplayer:'authoritative-coop'});
    if(!env.DB)fail(503,'The realm database is unavailable. No local progress will be treated as server progress.');
    if(!['GET','POST'].includes(request.method))fail(405,'Method not allowed.');
    const platformId=request.headers.get('oai-authenticated-user-id');
    if(!platformId||platformId.length>256)fail(401,'Sign in with ChatGPT to access your persistent character.');
    const body=request.method==='POST'?await bodyJson(request):null;
    const account=await getAccount(env.DB,platformId),path=url.pathname;
    if(path==='/api/me'&&request.method==='GET'){
      const response={authenticated:true,...accountResponse(account)};
      const wallet=await statement(env.DB,'SELECT address,chain_id FROM wallet_links WHERE account_id=?',account.id).first();
      if(wallet)response.account.wallet={address:wallet.address,chainId:wallet.chain_id};
      const {results=[]}=await statement(env.DB,"SELECT item_id,status,tx_id FROM chain_outbox WHERE account_id=? AND kind='item' ORDER BY created_at DESC LIMIT 2000",account.id).all();
      response.chainItems=results;response.nftItems=await marketAccountItems(env.DB,account.id);return json(response);
    }
    if(path==='/api/account'&&request.method==='POST'){await rate(env.DB,account.id,'profile',10,60000);return json(await updateAccountName(env.DB,account,body));}
    if(path==='/api/action'&&request.method==='POST'){await rate(env.DB,account.id,'action',60,60000);return json(await action(env.DB,account,body,env));}
    if(path==='/api/rooms/join'&&request.method==='POST'){await rate(env.DB,account.id,'join',15,60000);return json(await joinRoom(env.DB,account,body,env));}
    const match=path.match(/^\/api\/rooms\/([A-HJ-NP-Z2-9]{6})(?:\/(input|leave))?$/);
    if(match){const [,code,operation]=match;
      if(!operation&&request.method==='GET'){await rate(env.DB,account.id,'room-read',10);return json(await roomTick(env.DB,account,code,undefined,env));}
      if(operation==='input'&&request.method==='POST'){await rate(env.DB,account.id,'room-input',10);return json(await roomTick(env.DB,account,code,body,env));}
      if(operation==='leave'&&request.method==='POST'){await rate(env.DB,account.id,'leave',15,60000);if(!keys(body,[]))fail(400,'Invalid leave request.');return json(await leaveRoom(env.DB,account,code));}
    }
    if(path.startsWith('/api/market/')){await rate(env.DB,account.id,'market',request.method==='GET'?60:30,60000);const response=await handleMarketApi(request,env,account,body);if(response)return response;}
    if(path.startsWith('/api/chain/')){await rate(env.DB,account.id,'chain',request.method==='GET'?30:12,60000);const response=await handleChainApi(request,env,account,body);if(response)return response;}
    fail(404,'Unknown realm endpoint.');
  }catch(error){
    if(error instanceof HttpError)return json({ok:false,message:error.message},error.status);
    console.error('Veilfall API failure',new URL(request.url).pathname,error?.message??'unknown');
    return json({ok:false,message:'The realm could not complete this request. Your saved progress was not replaced. Retry safely.'},500);
  }
}
