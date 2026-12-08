import { encodeFunctionData, parseEventLogs, getAddress, zeroAddress } from 'viem';
import { createHmac } from 'node:crypto';
import { TESTNET, TUSD8, bookAbi, erc20, paidEvent, transferEvent, isAllowedChain } from './chain.mjs';

const same = (l, r) => l.toLowerCase() === r.toLowerCase();

export async function connectBook({ client, address, chain, confirmations = 2, hookKey }) {
  if (!isAllowedChain(chain.id) || await client.getChainId() !== chain.id) throw new Error('Configured chain does not match RPC');
  const book = getAddress(address);
  const read = (functionName, args = []) => client.readContract({ address: book, abi: bookAbi, functionName, args });
  const [token, merchant] = await Promise.all([read('token'), read('merchant')]);
  if (chain.id === TESTNET.id && !same(token, TUSD8)) throw new Error('Unexpected token contract on Aevum');
  if (await client.readContract({address:token, abi:erc20, functionName:'decimals'}) !== 6) throw new Error('Expected six decimals');
  async function inspect(id) {
    if (!/^0x[0-9a-f]{64}$/i.test(id)) throw new Error('Invalid invoice ID');
    const [amount, expiry, paidAt, designatedPayer, paidBy] = await read('invoices', [id]);
    if (amount === 0n) return { status: 'not_found', id };
    const base = { id, chainId: chain.id, book, token, merchant, designatedPayer, amount: amount.toString(),
      expiresAt: Number(expiry) };
    const head = await client.getBlock({blockTag:'latest'});
    if (paidAt === 0n) return { ...base, status: head.timestamp >= expiry ? 'expired' : 'awaiting_payment' };
    const logs = await client.getLogs({
      address: book, event: paidEvent, args: { invoiceId: id }, fromBlock: paidAt, toBlock: paidAt, strict: true
    });
    if (logs.length !== 1) return { ...base, status: 'unverified', reason: 'Missing canonical payment event' };
    const event = logs[0];
    const receipt = await client.getTransactionReceipt({ hash: event.transactionHash });
    const transfers = parseEventLogs({ abi: [transferEvent], logs: receipt.logs, strict: true });
    const transfer = transfers.some((log) => same(log.address, token) && same(log.args.from, paidBy)
      && same(log.args.to, merchant) && log.args.amount === amount);
    if (receipt.status !== 'success' || receipt.blockHash !== event.blockHash || receipt.blockNumber !== paidAt ||
        !transfer || !same(event.args.payer,paidBy) || !same(event.args.merchant,merchant) || event.args.amount !== amount) {
      return { ...base, status: 'unverified', reason: 'Payment receipt does not match invoice and token transfer' };
    }
    const seen = head.number < paidAt ? 0 : Number(head.number - paidAt + 1n);
    const verified = { ...base, paidBy, txHash: receipt.transactionHash, block: paidAt.toString(),
      blockHash: receipt.blockHash, confirmations: seen, requiredConfirmations: confirmations };
    if (seen < confirmations) return { ...verified, status: 'confirming' };
    return { ...verified, status: 'confirmed' };
  }

  return { inspect, book, token, merchant, chain, receiptPacket(paid) {
    if (!hookKey || paid.status !== 'confirmed') return null;
    const event = { type: 'invoice.confirmed', eventId: [chain.id, book.toLowerCase(), paid.id.toLowerCase()].join(':'),
      chainId: chain.id, invoiceId: paid.id, payer: paid.paidBy, merchant, token, amount: paid.amount,
      txHash: paid.txHash, blockHash: paid.blockHash };
    const body = JSON.stringify(event);
    return { event, body, signature: 'sha256=' + createHmac('sha256', hookKey).update(body).digest('hex') };
  }, async paymentRequests(id, account) {
    const invoice = await inspect(id);
    if (invoice.status !== 'awaiting_payment') throw new Error('Invoice is not payable');
    account = getAddress(account);
    if (same(account, merchant) || (!same(invoice.designatedPayer,zeroAddress) && !same(invoice.designatedPayer,account))) {
      throw new Error('This invoice is not payable by this wallet');
    }
    const amount = BigInt(invoice.amount);
    const allowance = await client.readContract({address:token, abi:erc20, functionName:'allowance', args:[account,book]});
    const make = (to, abi, functionName, args) => ({ to, from: account, data: encodeFunctionData({abi,functionName,args}) });
    return { chainId:chain.id, token, book, merchant, amount:invoice.amount,
      approve: allowance < amount ? make(token,erc20,'approve',[book,amount]) : null,
      pay: make(book,bookAbi,'pay',[id]) };
  } };
}
