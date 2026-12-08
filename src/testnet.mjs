import { createPublicClient, createWalletClient, formatEther, formatUnits, getAddress, http, parseUnits, stringToHex, zeroAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { TESTNET, TUSD8, bookAbi, erc20 } from './chain.mjs';
import { compile } from './compile.mjs';
import { connectBook } from './reconcile.mjs';
const [command, ...args] = process.argv.slice(2);
const transport = http(process.env.AEVUM_RPC);
const client = createPublicClient({chain:TESTNET,transport,pollingInterval:1500});
if (await client.getChainId() !== TESTNET.id) throw new Error('Refusing to sign: expected Aevum Testnet (44005)');
if (await client.readContract({address:TUSD8,abi:erc20,functionName:'decimals'}) !== 6) throw new Error('Unexpected token');
const id = (label) => {
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(label ?? '')) throw new Error('Invoice ID must be an opaque label of 1–32 ASCII characters');
  return stringToHex(label,{size:32});
};
const book = () => getAddress(process.env.INVOICE_BOOK ?? '');
const makeWallet = () => {
  const key = process.env.TESTNET_PRIVATE_KEY;
  if (!/^0x[0-9a-f]{64}$/i.test(key ?? '')) throw new Error('Set a dedicated test-wallet key via local environment, never chat.');
  return createWalletClient({account:privateKeyToAccount(key),chain:TESTNET,transport});
};
async function done(hash) {
  const receipt = await client.waitForTransactionReceipt({ hash:await hash,timeout:90_000 });
  if (receipt.status !== 'success') throw new Error('Transaction reverted: '+receipt.transactionHash);
  console.log('Tx: '+TESTNET.blockExplorers.default.url+'/tx/'+receipt.transactionHash);
  return receipt;
}

if (command === 'check') {
  const account = getAddress(args[0]);
  console.log({account,chainId:TESTNET.id,block:String(await client.getBlockNumber()),
    gas:formatEther(await client.getBalance({address:account})),
    tUSD8:formatUnits(await client.readContract({address:TUSD8,abi:erc20,functionName:'balanceOf',args:[account]}),6)});
} else if (command === 'deploy') {
  const w = makeWallet();
  console.log('INVOICE_BOOK='+(await done(w.deployContract({...compile('InvoiceBook'),args:[TUSD8],type:'legacy'}))).contractAddress);
} else if (command === 'issue') {
  const w = makeWallet();
  const expiry = (await client.getBlock()).timestamp + 3600n;
  const units = parseUnits(args[1],6);
  if (!/^[0-9]+(?:\.[0-9]{1,6})?$/.test(args[1]) || units <= 0n) throw new Error('Amount must be positive with at most six decimals');
  await done(w.writeContract({address:book(),abi:bookAbi,functionName:'issue',args:[id(args[0]),units,expiry,args[2] ? getAddress(args[2]) : zeroAddress],type:'legacy'}));
  console.log('Invoice ID: '+id(args[0]));
} else if (command === 'pay') {
  const w = makeWallet();
  const e = await connectBook({client, address:book(), chain:TESTNET});
  const requests = await e.paymentRequests(id(args[0]),w.account.address);
  if (requests.approve) await done(w.sendTransaction({to:requests.approve.to,data:requests.approve.data,type:'legacy'}));
  await done(w.sendTransaction({to:requests.pay.to,data:requests.pay.data,type:'legacy'}));
} else if (command === 'inspect') {
  const e = await connectBook({client,address:book(),chain:TESTNET});
  console.log(JSON.stringify(await e.inspect(id(args[0])),null,2));
} else throw new Error('Commands: check <wallet>; deploy; issue <id> <amount> [payer]; pay <id>; inspect <id>.');
