/** Player marketplace: wallet-held keys, reviewed testnet intents, operator-node reconciliation. */
const TESTNET = 'rougechain-devnet-1';
const QUANTA = 1_000_000_000n;
const MAX_SAFE_QUANTA = BigInt(Number.MAX_SAFE_INTEGER);
const PUBLIC_KEY = /^[a-f0-9]{3904}$/;
const HEX_ID = /^[a-f0-9]{64}$/;
const METHODS = { reserve: 'reserve_listing', activate: 'activate_listing', buy: 'buy', cancel: 'cancel_listing' };
const NAMES = { riftblade: 'Riftforged Edge', 'hollow-mail': 'Hollowguard Mail', 'moon-sigil': 'Moonlit Signet' };
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const short = value => value ? `${String(value).slice(0,10)}…${String(value).slice(-7)}` : 'Not linked';
const stable = value => value === null || typeof value !== 'object' ? JSON.stringify(value) : Array.isArray(value) ? `[${value.map(stable).join(',')}]` : `{${Object.keys(value).sort().map(k=>`${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
const tokenOf = item => Number(item?.tokenId ?? item?.token_id);
const idOf = listing => listing?.listingId ?? listing?.listing_id ?? listing?.id;
const priceOf = listing => String(listing?.priceQuanta ?? listing?.price_quanta ?? listing?.price ?? '0');
const statusOf = listing => String(listing?.status || '').toLowerCase();
const itemName = item => item?.name || NAMES[item?.template || item?.templateId] || `Veilfall relic #${tokenOf(item)}`;
const symbol = item => (item?.template || item?.templateId) === 'hollow-mail' ? '◈' : (item?.template || item?.templateId) === 'moon-sigil' ? '✧' : '⟡';

export function parseXrgePrice(value) {
  const text = String(value).trim();
  if (!/^\d{1,7}(?:\.\d{1,9})?$/.test(text)) throw Error('Enter a positive XRGE price with at most nine decimal places.');
  const [whole, fraction=''] = text.split('.');
  const amount = BigInt(whole)*QUANTA + BigInt(fraction.padEnd(9,'0'));
  if (amount < 1000n || amount > 1_000_000_000_000n) throw Error('Use a price between 0.000001 and 1,000 test XRGE.');
  return amount.toString();
}
export function formatQuanta(value) {
  try {
    if (typeof value === 'number' && !Number.isSafeInteger(value)) return 'Unavailable';
    const amount=BigInt(value), fraction=(amount%QUANTA).toString().padStart(9,'0').replace(/0+$/,'');
    if(amount<0n)return 'Unavailable';
    return `${(amount/QUANTA).toLocaleString('en-US')}${fraction?'.'+fraction:''}`;
  } catch { return 'Unavailable'; }
}
export function calculateTradeAmounts(value, feeBps=0) {
  const price=BigInt(value), bps=BigInt(feeBps);
  if(price<=0n||price>MAX_SAFE_QUANTA||bps!==0n)throw Error('Unexpected marketplace price or fee.');
  return {priceQuanta:price.toString(),feeQuanta:'0',sellerProceedsQuanta:price.toString()};
}
export function transactionForIntent(intent) {
  const request=intent?.request;
  if(!request||!['contract','nft_transfer'].includes(request.kind))throw Error('Unsupported transaction intent.');
  const {kind,...fields}=request;
  return {type:kind==='contract'?'contract_call':'nft_transfer',...fields};
}
export function validateMarketIntent(intent, selected, config) {
  if(selected.operation!=='cancel'&&config.tradingEnabled!==true)throw Error('Escrow trading is paused until the RougeChain ownership fix is verified. Import and cancellation remain available.');
  if(!intent||typeof intent.id!=='string'||intent.operation!==selected.operation)throw Error('The prepared action does not match your selection.');
  if(!Number.isFinite(intent.expiresAt)||intent.expiresAt<=Date.now())throw Error('This transaction review expired. Prepare it again.');
  const request=intent.request, p=transactionForIntent(intent);
  if(p.type!==(request.kind==='contract'?'contract_call':'nft_transfer'))throw Error('Unexpected transaction type.');
  if(config.feeBps!==undefined&&config.feeBps!==0)throw Error('The marketplace fee policy changed.');
  if(config.chainId!==TESTNET||p.chainId!==TESTNET||!PUBLIC_KEY.test(p.from||''))throw Error('Only this linked wallet on RougeChain testnet can sign.');
  if(!Number.isSafeInteger(p.timestamp)||Date.now()-p.timestamp>240000||p.timestamp>Date.now()+30000||typeof p.nonce!=='string'||p.nonce.length<8)throw Error('The transaction is missing its bounded authorization.');
  if(selected.listingId&&intent.listingId!==selected.listingId)throw Error('The prepared listing changed.');
  if(selected.operation==='deposit'){
    const keys=['type','chainId','from','timestamp','nonce','collectionId','tokenId','to','fee'];
    if(Object.keys(p).some(k=>!keys.includes(k))||request.kind!=='nft_transfer'||p.to!==config.contractAddress||p.collectionId!==config.collection||!Number.isSafeInteger(p.tokenId)||p.tokenId<=0||p.tokenId!==selected.tokenId||p.fee!==1)throw Error('The NFT deposit does not match the reviewed relic and escrow.');
  }else{
    const keys=['type','chainId','from','timestamp','nonce','contractAddr','method','args','gasLimit','attach'];
    if(Object.keys(p).some(k=>!keys.includes(k))||request.kind!=='contract'||p.contractAddr!==config.contractAddress||p.method!==METHODS[selected.operation]||!Number.isSafeInteger(p.gasLimit)||p.gasLimit<=0||p.gasLimit>3_000_000)throw Error('The contract call is outside the reviewed marketplace action.');
    if(!p.args||p.args.network!==TESTNET||p.args.contract!==config.contractAddress||p.args.listingId!==intent.listingId||!HEX_ID.test(intent.listingId||''))throw Error('The contract action has an unexpected listing or domain.');
    const allowedArgs=selected.operation==='reserve'?['network','contract','listingId','tokenId','price']:['network','contract','listingId'];
    if(Object.keys(p.args).some(k=>!allowedArgs.includes(k)))throw Error('The marketplace call contains unexpected arguments.');
    if(selected.operation==='reserve'&&(Number(p.args.tokenId)!==selected.tokenId||String(p.args.price)!==selected.priceQuanta))throw Error('The listing item or asking price changed.');
    if(selected.operation==='buy'){
      if(!p.attach||p.attach.symbol!=='XRGE'||Object.keys(p.attach).some(k=>!['symbol','amount'].includes(k))||!Number.isSafeInteger(p.attach.amount)||String(p.attach.amount)!==selected.priceQuanta)throw Error('The purchase amount changed. Review the listing again.');
    }else if(p.attach!==undefined)throw Error('This action must not attach a payment.');
  }
  if(selected.priceQuanta&&String(intent.review?.priceQuanta)!==selected.priceQuanta)throw Error('The displayed asking price changed.');
  if(intent.review?.priceQuanta){
    const expected=calculateTradeAmounts(intent.review.priceQuanta);
    if(String(intent.review.feeQuanta)!==expected.feeQuanta||String(intent.review.sellerProceedsQuanta)!==expected.sellerProceedsQuanta)throw Error('The fee calculation does not match the marketplace rules.');
  }
  const networkFee=request.kind==='contract'?p.gasLimit/1_000_000:1;
  if(Number(intent.review?.networkFeeMaxXrge)!==networkFee)throw Error('The displayed network fee does not match the transaction.');
  return p;
}
export function validateWalletResponse(response, expected) {
  const publicKey=response?.publicKey||response?.public_key;
  if(publicKey!==expected.from||!/^[a-f0-9]{6618}$/.test(response?.signature||''))throw Error('The wallet returned a different signer or invalid signature format.');
  let payload=response.payload;
  if(response.signedPayload!==undefined){
    if(typeof response.signedPayload!=='string'||response.signedPayload.length>20000)throw Error('The wallet returned invalid signed bytes.');
    const parsed=JSON.parse(response.signedPayload);
    if(payload&&stable(parsed)!==stable(payload))throw Error('Wallet payload and signed bytes disagree.');
    payload=parsed;
  }
  if(stable(payload)!==stable(expected))throw Error('The wallet changed the reviewed transaction. Nothing was submitted.');
  const envelope={payload,signature:response.signature,public_key:publicKey};
  if(response.signedPayload!==undefined)envelope.payload_bytes_hex=Array.from(new TextEncoder().encode(response.signedPayload),b=>b.toString(16).padStart(2,'0')).join('');
  return envelope;
}

/** Root owns navigation and wallet linking; this component owns only its mounted subtree. */
export function mountMarketplace(container,{store,onWalletConnect=()=>{},onAccountChange=()=>{}}={}) {
  let data=null,listings=[],cursor=null,section='browse',notice='',failure=false,busy=false,disposed=false,review=null,sequence=0;
  const request=(path,body)=>store.request(path,body===undefined?{}:{method:'POST',body});
  const button=(action,text,attrs='',primary=false)=>`<button class="${primary?'primary-button':'secondary-button'}" data-mkt="${action}" ${busy||(['reserve','deposit','activate','buy'].includes(action)&&data?.tradingEnabled!==true)?'disabled':''} ${attrs}>${text}</button>`;
  const message=(text,error=false)=>{notice=text;failure=error;render();};
  const empty=(heading,copy)=>`<div class="p2p-empty"><span aria-hidden="true">✧</span><h3>${esc(heading)}</h3><p>${esc(copy)}</p></div>`;
  function listingCard(l,personal=false){
    const state=statusOf(l),id=idOf(l),isMine=l.seller===data?.wallet?.address||l.sellerAddress===data?.wallet?.address;
    const attrs=`data-listing="${esc(id)}" data-token="${tokenOf(l)}"`;
    let controls='';
    if(personal||isMine){
      if(state==='reserved'&&!l.escrowed)controls=button('deposit','Review escrow deposit',attrs,true);
      if(state==='reserved'&&l.escrowed)controls=button('activate','Open listing',attrs,true);
      if(state==='deposited'||state==='funded')controls=button('activate','Open listing',attrs,true);
      if(['reserved','deposited','funded','active','listed'].includes(state))controls+=button('cancel','Review cancellation',attrs);
      if(state==='sold')controls='<span class="p2p-settled">Sale settled on testnet</span>';
      if(state==='cancelled'||state==='canceled')controls=l.escrowed?button('cancel','Recover deposited relic',attrs,true):'<span class="p2p-muted">Listing cancelled</span>';
    }else if(['active','listed'].includes(state)&&l.escrowed&&l.active)controls=button('buy','Review purchase',attrs,true);
    else controls='<span class="p2p-muted">Not available to buy</span>';
    return `<article class="p2p-card"><div class="p2p-relic-art"><span aria-hidden="true">${symbol(l)}</span><small>${esc(state==='cancelled'&&l.escrowed?'Late deposit in escrow':state||'unknown')}</small></div><div class="p2p-card-body"><span class="p2p-overline">VERIFIED VEILFALL RELIC · #${tokenOf(l)}</span><h3>${esc(itemName(l))}</h3><p>Seller <code title="${esc(l.sellerAddress||l.seller)}">${esc(short(l.sellerAddress||l.seller))}</code></p><div class="p2p-asking"><strong>${formatQuanta(priceOf(l))}</strong><span>test XRGE</span></div><p class="p2p-muted">No marketplace fee · Wallet network fee applies</p><div class="p2p-card-actions">${controls}</div><small class="p2p-id" title="${esc(id)}">Listing ${esc(short(id))}</small></div></article>`;
  }
  function holdingsView(){
    const holdings=data.holdings||[];
    return `<div class="p2p-import-panel"><div><span class="p2p-overline">BRING YOUR RELIC HOME</span><h3>Received an item in your wallet?</h3><p>Import its Veilfall token number. The server verifies its collection, origin and current owner before adding usable equipment.</p></div><form data-mkt-form="import"><label for="p2p-token-id">Token number</label><div class="p2p-inline"><input id="p2p-token-id" name="tokenId" inputmode="numeric" pattern="[0-9]+" placeholder="e.g. 12" required ${busy?'disabled':''}/><button class="primary-button" ${busy?'disabled':''}>Verify & import</button></div></form></div><div class="p2p-section-head"><h2>Your wallet relics</h2>${button('reconcile','Recheck ownership')}</div>${holdings.length?`<div class="p2p-grid">${holdings.map(h=>`<article class="p2p-card"><div class="p2p-relic-art"><span aria-hidden="true">${symbol(h)}</span><small>${esc(h.status||'Wallet relic')}</small></div><div class="p2p-card-body"><span class="p2p-overline">VEILFALL RELIC · #${tokenOf(h)}</span><h3>${esc(itemName(h))}</h3><p>${h.imported||h.itemId?'Available in your character inventory.':'Verify ownership to add this relic to your character.'}</p>${button('import','Verify & import',`data-token="${tokenOf(h)}"`)}<form data-mkt-form="reserve" data-token="${tokenOf(h)}"><label for="p2p-price-${tokenOf(h)}">Asking price · test XRGE</label><input id="p2p-price-${tokenOf(h)}" name="price" inputmode="decimal" autocomplete="off" placeholder="e.g. 5" required ${busy||data.tradingEnabled!==true?'disabled':''}/><button class="primary-button full" ${busy||!data.configured||data.tradingEnabled!==true?'disabled':''}>Review listing</button></form></div></article>`).join('')}</div>`:empty('Your collection starts here.','Craft a relic and record it on testnet, or import one transferred to your linked wallet.')}<div class="p2p-section-head"><h2>Your listings</h2></div>${(data.myListings||[]).length?`<div class="p2p-grid">${data.myListings.map(l=>listingCard(l,true)).join('')}</div>`:empty('Nothing listed yet.','Listing takes three wallet-approved steps: reserve, deposit, and open. You can resume from this page.')}`;
  }
  function activityView(){
    const intents=data.intents||[];
    return `<div class="p2p-section-head"><h2>Wallet activity</h2><span class="p2p-muted">Pending is not settled</span></div>${intents.length?`<div class="p2p-activity">${intents.map(i=>`<article><div><span class="p2p-overline">${esc(i.operation)}</span><h3>${esc(i.status)}</h3><p>${esc(i.lastError||i.last_error||i.error||'Every submitted transaction is checked against the operator-controlled testnet.')}</p>${i.txId||i.tx_id?`<code>${esc(i.txId||i.tx_id)}</code>`:''}</div><div>${button('settle','Check settlement',`data-intent="${esc(i.id)}"`)}${i.operation==='reserve'&&i.status==='confirmed'?button('lookup','Resume listing',`data-listing="${esc(i.listingId)}"`):''}</div></article>`).join('')}</div>`:empty('No marketplace activity yet.','Your signed listings, purchases and cancellations will appear here.')}<form class="p2p-lookup" data-mkt-form="lookup"><label for="p2p-listing-id">Recover a listing by its ID</label><div class="p2p-inline"><input id="p2p-listing-id" name="listingId" autocomplete="off" placeholder="64-character listing ID" required/><button class="secondary-button" ${busy?'disabled':''}>Find listing</button></div></form>`;
  }
  function tradingNotice(){
    if(data?.tradingEnabled===true)return '';
    return `<aside class="p2p-trading-pause" role="status"><strong>Escrow trading paused — node ownership compatibility fix required</strong><p>${esc(data?.tradingDisabledReason||data?.tradeBlockReason||'New listings, deposits and purchases are disabled until the RougeChain node fix is verified.')} Importing verified relics, cancellation and recovery remain available.</p><a href="/ROUGECHAIN-NFT-BLOCKER.md" target="_blank" rel="noopener">Read the developer handoff</a></aside>`;
  }
  function economyMetrics(){
    const metrics=data?.info||data?.economy||{};
    const count=Number(metrics.completedSales);
    if(!Number.isSafeInteger(count)||count<0||metrics.totalVolumeQuanta===undefined||metrics.totalFeeQuanta===undefined)return '';
    return `<div class="p2p-ledger"><div><span>Settled sales</span><strong>${count.toLocaleString()}</strong></div><div><span>Buyer-funded trade volume</span><strong>${formatQuanta(metrics.totalVolumeQuanta)} <small>test XRGE</small></strong></div><p>Cumulative records from this escrow contract, including test activity. The marketplace takes no fee; participants pay their own network fees. These are testnet accounting totals, not cash revenue.</p></div>`;
  }
  function render(){
    if(disposed)return;
    const wallet=data?.wallet?.address;
    const available=listings.filter(l=>statusOf(l)==='active'&&l.active&&l.escrowed);
    container.innerHTML=`<section class="p2p"><header class="p2p-header"><div><p class="p2p-overline">THE EVERGREEN EXCHANGE</p><h1>Crafted by you.<br>Carried by another.</h1><p>Trade earned relics with other Riftwardens. Sellers receive the full price, with an on-chain record for every sale.</p></div><div class="p2p-wallet"><span class="p2p-testnet">ROUGECHAIN TESTNET</span><strong>No cash value</strong><code title="${esc(wallet)}">${esc(short(wallet))}</code>${wallet?button('refresh','Refresh exchange'):button('wallet','Link your wallet','',true)}</div></header>${notice?`<div class="p2p-notice ${failure?'p2p-error':''}" role="${failure?'alert':'status'}">${esc(notice)}</div>`:''}${!data?`<div class="p2p-empty"><h2>${failure?'The exchange is unavailable.':'Opening the exchange…'}</h2><p>${failure?'Your wallet and inventory have not been changed.':'Checking listings and your linked wallet.'}</p>${failure?button('refresh','Try again'):''}</div>`:`${tradingNotice()}<div class="p2p-policy"><div><b>100%</b><span>Seller proceeds</span></div><div><b>0%</b><span>Marketplace fee</span></div><div><b>0</b><span>Automatic token emissions</span></div><p>Sellers pay for three separate transactions: reserve, deposit and open. Participants pay their own network fees. Testnet tokens have no promised value.</p></div>${economyMetrics()}${!data.configured?'<div class="p2p-notice">Escrow trading is awaiting a verified deployment. Wallet importing remains separate.</div>':''}<div class="p2p-tabs" role="tablist" aria-label="Player marketplace"><button role="tab" aria-selected="${section==='browse'}" data-mkt="tab" data-tab="browse">Browse relics</button><button role="tab" aria-selected="${section==='holdings'}" data-mkt="tab" data-tab="holdings">Your relics & listings</button><button role="tab" aria-selected="${section==='activity'}" data-mkt="tab" data-tab="activity">Activity & recovery</button></div>${!wallet?'<div class="p2p-notice">Browse freely. Link a RougeChain wallet to import, list or purchase relics.</div>':''}<div class="p2p-tab-content">${section==='browse'?`<div class="p2p-section-head"><h2>Relics seeking a new story</h2><span class="p2p-muted">Verified escrow listings</span></div>${available.length?`<div class="p2p-grid">${available.map(l=>listingCard(l)).join('')}</div>`:empty('The first trade begins with a maker.',data.tradingEnabled===true?'No active relics are listed. Craft, record and list an item to open the market.':'No active relics are listed. Importing remains available while new trades are paused.')}${cursor!==null?button('more','Load more relics'):''}`:section==='holdings'?holdingsView():activityView()}</div><aside class="p2p-economy-note"><span aria-hidden="true">◇</span><div><h3>A market funded by demand</h3><p>Buyers pay sellers from existing wallet balances. There is no guaranteed buyer, yield, or conversion from game gold. Crafting consumes resources; the marketplace charges no platform fee; wallet network fees still apply.</p><a href="/ECONOMY.md" target="_blank" rel="noopener">Read the economy rules</a></div></aside>`}</section>`;
  }
  async function refresh({append=false}={}){
    const ticket=++sequence;
    try{
      const [statusResult,pageResult]=await Promise.allSettled([request('/api/market/status'),request(`/api/market/listings${append&&cursor!==null?'?cursor='+encodeURIComponent(cursor):''}`)]);
      if(disposed||ticket!==sequence)return;
      if(statusResult.status!=='fulfilled')throw statusResult.reason;
      data=statusResult.value;
      if(pageResult.status==='fulfilled'){const page=pageResult.value;listings=append?[...listings,...(page.listings||[])]:page.listings||[];cursor=page.nextCursor??null;}
      else{listings=[];cursor=null;if(data.configured){notice=pageResult.reason?.message||'Listings are temporarily unavailable. Refresh before trading.';failure=true;}}
      render();
    }catch(e){if(!disposed&&ticket===sequence)message(e.message||'The exchange could not be reached.',true);}
  }
  async function prepare(selected){
    if(!data?.wallet)throw Error('Link your RougeChain wallet before preparing a trade.');
    if(!data.configured)throw Error('The escrow deployment is unavailable.');
    if(selected.operation!=='cancel'&&data.tradingEnabled!==true)throw Error('Escrow trading is paused until the RougeChain ownership fix is verified.');
    const body=selected.operation==='reserve'?selected:{operation:selected.operation,listingId:selected.listingId};
    const result=await request('/api/market/intent',body);
    if(disposed)return;
    const intent=result.intent;
    const payload=validateMarketIntent(intent,selected,data);
    review={intent,selected,payload};busy=false;render();showReview();
  }
  function showReview(){
    const {intent,selected}=review,r=intent.review||{};
    const descriptions={reserve:['Reserve your listing','The relic stays in your wallet. Selling requires three separately paid transactions: reserve, deposit and open. Total network fees can exceed your sale proceeds. After this confirms, review the separate NFT deposit.'],deposit:['Deposit your relic into escrow','This moves the selected NFT out of your wallet and disables its game equipment rights. The escrow returns it to you on cancellation. Do not send other items to this contract.'],activate:['Open your listing','The deposited relic becomes available at the reserved asking price. A purchase exchanges the buyer’s payment and the NFT in one contract call.'],buy:['Purchase this relic','The contract must deliver the escrowed NFT and pay the seller for this call to succeed. Import the received item after settlement.'],cancel:['Cancel this listing','The contract returns any deposited relic to its recorded seller. A completed sale cannot be cancelled.']};
    const [heading,copy]=descriptions[selected.operation];
    const dialog=document.createElement('dialog');dialog.className='p2p-review';
    dialog.innerHTML=`<header><h2>${heading}</h2><button data-mkt="dismiss" aria-label="Close transaction review">×</button></header><div><p class="p2p-testnet">ROUGECHAIN TESTNET · NO CASH VALUE</p><p>${copy}</p><dl><dt>Relic</dt><dd>#${selected.tokenId||r.tokenId||intent.request?.tokenId||intent.request?.args?.tokenId||'—'}</dd>${r.priceQuanta?`<dt>Asking price</dt><dd>${formatQuanta(r.priceQuanta)} test XRGE</dd><dt>Marketplace fee · 0%</dt><dd>${formatQuanta(r.feeQuanta)} test XRGE</dd><dt>Seller receives</dt><dd>${formatQuanta(r.sellerProceedsQuanta)} test XRGE</dd>`:''}<dt>Maximum network fee for this step</dt><dd>${esc(r.networkFeeMaxXrge??'Unavailable')} test XRGE</dd><dt>Payment now</dt><dd>${selected.operation==='buy'?formatQuanta(selected.priceQuanta):'0'} test XRGE + network fee</dd><dt>${selected.operation==='buy'?'Seller wallet':'Asset recipient'}</dt><dd><code>${esc(r.recipient)}</code></dd><dt>Escrow contract</dt><dd><code>${esc(data.contractAddress)}</code></dd><dt>Listing</dt><dd><code>${esc(intent.listingId)}</code></dd></dl><p class="p2p-muted">Your wallet will show the exact transaction and ask for approval. This page never receives your private key.</p><div class="p2p-review-message" role="status"></div><footer>${button('dismiss','Back')}${button('sign','Review in wallet','',true)}</footer></div>`;
    container.append(dialog);dialog.addEventListener('cancel',e=>{if(dialog.dataset.signing==='true'){e.preventDefault();return;}review=null;dialog.remove();});dialog.showModal();
  }
  async function signReview(){
    if(!review)return;
    const current=review,dialog=container.querySelector('.p2p-review');
    const feedback=dialog.querySelector('.p2p-review-message');
    const buttons=[...dialog.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);
    dialog.dataset.signing='true';let submissionStarted=false;
    try{
      const provider=window.rougechain;
      if(!provider?.isRougeChain||typeof provider.signTransaction!=='function')throw Error('Open Veilfall with the RougeChain wallet extension or a compatible Qwalla dApp browser. Transaction signing is unavailable here.');
      const latest=await request('/api/market/status');
      if(disposed)return;data=latest;
      validateMarketIntent(current.intent,current.selected,data);
      const connected=await provider.connect();
      if(disposed)return;
      if(connected.publicKey!==current.payload.from)throw Error('The connected wallet differs from your linked account wallet. Select the linked wallet and try again.');
      feedback.textContent='Waiting for your wallet approval…';
      const signed=validateWalletResponse(await provider.signTransaction(current.payload),current.payload);
      if(disposed)return;
      feedback.textContent='Submitting the signed transaction. Do not repeat the wallet approval.';
      submissionStarted=true;
      const result=await request('/api/market/submit',{intentId:current.intent.id,signed});
      if(disposed)return;
      review=null;dialog.close();dialog.remove();section='activity';
      notice=result.intent?.status==='confirmed'?'Transaction confirmed. Review the next listing step or import a purchased relic.':'Transaction recorded. Check settlement before taking the next step.';failure=false;
      await refresh();
    }catch(e){
      if(disposed)return;
      if(submissionStarted){review=null;dialog.close();dialog.remove();section='activity';notice='Submission outcome needs reconciliation. Check settlement in Activity before authorizing another transaction.';failure=true;await refresh();return;}
      dialog.dataset.signing='false';feedback.textContent=e.message||'The wallet action could not complete.';
      feedback.classList.add('p2p-error');buttons.forEach(b=>b.disabled=false);
    }
  }
  async function perform(action,el){
    if(action==='dismiss'){review=null;const dialog=container.querySelector('.p2p-review');dialog?.close();dialog?.remove();return;}
    if(action==='sign'){await signReview();return;}
    if(busy)return;
    if(action==='tab'){section=el.dataset.tab;notice='';render();return;}
    if(action==='wallet'){onWalletConnect();return;}
    busy=true;const args={...el.dataset};render();
    try{
      if(action==='refresh')await refresh();
      else if(action==='more')await refresh({append:true});
      else if(action==='import'){
        const tokenId=Number(args.token);if(!Number.isSafeInteger(tokenId)||tokenId<=0)throw Error('Enter a valid positive token number.');
        await request('/api/market/import',{tokenId});notice='Ownership verified. The relic is saved to your character inventory.';failure=false;await refresh();await onAccountChange();
      }else if(action==='reconcile'){
        await request('/api/market/reconcile',{});notice='Ownership refreshed. Transferred relics no longer grant equipment rights.';failure=false;await refresh();await onAccountChange();
      }else if(action==='settle'){
        const r=await request('/api/market/settle',{intentId:args.intent});notice=r.intent?.status==='confirmed'?'Transaction confirmed on the operator-controlled testnet.':`Settlement: ${r.intent?.status||'pending'}. ${r.intent?.lastError||r.intent?.error||''}`;failure=false;await refresh();
      }else if(action==='lookup'){
        if(!HEX_ID.test(args.listing||''))throw Error('Enter the complete 64-character listing ID.');
        const r=await request('/api/market/listing?listingId='+encodeURIComponent(args.listing));const l=r.listing||r;
        if(!idOf(l))throw Error('Listing not found.');
        data.myListings=[l,...(data.myListings||[]).filter(x=>idOf(x)!==idOf(l))];section='holdings';notice='Listing recovered. Review its current status before continuing.';failure=false;
      }else if(['reserve','deposit','activate','buy','cancel'].includes(action)){
        const selected={operation:action};
        if(args.listing)selected.listingId=args.listing;
        if(args.token)selected.tokenId=Number(args.token);
        if(action==='reserve')selected.priceQuanta=parseXrgePrice(args.price);
        if(action==='buy'){
          const l=[...listings,...(data.myListings||[])].find(x=>idOf(x)===args.listing);if(!l)throw Error('Refresh this listing before purchasing.');if(!l.active||!l.escrowed||statusOf(l)!=='active')throw Error('This relic is not currently held in active escrow.');selected.priceQuanta=priceOf(l);
        }
        await prepare(selected);
      }
    }catch(e){notice=e.message||'The action could not complete.';failure=true;}
    finally{busy=false;if(!review)render();}
  }
  const click=e=>{const el=e.target.closest('[data-mkt]');if(el&&container.contains(el)){e.preventDefault();void perform(el.dataset.mkt,el);}};
  const submit=e=>{const form=e.target.closest('[data-mkt-form]');if(!form)return;e.preventDefault();const fields=new FormData(form),action=form.dataset.mktForm;const dataset={...form.dataset};if(action==='import')dataset.token=fields.get('tokenId');if(action==='reserve')dataset.price=fields.get('price');if(action==='lookup')dataset.listing=fields.get('listingId');void perform(action,{dataset});};
  container.addEventListener('click',click);container.addEventListener('submit',submit);render();void refresh();
  return {refresh,dispose(){disposed=true;sequence++;container.querySelector('.p2p-review')?.close();container.removeEventListener('click',click);container.removeEventListener('submit',submit);}};
}
