import { JSON } from '../../node_modules/assemblyscript-json/assembly';
import { ISSUER_KEY, NETWORK } from './generated';

@external('env', 'host_get_caller') declare function getCaller(out: usize, cap: i32): i32;
@external('env', 'host_get_self_addr') declare function getSelf(out: usize, cap: i32): i32;
@external('env', 'host_get_args_len') declare function argsLen(): i32;
@external('env', 'host_read_args') declare function readArgs(out: usize, cap: i32): i32;
@external('env', 'host_storage_read') declare function readStorage(k: usize, kl: i32, out: usize, cap: i32): i32;
@external('env', 'host_storage_write') declare function writeStorage(k: usize, kl: i32, v: usize, vl: i32): void;
@external('env', 'host_get_attached_amount') declare function attachedAmount(): i64;
@external('env', 'host_nft_create_collection') declare function createCollection(sym: usize, sl: i32, name: usize, nl: i32, max: i64, out: usize, cap: i32): i32;
@external('env', 'host_nft_mint') declare function mintNft(col: usize, cl: i32, owner: usize, ol: i32, name: usize, nl: i32, meta: usize, ml: i32): i64;
@external('env', 'host_nft_owner') declare function nftOwner(col: usize, cl: i32, token: i64, out: usize, cap: i32): i32;
@external('env', 'host_emit_event') declare function emitEvent(topic: usize, tl: i32, data: usize, dl: i32): void;
@external('env', 'host_set_return') declare function setReturn(data: usize, length: i32): void;

