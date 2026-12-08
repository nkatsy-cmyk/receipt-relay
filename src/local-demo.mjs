import ganache from 'ganache';
import { createPublicClient, createWalletClient, custom, parseUnits, stringToHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bookAbi, erc20, LOCAL } from './chain.mjs';
import { compile } from './compile.mjs';
import { serve } from './server.mjs';

export const demoInvoice = stringToHex('demo-invoice-001', {size:32});
export async function makeFixture() {
  const provider = ganache.provider({chain:{chainId:LOCAL.id,hardfork:'shanghai'},logging:{quiet:true},wallet:{totalAccounts:3}});
  const transport = custom(provider);
  const clients = Object.values(provider.getInitialAccounts()).map(({secretKey}) =>
    createWalletClient({transport,chain:LOCAL,account:privateKeyToAccount(secretKey)}));
  const [merchant,payer,other] = clients;
  const rpc = createPublicClient({transport,chain:LOCAL,pollingInterval:100,cacheTime:0});
  const wait = async (tx) => {
    const receipt = await rpc.waitForTransactionReceipt({ hash: await tx });
    if (receipt.status !== 'success') throw new Error('Transaction reverted: ' + receipt.transactionHash);
    return receipt;
  };
  const mock = compile('MockTUSD8'), book = compile('InvoiceBook');
  const token = (await wait(merchant.deployContract(mock))).contractAddress;
  const address = (await wait(merchant.deployContract({...book,args:[token]}))).contractAddress;
  for (const w of [payer,other]) {
    await wait(merchant.writeContract({address:token,abi:mock.abi,functionName:'mint',args:[w.account.address,parseUnits('25',6)]}));
  }
  const issue = async (id=demoInvoice, amount=parseUnits('2.50',6), bound=payer.account.address, expiresAt) => {
    const expiry = expiresAt ?? (await rpc.getBlock()).timestamp + 3600n;
    return wait(merchant.writeContract({address,abi:bookAbi,functionName:'issue',args:[id,amount,expiry,bound]}));
  };
  const approve = (w=payer,amount=parseUnits('2.50',6)) => wait(w.writeContract({address:token,abi:erc20,functionName:'approve',args:[address,amount]}));
  const pay = (w=payer,id=demoInvoice) => wait(w.writeContract({address,abi:bookAbi,functionName:'pay',args:[id]}));
  const mine = () => provider.request({method:'evm_mine',params:[]});
  return { provider, rpc, merchant, payer, other, token, address, wait, issue, approve, pay, mine, chain:LOCAL };
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file://').href) {
  const f = await makeFixture();
  await f.issue();
  const app = await serve({client:f.rpc,address:f.address,chain:f.chain,port:Number(process.env.PORT ?? 8787),demo:{
    id: demoInvoice,
    async run() { await f.approve(); await f.pay(); await f.mine(); },
  }});
  console.log('Local EVM demo: http://127.0.0.1:' + app.address().port + '/?invoice=' + demoInvoice);
}
