import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {createPublicClient,http,stringToHex} from 'viem';
import {TESTNET} from './src/chain.mjs';
import {serve} from './src/server.mjs';
const address=process.env.INVOICE_BOOK ?? '0x4b29563Bb3f36cBAbf232168A623ff3B6377eA1A';
const key=randomBytes(32).toString('hex');
const auth=randomBytes(32).toString('hex');
const client=createPublicClient({chain:TESTNET,transport:http()});
const server=await serve({client,address,chain:TESTNET,port:0,hookKey:key,hookAuth:auth});
const db=join(mkdtempSync(join(tmpdir(),'relay-recovery-')),'receipts.db');
let proc;
const receiverPort=Number(process.env.PROOF_RECEIVER_PORT ?? 18878);
const port=server.address().port;
const id=stringToHex('recovery-demo-001',{size:32});
try {
  const invoice=await (await fetch('http://127.0.0.1:'+port+'/api/invoice?id='+id)).json();
  assert.equal(invoice.status,'confirmed');
  const p=await (await fetch('http://127.0.0.1:'+port+'/api/webhook-packet?id='+id,{headers:{authorization:'Bearer '+auth}})).json();
  assert.equal(p.event.txHash,invoice.txHash);
  const deliver=()=>fetch('http://127.0.0.1:'+receiverPort+'/receipts',{method:'POST',headers:{'x-receipt-signature':p.signature},body:p.body}).then(x=>x.json());
  await assert.rejects(deliver);
  console.log('On-chain payment confirmed; notification receiver offline and delivery pending.',JSON.stringify(invoice));
  async function start(){
    proc=spawn(process.execPath,['src/receiver.mjs'],{env:{...process.env,RECEIVER_PORT:String(receiverPort),RECEIPT_DB:db,WEBHOOK_KEY:key,INVOICE_BOOK:address,MERCHANT:invoice.merchant}});
    await Promise.race([once(proc.stdout,'data').then(([d])=>assert.match(String(d),/Receiver ready/)),once(proc,'exit').then(()=>{throw new Error('Receiver did not start')})]);
  }
  async function stop(){ if(!proc||proc.exitCode!==null) return; proc.kill('SIGINT'); await once(proc,'exit'); }
  await start();
  assert.equal((await deliver()).status,'accepted');
  console.log('Receiver started: accepted original signed receipt.');
  await stop();
  await start();
  assert.equal((await deliver()).status,'already_applied');
  const ledger=new DatabaseSync(db,{readOnly:true});
  assert.equal(ledger.prepare('select count(*) n from receipts').get().n,1);
  ledger.close();
  console.log('After receiver restart: already_applied; exactly 1 merchant ledger receipt. No second payment.');
  await stop();
} finally {
  if(proc?.exitCode===null) proc.kill('SIGTERM');
  server.close();
}
