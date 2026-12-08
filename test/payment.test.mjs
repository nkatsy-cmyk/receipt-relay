import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUnits, stringToHex, zeroAddress } from 'viem';
import { createHmac } from 'node:crypto';
import { bookAbi, erc20 } from '../src/chain.mjs';
import { demoInvoice, makeFixture } from '../src/local-demo.mjs';
import { connectBook } from '../src/reconcile.mjs';
import { serve } from '../src/server.mjs';
import { makeReceiver } from '../src/receiver.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('invoice → payment → exact transfer → depth → stable signed receipt', async(t)=>{
  const f=await makeFixture();
  t.after(()=>f.provider.disconnect());
  const engine=await connectBook({client:f.rpc,address:f.address,chain:f.chain,hookKey:'local-test-key'});
  await t.test('reject wrong network and no invoice',async()=>{
    await assert.rejects(connectBook({client:f.rpc,address:f.address,chain:{id:44005}}), /does not match/);
    assert.equal((await engine.inspect(demoInvoice)).status,'not_found');
  });
  await t.test('issue, reject duplicate, reject unauthorised payer and missing approval',async()=>{
    await f.issue();
    assert.equal((await engine.inspect(demoInvoice)).status,'awaiting_payment');
    await assert.rejects(f.issue());
    await assert.rejects(f.pay(f.other));
    await assert.rejects(f.pay(f.merchant));
    await assert.rejects(f.pay());
    await assert.rejects(engine.paymentRequests(demoInvoice,f.other.account.address));
    assert.ok((await engine.paymentRequests(demoInvoice,f.payer.account.address)).approve);
  });
  await t.test('settle exactly once and only confirm after another block',async()=>{
    await f.approve();
    assert.equal((await engine.paymentRequests(demoInvoice,f.payer.account.address)).approve,null);
    const tx=await f.pay();
    assert.equal((await engine.inspect(demoInvoice)).status,'confirming');
    assert.equal(engine.receiptPacket(await engine.inspect(demoInvoice)),null);
    await f.mine();
    const card=await engine.inspect(demoInvoice);
    assert.equal(card.status,'confirmed');
    assert.equal(card.txHash,tx.transactionHash);
    assert.equal(card.amount,'2500000');
    await assert.rejects(f.pay());
    const balance=await f.rpc.readContract({address:f.token,abi:erc20,functionName:'balanceOf',args:[f.merchant.account.address]});
    assert.equal(balance,2500000n);
    const p=engine.receiptPacket(card);
    assert.equal(p.signature,'sha256='+createHmac('sha256','local-test-key').update(p.body).digest('hex'));
    assert.equal(engine.receiptPacket(await engine.inspect(demoInvoice)).event.eventId,p.event.eventId);
  });
  await t.test('receiver rejects tampering and remembers the receipt after restart',async()=>{
    const p=engine.receiptPacket(await engine.inspect(demoInvoice));
    const temp=mkdtempSync(join(tmpdir(),'receipt-test-'));
    const opts={key:'local-test-key',dbPath:join(temp,'local.sqlite'),chainId:f.chain.id,book:f.address,merchant:f.merchant.account.address};
    let receiver=makeReceiver(opts);
    try {
      assert.throws(()=>receiver.accept(p.body.replace('2500000','2500001'),p.signature),/Invalid signature/);
      assert.equal(receiver.accept(p.body,p.signature),'accepted');
      receiver.close(); receiver=makeReceiver(opts);
      assert.equal(receiver.accept(p.body,p.signature),'already_applied');
      const conflict=p.body.replace('2500000','2500001');
      const sig='sha256='+createHmac('sha256','local-test-key').update(conflict).digest('hex');
      assert.throws(()=>receiver.accept(conflict,sig),/Conflicting receipt/);
    } finally {receiver.close();rmSync(temp,{recursive:true,force:true});}
  });
  await t.test('expired invoice never moves funds', async()=>{
    const id=stringToHex('expired',{size:32});
    const timestamp=(await f.rpc.getBlock()).timestamp;
    await f.issue(id,parseUnits('1',6),zeroAddress,timestamp+10n);
    await f.provider.request({method:'evm_increaseTime',params:[12]});
    await f.mine();
    assert.equal((await engine.inspect(id)).status,'expired');
    await assert.rejects(f.pay(f.payer,id));
  });
  await t.test('serve visible page and verified receipt over HTTP',async()=>{
    const app=await serve({client:f.rpc,address:f.address,chain:f.chain,port:0,hookKey:'local-test-key',hookAuth:'local-api-bearer'});
    try {
      const base='http://127.0.0.1:'+app.address().port;
      assert.match(await (await fetch(base)).text(),/Proof before fulfillment/);
      assert.equal((await (await fetch(base+'/api/invoice?id='+demoInvoice)).json()).status,'confirmed');
      assert.equal((await fetch(base+'/api/webhook-packet?id='+demoInvoice)).status,404);
      const req=await fetch(base+'/api/webhook-packet?id='+demoInvoice,{headers:{authorization:'Bearer local-api-bearer'}});
      assert.equal(req.status,200);
      assert.match((await req.json()).signature,/^sha256=[0-9a-f]{64}$/);
    } finally { await new Promise(r=>app.close(r)); }
  });
});
