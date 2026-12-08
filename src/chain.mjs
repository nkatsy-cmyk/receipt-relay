import { defineChain, parseAbi } from 'viem';
export const TESTNET = defineChain({
  id: 44005, name: 'QDay Aevum Testnet',
  nativeCurrency: { name: 'Test QDAY', symbol: 'tQDAY', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc-test.qday.info'] } },
  blockExplorers: { default: { name: 'Aevum Explorer', url: 'https://explorer-test.qday.info' } },
  testnet: true,
});
export const LOCAL = defineChain({
  id: 440050, name: 'Local demo',
  nativeCurrency: { name: 'Local gas', symbol: 'LOCAL', decimals: 18 },
  rpcUrls: { default: { http: ['http://127.0.0.1:8545'] } }, testnet: true,
});
export const TUSD8 = '0x456569838f1d43009A91ebA4263147Afd7233483';
export const erc20 = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address,address) view returns (uint256)',
  'function approve(address spender,uint256 amount) returns (bool)',
  'function decimals() view returns (uint8)',
  'event Transfer(address indexed from,address indexed to,uint256 amount)',
]);
export const bookAbi = parseAbi([
  'function token() view returns (address)', 'function merchant() view returns (address)',
  'function invoices(bytes32) view returns (uint96,uint64,uint64,address,address)',
  'function issue(bytes32 invoiceId,uint96 amount,uint64 expiresAt,address designatedPayer)',
  'function pay(bytes32 invoiceId)',
  'event InvoicePaid(bytes32 indexed invoiceId,address indexed payer,address indexed merchant,uint96 amount)',
]);
export const paidEvent = bookAbi.find((x) => x.type === 'event');
export const transferEvent = erc20.find((x) => x.type === 'event');
export const isAllowedChain = (id) => id === LOCAL.id || id === TESTNET.id;
