import { JSON } from '../../node_modules/assemblyscript-json/assembly';
import { COLLECTION, NETWORK, TREASURY } from './generated';
@external('env','host_get_caller') declare function getCaller(p:usize,n:i32):i32;
@external('env','host_get_self_addr') declare function getSelf(p:usize,n:i32):i32;
@external('env','host_get_args_len') declare function argsLen():i32;
@external('env','host_read_args') declare function readArgs(p:usize,n:i32):i32;
@external('env','host_storage_read') declare function readStorage(k:usize,kl:i32,p:usize,n:i32):i32;
@external('env','host_storage_write') declare function writeStorage(k:usize,kl:i32,v:usize,vl:i32):void;
@external('env','host_get_attached_amount') declare function attached():i64;
@external('env','host_get_attached_symbol') declare function attachedSymbol(p:usize,n:i32):i32;
@external('env','host_get_block_time') declare function blockTime():i64;
@external('env','host_pqc_pubkey_to_address') declare function toAddress(k:usize,kl:i32,p:usize,n:i32):i32;
@external('env','host_nft_owner') declare function nftOwner(c:usize,cl:i32,id:i64,p:usize,n:i32):i32;
@external('env','host_nft_transfer') declare function nftTransfer(c:usize,cl:i32,id:i64,to:usize,tl:i32):i32;
@external('env','host_transfer') declare function transfer(to:usize,tl:i32,amount:i64):i32;
@external('env','host_emit_event') declare function emitEvent(t:usize,tl:i32,d:usize,dl:i32):void;
@external('env','host_set_return') declare function setReturn(p:usize,n:i32):void;
export function abort(message:usize,file:usize,line:u32,column:u32):void{unreachable();}
const BUFFER=new Uint8Array(16384);
const MIN_PRICE:i64=1000,MAX_PRICE:i64=1000000000000,MAX_LISTINGS:i64=100000;
const FEE_BPS:i64=0;
function fail():void{unreachable();}
function bytes(s:string):Uint8Array{return Uint8Array.wrap(String.UTF8.encode(s));}
function decode(n:i32):string{if(n<0||n>BUFFER.length)fail();return String.UTF8.decodeUnsafe(BUFFER.dataStart,n);}
function read(key:string):string{const k=bytes(key),n=readStorage(k.dataStart,k.length,BUFFER.dataStart,BUFFER.length);return n<0?'':decode(n);}
function write(key:string,value:string):void{const k=bytes(key),v=bytes(value);writeStorage(k.dataStart,k.length,v.dataStart,v.length);}
function stringField(o:JSON.Obj,k:string,max:i32=128):string{const v=o.getString(k);if(v===null){fail();return '';}const s=v.valueOf();if(s.length<1||s.length>max)fail();return s;}
function intField(o:JSON.Obj,k:string,max:i64):i64{const v=o.getInteger(k);if(v===null){fail();return 0;}const n=v.valueOf();if(n<0||n>max)fail();return n;}
function hexId(id:string):void{if(id.length!=64)fail();for(let i=0;i<64;i++){const c=id.charCodeAt(i);if(!((c>=48&&c<=57)||(c>=97&&c<=102)))fail();}}
function parse(raw:string):JSON.Obj{const v=JSON.parse(raw);if(!v.isObj)fail();return changetype<JSON.Obj>(v);}
function args():JSON.Obj{const n=argsLen();if(n<2||n>4096||readArgs(BUFFER.dataStart,n)!=n)fail();return parse(decode(n));}
function self():string{return decode(getSelf(BUFFER.dataStart,BUFFER.length));}
function caller():string{const k=decode(getCaller(BUFFER.dataStart,BUFFER.length));if(k.length!=3904)fail();return k;}
function nibble(c:i32):i32{if(c>=48&&c<=57)return c-48;if(c>=97&&c<=102)return c-87;if(c>=65&&c<=70)return c-55;fail();return 0;}
function address(key:string):string{if(key.length!=3904)fail();const k=new Uint8Array(1952);for(let i=0;i<1952;i++)k[i]=<u8>((nibble(key.charCodeAt(i*2))<<4)|nibble(key.charCodeAt(i*2+1)));const n=toAddress(k.dataStart,k.length,BUFFER.dataStart,BUFFER.length);if(n<1)fail();return decode(n);}
function owner(token:i64):string{const c=bytes(COLLECTION),n=nftOwner(c.dataStart,c.length,token,BUFFER.dataStart,BUFFER.length);return n<1?'':decode(n);}
function nonpayable():void{if(attached()!=0)fail();}
function domain(a:JSON.Obj):void{if(stringField(a,'network')!=NETWORK||stringField(a,'contract')!=self())fail();}
function idArg(a:JSON.Obj):string{const id=stringField(a,'listingId');hexId(id);return id;}
function current(token:i64):string{return read('token:'+token.toString());}
function load(id:string):JSON.Obj{const raw=read('listing:'+id);if(raw.length==0)fail();return parse(raw);}
function count(key:string):i64{const s=read(key);return s.length?I64.parseInt(s):0;}
function save(o:JSON.Obj):void{write('listing:'+stringField(o,'listingId'),o.stringify());}
function finish(o:JSON.Obj,topic:string=''):void{if(topic.length)o.set('operation',topic=='reserved'?'reserve':topic=='activated'?'activate':topic=='sold'?'buy':'cancel');const d=bytes(o.stringify());setReturn(d.dataStart,d.length);if(topic.length){const t=bytes(topic);emitEvent(t.dataStart,t.length,d.dataStart,d.length);}}
function sendNFT(token:i64,to:string):void{const c=bytes(COLLECTION),t=bytes(to);if(nftTransfer(c.dataStart,c.length,token,t.dataStart,t.length)!=0)fail();}
function pay(to:string,amount:i64):void{if(amount<=0)fail();const t=bytes(to);if(transfer(t.dataStart,t.length,amount)!=0)fail();}
function pageRow(o:JSON.Obj):JSON.Obj{const row=new JSON.Obj();const strings=['listingId','collection','seller','status','buyer','network'];for(let i=0;i<strings.length;i++){const v=o.getString(strings[i]);if(v!==null)row.set(strings[i],v.valueOf());}const ints=['tokenId','price','fee','sellerProceeds','createdAt','soldAt'];for(let i=0;i<ints.length;i++)row.set(ints[i],intField(o,ints[i],9007199254740991));return decorate(row);}
function decorate(o:JSON.Obj):JSON.Obj{const token=intField(o,'tokenId',9007199254740991),status=stringField(o,'status');o.set('exists',true);o.set('escrowed',current(token)==stringField(o,'listingId')&&owner(token)==self());o.set('active',status=='active');return o;}
// Reserve before depositing: a contract cannot discover an unsolicited NFT's depositor.
export function reserve_listing():void{
 nonpayable();const a=args();domain(a);const id=idArg(a),key=caller(),seller=address(key),token=intField(a,'tokenId',9007199254740991),price=intField(a,'price',MAX_PRICE);
 if(token<1||price<MIN_PRICE)fail();
 const existing=read('listing:'+id);
 if(existing.length){const old=parse(existing);if(stringField(old,'sellerKey',3904)!=key||intField(old,'tokenId',9007199254740991)!=token||intField(old,'price',MAX_PRICE)!=price)fail();finish(decorate(old));return;}
 if(owner(token)!=seller)fail();
 const prev=current(token);if(prev.length){const old=load(prev),s=stringField(old,'status');if(s=='active')fail();if(s=='reserved'){old.set('status','superseded');save(old);}}
 const index=count('count');if(index>=MAX_LISTINGS)fail();
 const fee:i64=0;
 const o=new JSON.Obj();o.set('listingId',id);o.set('tokenId',token);o.set('collection',COLLECTION);o.set('seller',seller);o.set('sellerKey',key);o.set('price',price);o.set('fee',fee);o.set('sellerProceeds',price-fee);o.set('status','reserved');o.set('buyer','');o.set('createdAt',blockTime());o.set('soldAt',0);o.set('network',NETWORK);
 save(o);write('token:'+token.toString(),id);write('index:'+index.toString(),id);write('count',(index+1).toString());finish(decorate(o),'reserved');
}
export function activate_listing():void{
 nonpayable();const a=args();domain(a);const id=idArg(a),o=load(id),token=intField(o,'tokenId',9007199254740991),s=stringField(o,'status');
 if(stringField(o,'sellerKey',3904)!=caller()||current(token)!=id||owner(token)!=self()||(s!='reserved'&&s!='active'))fail();
 if(s=='reserved'){o.set('status','active');save(o);}finish(decorate(o),'activated');
}
export function buy():void{
 const a=args();domain(a);const id=idArg(a),o=load(id),token=intField(o,'tokenId',9007199254740991),price=intField(o,'price',MAX_PRICE),key=caller(),buyer=address(key);
 if(stringField(o,'status')!='active'||current(token)!=id||owner(token)!=self()||stringField(o,'sellerKey',3904)==key||buyer==stringField(o,'seller'))fail();
 if(attached()!=price||decode(attachedSymbol(BUFFER.dataStart,BUFFER.length))!='XRGE')fail();
 // No external contract callbacks. All NFT, balance, storage and event effects commit atomically.
 const fee=intField(o,'fee',MAX_PRICE),proceeds=intField(o,'sellerProceeds',MAX_PRICE);if(fee+proceeds!=price)fail();
 o.set('status','sold');o.set('buyer',buyer);o.set('soldAt',blockTime());save(o);
 sendNFT(token,buyer);pay(stringField(o,'seller'),proceeds);
 write('sales',(count('sales')+1).toString());write('volume',(count('volume')+price).toString());write('fees',(count('fees')+fee).toString());finish(decorate(o),'sold');
}
export function cancel_listing():void{
 nonpayable();const a=args();domain(a);const id=idArg(a),o=load(id),token=intField(o,'tokenId',9007199254740991),s=stringField(o,'status');
 if(stringField(o,'sellerKey',3904)!=caller()||(s!='reserved'&&s!='active'&&s!='cancelled'&&s!='superseded'))fail();
 // Keep the pointer after cancellation so a late deposit can be recovered by this seller.
 // An old listing may never recover custody reserved for a newer listing.
 if(current(token)==id&&owner(token)==self())sendNFT(token,stringField(o,'seller'));
 if(s!='superseded'){o.set('status','cancelled');save(o);}finish(decorate(o),'cancelled');
}
export function listing():void{nonpayable();const id=idArg(args()),raw=read('listing:'+id);if(!raw.length){const o=new JSON.Obj();o.set('listingId',id);o.set('exists',false);finish(o);return;}finish(decorate(parse(raw)));}
export function token_listing():void{nonpayable();const token=intField(args(),'tokenId',9007199254740991),id=current(token);if(!id.length){const o=new JSON.Obj();o.set('exists',false);o.set('tokenId',token);finish(o);return;}finish(decorate(load(id)));}
export function listing_page():void{
 nonpayable();const a=args(),cursor=intField(a,'cursor',MAX_LISTINGS),limit=intField(a,'limit',20),total=count('count');if(limit<1)fail();
 const rows=new JSON.Arr();let i=cursor;for(;i<total&&i<cursor+limit;i++){const id=read('index:'+i.toString());if(id.length)rows.push(pageRow(load(id)));}
 const o=new JSON.Obj();o.set('listings',rows);o.set('total',total);if(i<total)o.set('nextCursor',i);else o.set('nextCursor',new JSON.Null());finish(o);
}
export function info():void{nonpayable();const o=new JSON.Obj();o.set('game','Veilfall');o.set('schema',1);o.set('network',NETWORK);o.set('collection',COLLECTION);o.set('treasury',TREASURY);o.set('feeBps',FEE_BPS);o.set('feeRounding','ceil');o.set('minPrice',MIN_PRICE);o.set('maxPrice',MAX_PRICE);o.set('maxListings',MAX_LISTINGS);o.set('totalListings',count('count'));o.set('sales',count('sales'));o.set('completedSales',count('sales'));o.set('volume',count('volume').toString());o.set('totalVolumeQuanta',count('volume').toString());o.set('fees',count('fees').toString());o.set('totalFeeQuanta',count('fees').toString());finish(o);}
