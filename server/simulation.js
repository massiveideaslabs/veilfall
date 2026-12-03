/** Server-authoritative cooperative expedition. No client clock, position, damage or reward is trusted. */
export const ENEMY_SPAWNS = [[1, 8], [-2, 1], [2, -8], [-6, -13], [6, -2]];
export const CRYSTAL_SPAWNS = [[5, 5], [-5, -8], [8, -12], [-7, 16]];
export const MAX_PLAYERS = 4;
const THEMES = ['verdant', 'ashen', 'astral'];
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
// Deliberate simplified collision set: the old arch's four pillars. Foliage is decorative.
export const COLLIDERS = [{x:-4,z:11,r:.7},{x:4,z:11,r:.7},...Array.from({length:5},(_,i)=>({x:-9,z:-9+i*4.5,r:.7}))];
export function createRoom(code, chapter, now) {
  const maxHp = Math.min(90, 42 + Math.max(0, chapter - 1) * 4);
  return { code, revision: 0, chapter, theme: THEMES[(chapter - 1) % 3], createdAt: now, lastTick: now,
    players: [], enemies: ENEMY_SPAWNS.map(([x,z],i)=>({id:`e${i}`,x,z,homeX:x,homeZ:z,hp:maxHp,maxHp,alive:true,nextAttack:0})),
    crystals: CRYSTAL_SPAWNS.map(([x,z],i)=>({id:`c${i}`,x,z,collected:false})),
    sealed:false,teamKills:0,teamOre:0,eventCounter:0,events:[],
  };
}
function emit(room,type,player,message,now,extra={}) {
  const event = {id:`${room.code}:${++room.eventCounter}`,type,playerId:player?.id??null,x:player?.x??0,z:player?.z??0,message,at:now,...extra};
  room.events.push(event); room.events=room.events.slice(-30);return event;
}
export function addPlayer(room, account, state, now) {
  const old=room.players.find(p=>p.id===account.id);
  const occupied=room.players.filter(p=>!p.left).length;
  if(old){
    if(old.left){
      if(occupied>=MAX_PLAYERS)throw Error('This expedition is full.');
      if(state.season.chapter!==room.chapter)throw Error('Party members must be in the same world chapter.');
      // Rejoining is the same run: never reset contribution, rewards, cooldowns or death.
      old.left=false;old.x=0;old.z=20;old.move={x:0,z:0};old.moveExpiresAt=now;old.dashActiveUntil=0;
      old.name=account.name;old.power=state.character.power;old.armor=state.character.armor;
      old.maxHp=state.character.maxHp;old.hp=Math.min(old.hp,old.maxHp);
      emit(room,'join',old,`${old.name} rejoined the expedition.`,now);
    }
    old.lastSeen=now;old.active=true;return old;
  }
  if(room.sealed)throw Error('This expedition has already been completed.');
  if(occupied>=MAX_PLAYERS)throw Error('This expedition is full.');
  if(room.players.length>=64)throw Error('This expedition has reached its roster limit. Start a new room.');
  if(state.season.chapter!==room.chapter)throw Error('Party members must be in the same world chapter.');
  const n=occupied;
  const player={id:account.id,name:account.name,x:(n%2)*1.3,z:20+Math.floor(n/2)*1.3,
    hp:state.character.maxHp,maxHp:state.character.maxHp,power:state.character.power,armor:state.character.armor,
    kills:0,ore:0,participation:0,seq:0,active:true,left:false,lastSeen:now,joinedAt:now,
    move:{x:0,z:0},moveExpiresAt:now,facing:{x:0,z:-1},attackUntil:0,dashUntil:0,dashActiveUntil:0,healUntil:0,
  };
  room.players.push(player);emit(room,'join',player,`${player.name} joined the expedition.`,now);return player;
}
function resolve(p){
  for(const o of COLLIDERS){const dx=p.x-o.x,dz=p.z-o.z,d=Math.hypot(dx,dz),r=o.r+.28;if(d<r){if(d>.001){p.x=o.x+dx/d*r;p.z=o.z+dz/d*r;}else p.x=o.x+r;}}
  p.x=clamp(p.x,-25,25);p.z=clamp(p.z,-25,25);
}
export function advanceRoom(room, now) {
  if(!Number.isSafeInteger(now)||now<room.lastTick)throw Error('Invalid server time.');
  const start=Math.max(room.lastTick,now-500);room.lastTick=now;
  for(const p of room.players)p.active=!p.left&&now-p.lastSeen<15000;
  if(room.sealed)return;
  for(let t=start;t<now;t+=50){
    const dt=Math.min(50,now-t)/1000;
    for(const p of room.players){
      if(!p.active||p.hp<=0)continue;
      const dash=t<p.dashActiveUntil;
      if(dash||t<p.moveExpiresAt){const m=dash?p.facing:p.move;const length=Math.hypot(m.x,m.z);if(length>.001){p.x+=m.x/length*dt*(dash?16:5.5);p.z+=m.z/length*dt*(dash?16:5.5);p.facing={x:m.x/length,z:m.z/length};resolve(p);}}
    }
    for(const e of room.enemies){
      if(!e.alive)continue;
      const players=room.players.filter(p=>p.active&&p.hp>0).map(p=>({p,d:distance(e,p)})).sort((a,b)=>a.d-b.d);
      const nearest=players[0];
      if(!nearest||nearest.d>8)continue;
      const p=nearest.p,d=nearest.d;
      if(d>1.45){e.x+=(p.x-e.x)/d*dt*2.1;e.z+=(p.z-e.z)/d*dt*2.1;resolve(e);}
      if(d<1.85&&t>=e.nextAttack&&t>=p.dashActiveUntil){
        p.hp=Math.max(0,p.hp-Math.max(2,Math.round(12*100/(100+Math.max(0,p.armor)))));e.nextAttack=t+1650;
        if(p.hp===0){p.move={x:0,z:0};emit(room,'death',p,`${p.name} has fallen.`,t);}
      }
    }
  }
}
function eligibleNearby(room, target, now, range=12){return room.players.filter(p=>!p.left&&p.hp>0&&now-p.lastSeen<15000&&distance(p,target)<range);}
export function validateInput(input){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['seq','move','action'].includes(k)))throw Error('Only input sequence, movement direction and an action are accepted.');
  if(!Number.isSafeInteger(input.seq)||input.seq<1||input.seq>2147483647)throw Error('Invalid input sequence.');
  const m=input.move;
  if(!m||typeof m!=='object'||Array.isArray(m)||Object.keys(m).some(k=>!['x','z'].includes(k))||!Number.isFinite(m.x)||!Number.isFinite(m.z)||Math.abs(m.x)>1||Math.abs(m.z)>1)throw Error('Invalid movement direction.');
  if(input.action!=null&&!['attack','dash','heal','interact'].includes(input.action))throw Error('Invalid game action.');
}

