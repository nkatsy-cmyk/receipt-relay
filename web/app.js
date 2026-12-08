'use strict';
const byId = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const label = {not_found:'Not found',awaiting_payment:'Awaiting payment',expired:'Expired',unverified:'Not verified',confirming:'Confirming',confirmed:'Confirmed'};
const config = awaitable('/api/config');
let current;
function txLink(hash, explorer) {
  const box = byId('tx');
  box.textContent = hash || '—';
  if (!hash || !explorer) return;
  const a = document.createElement('a');
  a.href = explorer + '/tx/' + hash; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = hash;
  box.replaceChildren(a);
}
async function awaitable(path, options) {
  const r = await fetch(path,options);
  const x = await r.json();
  if (!r.ok) throw new Error(x.error ?? 'Request failed');
  return x;
}
function asAmount(raw) {
  const x = BigInt(raw), whole = x / 1000000n, f = String(x % 1000000n).padStart(6,'0').replace(/0+$/,'');
  return whole + (f ? '.' + f : '');
}
async function render(x) {
  const info = await config;
  current = x;
  byId('output').hidden = !x.amount;
  byId('state').textContent = label[x.status] ?? x.status;
  byId('state').dataset.ok = x.status === 'confirmed';
  byId('demo').hidden = info.demoInvoice !== x.id || x.status !== 'awaiting_payment';
  byId('wallet').hidden = Boolean(info.demoInvoice) || x.status !== 'awaiting_payment';
  if (!x.amount) return;
  byId('amount').textContent = asAmount(x.amount);
  byId('merchant').textContent = x.merchant;
  byId('book').textContent = x.book;
  byId('expires').textContent = new Date(x.expiresAt * 1000).toISOString();
  byId('conf').textContent = x.confirmations == null ? '—' : x.confirmations + ' / ' + x.requiredConfirmations;
  txLink(x.txHash,info.explorer);
  byId('notice').textContent = x.status === 'confirmed' ?
    'Invoice and exact token transfer verified. Safe to reconcile for this demo.' :
    x.reason ?? 'No real money. Use a dedicated test wallet only.';
}
async function load(id) { return render(await awaitable('/api/invoice?id='+encodeURIComponent(id))); }
async function busy(btn,task) {
  btn.disabled = true;
  try { await task(); } catch(e) { byId('notice').textContent = e.message; }
  finally { btn.disabled = false; }
}
byId('lookup').onclick = () => busy(byId('lookup'), () => load(byId('id').value.trim()));
byId('demo').onclick = () => busy(byId('demo'), async () => {
  byId('notice').textContent = 'Sending local test transactions…';
  await render(await awaitable('/api/demo',{method:'POST'}));
});
byId('wallet').onclick = () => busy(byId('wallet'), async () => {
  const info = await config;
  const wallet = window.ethereum;
  if (!wallet) throw new Error('No injected test wallet detected.');
  if (Number(await wallet.request({method:'eth_chainId'})) !== info.chainId) throw new Error('Select QDay Aevum Testnet (44005) in your wallet first.');
  const [account] = await wallet.request({method:'eth_requestAccounts'});
  const invoice = current;
  const request = async () => awaitable('/api/payment?id='+encodeURIComponent(invoice.id)+'&account='+encodeURIComponent(account));
  let p = await request();
  if (p.chainId !== info.chainId || p.token.toLowerCase() !== invoice.token.toLowerCase() ||
      p.book.toLowerCase() !== invoice.book.toLowerCase() || p.amount !== invoice.amount) throw new Error('Unexpected payment target.');
  const send = async (tx) => {
    if (Number(await wallet.request({method:'eth_chainId'})) !== info.chainId) throw new Error('Wrong network; nothing sent.');
    return wallet.request({method:'eth_sendTransaction',params:[{...tx,value:'0x0'}]});
  };
  if (p.approve) {
    await send(p.approve);
    byId('notice').textContent = 'Exact allowance sent. Waiting for the approval to be mined.';
    for (let i=0;i<20 && p.approve;i++) { await new Promise(r=>setTimeout(r,1500)); p = await request(); }
    if (p.approve) throw new Error('Approval not yet mined; check and retry.');
  }
  const hash = await send(p.pay);
  byId('notice').textContent = 'Payment submitted ('+hash+'). Waiting for confirmation.';
  for (let i=0;i<20;i++) {
    await new Promise(r=>setTimeout(r,2500));
    await load(invoice.id);
    if (current.status === 'confirmed' || current.status === 'unverified') return;
  }
  byId('notice').textContent = 'Confirmation is still pending. Check the invoice again shortly.';
});
config.then(async (x)=>{
  byId('network').textContent = x.demoInvoice ? 'LOCAL EVM · TEST ONLY' : 'AEVUM 44005 · TEST ONLY';
  const id = query.get('invoice') ?? x.demoInvoice;
  if (id) { byId('id').value=id; await load(id); }
}).catch(e=>{byId('notice').textContent=e.message;});