// Override the AssemblyScript runtime abort so the node sees a trap, never an unsupported import.
export function abort(message: usize, file: usize, line: u32, column: u32): void { unreachable(); }
const BUFFER = new Uint8Array(8192);
function fail(): void { unreachable(); }
function bytes(s: string): Uint8Array { return Uint8Array.wrap(String.UTF8.encode(s)); }
function decode(n: i32): string { if (n < 0 || n > BUFFER.length) fail(); return String.UTF8.decodeUnsafe(BUFFER.dataStart, n); }
function caller(): string { return decode(getCaller(BUFFER.dataStart, BUFFER.length)); }
function self(): string { return decode(getSelf(BUFFER.dataStart, BUFFER.length)); }
function read(key: string): string {
  const k = bytes(key); const n = readStorage(k.dataStart, k.length, BUFFER.dataStart, BUFFER.length);
  return n < 0 ? '' : decode(n);
}
function write(key: string, value: string): void { const k = bytes(key), v = bytes(value); writeStorage(k.dataStart, k.length, v.dataStart, v.length); }
function reply(value: JSON.Obj, topic: string = ''): void {
  const data = bytes(value.stringify()); setReturn(data.dataStart, data.length);
  if (topic.length > 0) { const t = bytes(topic); emitEvent(t.dataStart, t.length, data.dataStart, data.length); }
}
function parsed(): JSON.Obj {
  const len = argsLen(); if (len < 2 || len > 4096) fail();
  if (readArgs(BUFFER.dataStart, len) != len) fail();
  const val = JSON.parse(decode(len)); if (!val.isObj) fail(); return changetype<JSON.Obj>(val);
}
function stringField(obj: JSON.Obj, key: string, max: i32 = 128): string {
  const val = obj.getString(key); if (val === null) { fail(); return ''; }
  const s = val.valueOf(); if (s.length == 0 || s.length > max) fail(); return s;
}
function integerField(obj: JSON.Obj, key: string, max: i64): i64 {
  const val = obj.getInteger(key); if (val === null) { fail(); return 0; }
  const n = val.valueOf(); if (n < 0 || n > max) fail(); return n;
}
function hex64(s: string): void { if (s.length != 64) fail(); for (let i=0; i<64; i++) { const c=s.charCodeAt(i); if (!((c>=48&&c<=57)||(c>=97&&c<=102))) fail(); } }
function nonpayable(): void { if (attachedAmount() != 0) fail(); }
function authorized(args: JSON.Obj): void {
  nonpayable(); if (ISSUER_KEY.length != 3904 || caller() != ISSUER_KEY) fail();
  if (stringField(args,'network') != NETWORK || stringField(args,'contract') != self()) fail();
}
function ownerField(args: JSON.Obj): string {
  const owner=stringField(args,'owner',90); if (!owner.startsWith('rouge1') || owner.length<45) fail();
  for (let i=0;i<owner.length;i++) { const c=owner.charCodeAt(i); if (!((c>=48&&c<=57)||(c>=97&&c<=122))) fail(); }
  return owner;
}
function collection(): string { return 'col:'+self().substring(0,16)+':VFR'; }
function updateCharacter(args: JSON.Obj, owner: string): void {
  const sequence=integerField(args,'sequence',9007199254740991), level=integerField(args,'level',60), chapter=integerField(args,'chapter',100000);
  const stateHash=stringField(args,'character_hash');hex64(stateHash);
  if (level<12 || chapter<1) fail();
  const previous=read('character:'+owner);
  if (previous.length>0) { const obj=changetype<JSON.Obj>(JSON.parse(previous)); if (integerField(obj,'sequence',9007199254740991)>=sequence) return; }
  const out=new JSON.Obj();out.set('owner',owner);out.set('sequence',sequence);out.set('level',level);out.set('chapter',chapter);out.set('stateHash',stateHash);out.set('network',NETWORK);
  write('character:'+owner,out.stringify());
}
export function setup(): void {
  const args=parsed();authorized(args);
  if (read('ready')=='1') { const out=new JSON.Obj();out.set('collection',collection());out.set('ready',true);reply(out);return; }
  const sym=bytes('VFR'),name=bytes('Veilfall Earned Relics — Testnet');
  const n=createCollection(sym.dataStart,sym.length,name.dataStart,name.length,1000000,BUFFER.dataStart,BUFFER.length);
  if (n<=0 || decode(n)!=collection()) fail();
  write('ready','1');const out=new JSON.Obj();out.set('collection',collection());out.set('ready',true);reply(out,'ready');
}
export function mint_item(): void {
  const args=parsed();authorized(args);if(read('ready')!='1')fail();
  const id=stringField(args,'reward_id');hex64(id);
  const owner=ownerField(args), template=stringField(args,'template'), receiptHash=stringField(args,'receipt_hash');hex64(receiptHash);
  let name='',power:i64=0,armor:i64=0;
  if(template=='riftblade'){name='Riftforged Edge';power=36;}
  else if(template=='hollow-mail'){name='Hollowguard Mail';armor=36;}
  else if(template=='moon-sigil'){name='Moonlit Signet';power=10;armor=8;}
  else fail();
  const existing=read('reward:'+id);
  if(existing.length>0){const old=changetype<JSON.Obj>(JSON.parse(existing));if(stringField(old,'owner')!=owner||stringField(old,'template')!=template||stringField(old,'receiptHash')!=receiptHash)fail();reply(old);return;}
  const meta=new JSON.Obj();meta.set('game','Veilfall');meta.set('realm','testnet');meta.set('template',template);meta.set('power',power);meta.set('armor',armor);meta.set('rewardId',id);meta.set('receiptHash',receiptHash);
  const c=bytes(collection()),o=bytes(owner),n=bytes(name),m=bytes(meta.stringify());
  const token=mintNft(c.dataStart,c.length,o.dataStart,o.length,n.dataStart,n.length,m.dataStart,m.length);if(token<=0)fail();
  const out=new JSON.Obj();out.set('rewardId',id);out.set('owner',owner);out.set('template',template);out.set('receiptHash',receiptHash);out.set('tokenId',token);out.set('collection',collection());out.set('network',NETWORK);
  write('reward:'+id,out.stringify());updateCharacter(args,owner);reply(out,'item_minted');
}
export function checkpoint(): void {
  const args=parsed();authorized(args);const owner=ownerField(args),id=stringField(args,'reward_id');hex64(id);
  const prior=read('checkpoint:'+id);if(prior.length>0){const old=changetype<JSON.Obj>(JSON.parse(prior));if(stringField(old,'owner')!=owner||stringField(old,'stateHash')!=stringField(args,'character_hash')||integerField(old,'sequence',9007199254740991)!=integerField(args,'sequence',9007199254740991))fail();reply(old);return;}
  updateCharacter(args,owner);
  const out=new JSON.Obj();out.set('rewardId',id);out.set('owner',owner);out.set('stateHash',stringField(args,'character_hash'));out.set('sequence',integerField(args,'sequence',9007199254740991));out.set('network',NETWORK);
  write('checkpoint:'+id,out.stringify());reply(out,'character_recorded');
}
export function reward(): void { nonpayable();const args=parsed(),id=stringField(args,'reward_id');hex64(id);const raw=read('reward:'+id);const out=raw.length?changetype<JSON.Obj>(JSON.parse(raw)):new JSON.Obj();out.set('exists',raw.length>0);reply(out); }
export function checkpoint_receipt(): void { nonpayable();const args=parsed(),id=stringField(args,'reward_id');hex64(id);const raw=read('checkpoint:'+id);const out=raw.length?changetype<JSON.Obj>(JSON.parse(raw)):new JSON.Obj();out.set('exists',raw.length>0);reply(out); }
export function character(): void { nonpayable();const args=parsed(),owner=ownerField(args),raw=read('character:'+owner);const out=raw.length?changetype<JSON.Obj>(JSON.parse(raw)):new JSON.Obj();out.set('exists',raw.length>0);reply(out); }
export function info(): void { nonpayable();const out=new JSON.Obj();out.set('game','Veilfall');out.set('network',NETWORK);out.set('collection',collection());out.set('ready',read('ready')=='1');out.set('schema',1);reply(out); }