export function refreshPlayer(room,playerId,now){
  const p=room.players.find(p=>p.id===playerId&&!p.left);if(!p)throw Error('You are not a member of this expedition.');
  const returning=now-p.lastSeen>=15000;
  if(returning&&!room.sealed&&p.hp>0){p.x=0;p.z=20;p.move={x:0,z:0};p.moveExpiresAt=now;p.dashActiveUntil=0;emit(room,'notice',p,'Reconnected at the sanctuary. Rejoin your party along the old road.',now);}
  p.lastSeen=now;p.active=true;return returning;
}

export function applyInput(room, playerId, input, now) {
  validateInput(input);
  const p=room.players.find(p=>p.id===playerId&&!p.left);
  if(!p)throw Error('You are not a member of this expedition.');
  if(input.seq<=p.seq)return {duplicate:true,rewards:[]};
  advanceRoom(room,now);p.seq=input.seq;const returning=refreshPlayer(room,playerId,now);
  if(returning){p.move={x:0,z:0};return {rewards:[]};}
  if(p.hp<=0||room.sealed){p.move={x:0,z:0};return {rewards:[]};}
  const length=Math.hypot(input.move.x,input.move.z);p.move=length>1?{x:input.move.x/length,z:input.move.z/length}:{...input.move};
  p.moveExpiresAt=now+600;
  if(length>.01)p.facing={x:input.move.x/length,z:input.move.z/length};
  const rewards=[];
  if(input.action==='attack'&&now>=p.attackUntil){
    p.attackUntil=now+550;emit(room,'attack',p,'Rift Cleave',now);
    for(const e of room.enemies){if(!e.alive||distance(p,e)>3.1)continue;
      e.hp=Math.max(0,e.hp-clamp(p.power,8,100));p.participation++;
      if(e.hp===0){e.alive=false;room.teamKills++;emit(room,'kill',p,'A Hollow returns to the earth.',now,{enemyId:e.id});
        for(const ally of eligibleNearby(room,e,now)){ally.kills++;rewards.push({id:`${room.code}:kill:${e.id}:${ally.id}`,accountId:ally.id,type:'kill',payload:{}});}
      }
    }
  }
  if(input.action==='dash'&&now>=p.dashUntil){p.dashUntil=now+3500;p.dashActiveUntil=now+320;emit(room,'dash',p,'Veilstep',now);}
  if(input.action==='heal'&&now>=p.healUntil&&p.hp<p.maxHp){p.healUntil=now+12000;p.hp=Math.min(p.maxHp,p.hp+p.maxHp*.38);emit(room,'heal',p,'The old roots answer.',now);}
  if(input.action==='interact'){
    const crystal=room.crystals.find(c=>!c.collected&&distance(p,c)<2.7);
    if(crystal){crystal.collected=true;room.teamOre++;p.participation++;emit(room,'gather',p,'Veil crystal gathered.',now,{crystalId:crystal.id});
      for(const ally of eligibleNearby(room,crystal,now)){ally.ore++;rewards.push({id:`${room.code}:ore:${crystal.id}:${ally.id}`,accountId:ally.id,type:'gather',payload:{resource:'ore'}});}
    }else if(distance(p,{x:0,z:-18})<4){
      if(room.teamKills<3||room.teamOre<2)emit(room,'notice',p,'The party must defeat three Hollow and gather two crystals first.',now);
      else if(p.participation===0)emit(room,'notice',p,'Contribute to the expedition before sealing the rift.',now);
      else {room.sealed=true;emit(room,'rift',p,'THE FRACTURE IS SEALED',now);
        for(const ally of eligibleNearby(room,{x:0,z:-18},now,10).filter(a=>a.participation>0)){
          rewards.push({id:`${room.code}:rift:${ally.id}`,accountId:ally.id,type:'rift',payload:{cooperative:true}});
        }
      }
    }else emit(room,'notice',p,'Move closer to a crystal or the northern rift.',now);
  }
  return {rewards};
}
export function leavePlayer(room,playerId,now){const p=room.players.find(p=>p.id===playerId);if(p){p.left=true;p.active=false;p.move={x:0,z:0};emit(room,'leave',p,`${p.name} returned to the sanctuary.`,now);}}
export function snapshot(room, now){return {code:room.code,revision:room.revision,chapter:room.chapter,theme:room.theme,serverTime:now,
  players:room.players.filter(p=>!p.left).map(({moveExpiresAt,power,armor,participation,joinedAt,...p})=>({...p,hp:Math.round(p.hp*10)/10})),
  enemies:room.enemies.map(({homeX,homeZ,nextAttack,...e})=>e),crystals:room.crystals.map(c=>({...c})),
  sealed:room.sealed,teamKills:room.teamKills,teamOre:room.teamOre,events:room.events.map(e=>({...e})),
};}
