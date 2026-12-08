import { createHmac, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import { TESTNET, LOCAL, TUSD8 } from './chain.mjs';

export function makeReceiver({key,dbPath=':memory:',chainId,book,merchant}) {
  if (!key || ![LOCAL.id,TESTNET.id].includes(chainId) || !/^0x[0-9a-f]{40}$/i.test(book ?? '') ||
      !/^0x[0-9a-f]{40}$/i.test(merchant ?? '')) throw new Error('Expected key, test chain, invoice book and merchant');
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');
  const put = db.prepare('INSERT INTO receipts (id,payload) VALUES (?,?) ON CONFLICT(id) DO NOTHING');
  const get = db.prepare('SELECT payload FROM receipts WHERE id = ?');
  return {
    accept(body,signature) {
      if (typeof body !== 'string' || Buffer.byteLength(body)>8192 ||
          !/^sha256=[0-9a-f]{64}$/.test(signature ?? '')) throw new Error('Invalid signature');
      const expected = createHmac('sha256',key).update(body).digest();
      if (!timingSafeEqual(expected,Buffer.from(signature.slice(7),'hex'))) throw new Error('Invalid signature');
      const e = JSON.parse(body);
      if (e.type !== 'invoice.confirmed' || e.chainId !== chainId ||
          !/^0x[0-9a-f]{64}$/i.test(e.invoiceId ?? '') || !/^0x[0-9a-f]{64}$/i.test(e.txHash ?? '') ||
          !/^0x[0-9a-f]{64}$/i.test(e.blockHash ?? '') || !/^0x[0-9a-f]{40}$/i.test(e.payer ?? '') ||
          !/^[1-9][0-9]{0,28}$/.test(e.amount ?? '') || e.merchant?.toLowerCase() !== merchant.toLowerCase() ||
          (chainId===TESTNET.id && e.token?.toLowerCase() !== TUSD8.toLowerCase()) ||
          e.eventId !== [chainId,book.toLowerCase(),e.invoiceId.toLowerCase()].join(':')) throw new Error('Invalid event');
      if (put.run(e.eventId,body).changes === 1) return 'accepted';
      if (get.get(e.eventId).payload === body) return 'already_applied';
      throw new Error('Conflicting receipt for invoice; manual reconciliation required');
    },
    close(){db.close();}
  };
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file://').href) {
  const sink=makeReceiver({key:process.env.WEBHOOK_KEY,dbPath:process.env.RECEIPT_DB ?? './received.sqlite',
    chainId:Number(process.env.RECEIPT_CHAIN ?? TESTNET.id),book:process.env.INVOICE_BOOK,merchant:process.env.MERCHANT});
  const server=createServer(async(req,res)=>{
    const send=(code,status)=>{res.writeHead(code,{'content-type':'application/json'});res.end(JSON.stringify({status}));};
    if(req.url!=='/receipts' || req.method!=='POST') return send(404,'not_found');
    let body='', bytes=0;
    req.setEncoding('utf8');
    try {
      for await(const part of req) {
        bytes+=Buffer.byteLength(part);
        if(bytes>8192) return send(413,'too_large');
        body+=part;
      }
      return send(200,sink.accept(body,req.headers['x-receipt-signature']));
    } catch(e) { return send(e.message.startsWith('Conflicting')?409:400,'rejected'); }
  });
  server.listen(Number(process.env.RECEIVER_PORT??8788),'127.0.0.1',()=>console.log('Receiver ready on loopback'));
  process.once('SIGINT',()=>{server.close(()=>{sink.close();process.exit(0);});});
}
