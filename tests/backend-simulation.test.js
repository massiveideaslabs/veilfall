import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoom,addPlayer,advanceRoom,applyInput,snapshot,leavePlayer,validateInput } from '../server/simulation.js';
import { GameStore } from '../src/game-state.js';
const now=1_800_000_000_000;
function setup(n=1){const room=createRoom('ABC234',1,now),state=new GameStore(null).getState();for(let i=0;i<n;i++)addPlayer(room,{id:`p${i}`,name:`Player ${i}`},state,now);return room;}
const input=(seq,action=null,move={x:0,z:0})=>({seq,action,move});
test('server movement uses bounded server time and normalized direction; repeated input cannot teleport',()=>{
 const r=setup();applyInput(r,'p0',input(1,null,{x:1,z:1}),now);advanceRoom(r,now+250);
 assert.ok(Math.hypot(r.players[0].x,r.players[0].z-20)<=1.376);
 const p={x:r.players[0].x,z:r.players[0].z};for(let i=0;i<50;i++)applyInput(r,'p0',input(1,null,{x:1,z:0}),now+250);
 assert.equal(r.players[0].x,p.x);assert.equal(r.players[0].z,p.z);
 advanceRoom(r,now+60000);assert.equal(r.players[0].x,p.x,'disconnected movement expires');
 assert.throws(()=>validateInput({...input(2),position:{x:9,z:9}}));assert.throws(()=>validateInput(input(2,null,{x:Infinity,z:0})));
});
test('shared combat grants nearby credit once; client seq and cooldown prevent duplicate rewards',()=>{
 const r=setup(2);for(const p of r.players){p.x=1;p.z=8;}const first=applyInput(r,'p0',input(1,'attack'),now);
 assert.equal(r.teamKills,1);assert.equal(first.rewards.length,2);assert.equal(r.enemies[0].alive,false);
 assert.deepEqual(applyInput(r,'p0',input(1,'attack'),now).rewards,[]);
 assert.deepEqual(applyInput(r,'p0',input(2,'attack'),now+100).rewards,[]);
 assert.equal(r.players[1].kills,1);assert.equal(r.players[1].participation,0,'nearby credit is not actual contribution');
});
test('crystals are shared finite nodes and cannot be gathered remotely or twice',()=>{
 const r=setup(2);assert.equal(applyInput(r,'p0',input(1,'interact'),now).rewards.length,0);
 for(const p of r.players){p.x=5;p.z=5;}assert.equal(applyInput(r,'p0',input(2,'interact'),now).rewards.length,2);
 assert.equal(applyInput(r,'p1',input(1,'interact'),now).rewards.length,0);assert.equal(r.teamOre,1);
});
test('rift requires earned team objectives and contribution, excludes spectators and awards once',()=>{
 const r=setup(3);for(const p of r.players){p.x=0;p.z=-18;}r.teamKills=3;r.teamOre=2;r.players[0].participation=1;r.players[1].participation=1;
 assert.equal(applyInput(r,'p2',input(1,'interact'),now).rewards.length,0);assert.equal(r.sealed,false);
 const rewards=applyInput(r,'p0',input(1,'interact'),now).rewards;assert.equal(rewards.length,2);assert.ok(rewards.every(x=>x.type==='rift'));
 assert.equal(r.sealed,true);assert.deepEqual(applyInput(r,'p1',input(1,'interact'),now).rewards,[]);
});
test('left and dead players cannot act; room member and chapter limits enforced',()=>{
 const r=setup(4),s=new GameStore(null).getState();assert.throws(()=>addPlayer(r,{id:'p4',name:'Fifth'},s,now));
 leavePlayer(r,'p0',now);assert.throws(()=>applyInput(r,'p0',input(1,'attack'),now));addPlayer(r,{id:'p0',name:'Returned'},s,now);assert.equal(r.players.length,4);assert.equal(r.players.filter(p=>!p.left).length,4);
 r.players[1].hp=0;assert.deepEqual(applyInput(r,'p1',input(1,'attack'),now).rewards,[]);
 const newRoom=createRoom('XYZ234',2,now);assert.throws(()=>addPlayer(newRoom,{id:'p5',name:'Wrong chapter'},s,now));
});
test('snapshot hides authoritative power and participation counters and supplies server time',()=>{
 const r=setup(),out=snapshot(r,now+100);assert.equal(out.serverTime,now+100);assert.equal(out.players[0].power,undefined);assert.equal(out.players[0].participation,undefined);assert.equal(out.enemies[0].nextAttack,undefined);
});


test('defense upgrades reduce incoming damage beyond the starting armor value',()=>{
 const low=setup(),high=setup();for(const r of [low,high]){r.players[0].x=1;r.players[0].z=8;}
 low.players[0].armor=41;high.players[0].armor=90;
 advanceRoom(low,now+50);advanceRoom(high,now+50);
 assert.ok(high.players[0].hp>low.players[0].hp,'upgraded defense must prevent more damage');
 assert.ok(low.players[0].hp<low.players[0].maxHp);
});
test('stale player reactivation returns to sanctuary and cannot deliver a free attack from old position',()=>{
 const r=setup();r.players[0].x=1;r.players[0].z=8;
 const out=applyInput(r,'p0',input(1,'attack'),now+16000);
 assert.equal(out.rewards.length,0);assert.equal(r.teamKills,0);assert.equal(r.players[0].x,0);assert.equal(r.players[0].z,20);
 assert.equal(r.players[0].seq,1);assert.equal(r.players[0].active,true);
});
