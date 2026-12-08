import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { demoInvoice, makeFixture } from '../src/local-demo.mjs';
import { serve } from '../src/server.mjs';

test('UI renders invoice and confirms payment from its own button',async()=>{
  const f=await makeFixture();
  let ui,server;
  try {
    await f.issue();
    server=await serve({client:f.rpc,address:f.address,chain:f.chain,port:0,demo:{
      id:demoInvoice,
      async run(){await f.approve();await f.pay();await f.mine();},
    }});
    const origin='http://127.0.0.1:'+server.address().port;
    ui=await JSDOM.fromURL(origin,{resources:'usable',runScripts:'dangerously',
      beforeParse(w){w.fetch=(path,init)=>fetch(new URL(path,origin),init);}});
    const content=()=>ui.window.document;
    async function until(id,expected){
      for(let i=0;i<200;i++){
        if(content().getElementById(id).textContent===expected)return;
        await new Promise(r=>setTimeout(r,25));
      }
      throw new Error('Expected '+expected+'; got '+content().getElementById(id).textContent+
        ' / '+content().getElementById('notice').textContent);
    }
    await until('state','Awaiting payment');
    assert.equal(content().getElementById('amount').textContent,'2.5');
    assert.equal(content().getElementById('demo').hidden,false);
    content().getElementById('demo').click();
    await until('state','Confirmed');
    assert.equal(content().getElementById('conf').textContent,'2 / 2');
    assert.equal(content().getElementById('demo').hidden,true);
    assert.match(content().getElementById('tx').textContent,/^0x[a-f0-9]{64}$/i);
  } finally {
    ui?.window.close();
    if(server) await new Promise(r=>server.close(r));
    await f.provider.disconnect();
  }
});
