import { createServer } from 'node:http';
import fs from 'node:fs/promises';
import { createPublicClient, http } from 'viem';
import { TESTNET } from './chain.mjs';
import { connectBook } from './reconcile.mjs';

const content = new Map([
  ['/', ['index.html','text/html; charset=utf-8']],
  ['/app.js', ['app.js','text/javascript; charset=utf-8']],
  ['/style.css', ['style.css','text/css; charset=utf-8']],
]);

export async function serve({client,address,chain,port=8787,demo,hookKey,hookAuth,host='127.0.0.1'}) {
  if (demo && host !== '127.0.0.1') throw new Error('Local demo must stay on loopback');
  const engine = await connectBook({client,address,chain,hookKey});
  let demoPending = false;
  const server = createServer(async (req,res) => {
    const output = (status,value) => {
      res.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'});
      res.end(JSON.stringify(value));
    };
    try {
      const url = new URL(req.url,'http://localhost');
      if (req.method === 'GET' && content.has(url.pathname)) {
        const [file,mime] = content.get(url.pathname);
        const body = await fs.readFile(new URL('../web/'+file,import.meta.url));
        res.writeHead(200,{'content-type':mime,'cache-control':'no-store','x-content-type-options':'nosniff',
          'content-security-policy':"default-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
          'referrer-policy':'no-referrer'});
        return res.end(body);
      }
      const inv = url.searchParams.get('id');
      if (req.method === 'GET' && url.pathname === '/api/config') {
        return output(200,{ chainId:chain.id,name:chain.name,explorer:chain.blockExplorers?.default.url ?? null,
          demoInvoice:demo?.id ?? null });
      }
      if (req.method === 'GET' && url.pathname === '/api/invoice') return output(200,await engine.inspect(inv ?? ''));
      if (req.method === 'GET' && url.pathname === '/api/payment') {
        return output(200,await engine.paymentRequests(inv ?? '',url.searchParams.get('account') ?? ''));
      }
      if (req.method === 'GET' && url.pathname === '/api/webhook-packet') {
        if (!hookKey || !hookAuth || req.headers.authorization !== 'Bearer '+hookAuth) return output(404,{error:'Not found'});
        const packet = engine.receiptPacket(await engine.inspect(inv ?? ''));
        return output(packet ? 200 : 409,packet ?? {error:'Invoice not confirmed'});
      }
      if (req.method === 'POST' && url.pathname === '/api/demo' && demo) {
        const origin = req.headers.origin;
        if (origin && new URL(origin).origin !== 'http://127.0.0.1:'+server.address().port) return output(403,{error:'Forbidden'});
        if (req.headers['sec-fetch-site'] === 'cross-site') return output(403,{error:'Forbidden'});
        if (demoPending) return output(409,{error:'Demo already running'});
        demoPending = true;
        try {
          const state = await engine.inspect(demo.id);
          if (state.status === 'awaiting_payment') await demo.run();
          return output(200,await engine.inspect(demo.id));
        } finally { demoPending = false; }
      }
      return output(404,{error:'Not found'});
    } catch (e) {
      const message = e.shortMessage ?? e.message;
      console.error(message);
      return output(400,{error: /^(Invalid invoice ID|Invoice is not payable|This invoice|Address)/.test(message)
        ? message : 'Could not verify the request. Check the invoice, wallet and network, then retry.'});
    }
  });
  await new Promise((resolve,reject) => { server.once('error',reject); server.listen(port,host,resolve); });
  return server;
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file://').href) {
  const address = process.env.INVOICE_BOOK;
  if (!address) throw new Error('Set INVOICE_BOOK to your deployed Aevum contract.');
  const client = createPublicClient({chain: TESTNET, transport:http(process.env.AEVUM_RPC)});
  const app = await serve({client,address,chain:TESTNET,port:Number(process.env.PORT ?? 8787),
    hookKey:process.env.WEBHOOK_KEY,hookAuth:process.env.WEBHOOK_API_BEARER, host:process.env.HOST ?? "127.0.0.1"});
  console.log('Aevum invoice viewer: http://127.0.0.1:'+app.address().port);
}
