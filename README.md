# Receipt Relay

**Proof before fulfillment.** A payment-operations demo for a small merchant taking tUSD8 invoices on QDay Aevum. The merchant issues an opaque invoice ID, exact amount, deadline and optional payer. The payer approves that amount and pays once; tUSD8 goes directly to the merchant. The UI shows the payment only after it verifies the invoice event, the ERC‑20 transfer to the merchant, the receipt, and confirmation depth. A signed receipt can be applied once by a separate SQLite receiver, even after a restart.

This package is a **testnet prototype, not audited production software**. The two-confirmation demo threshold is not a guarantee of irreversible finality. No mainnet deployment, real funds, third-party accounts, or production integrations are used.

## Run locally

Requires Node.js 24 and npm. From this directory:

    npm ci --include=dev
    npm test
    npm run demo

Open **http://127.0.0.1:8787/** and click **Run a local test payment**. The local EVM uses three ephemeral accounts on chain 440050 and a local mock tUSD8. The payment button sends both test transactions, mines an additional block, and displays the receipt. Stop/restart the demo to get a new invoice. No wallet extension is needed for this mode, and no data leaves your computer.

## Aevum testnet

Official configuration: chain **44005**, [RPC](https://rpc-test.qday.info), [explorer](https://explorer-test.qday.info), tUSD8 **0x456569838f1d43009A91ebA4263147Afd7233483** (6 decimals). Use two separate dedicated test wallets. Use the organizer's test-funds procedure; the web faucet may require mainnet holdings, while the official Builder Challenge instructions describe a participant Discord faucet without real funds. Never reuse a funded wallet or share a private key.

- Load a dedicated merchant key into the local secret environment variable TESTNET_PRIVATE_KEY.
- Run **npm run testnet -- deploy**; export its INVOICE_BOOK value.
- Run **npm run testnet -- issue demo-001 0.25 PAYER_ADDRESS**; use the ID it prints.
- With the separate payer test key in the local secret environment, run **npm run testnet -- pay demo-001** or open the viewer and use a test wallet on chain 44005.
- Run **npm run testnet -- inspect demo-001** or start the read-only server with **INVOICE_BOOK=0x… npm start** and open the invoice by passing its ID as a query parameter.
- Optional Docker viewer: **docker build -t receipt-relay .** and **docker run --rm -p 127.0.0.1:8787:8787 -e INVOICE_BOOK=0x… receipt-relay**.

The CLI refuses other chains and verifies the configured tUSD8 contract. The browser has no merchant key. The server never sends webhooks by itself. To integrate fulfillment, set a private WEBHOOK_KEY and WEBHOOK_API_BEARER on the viewer; fetch the signed packet at GET /api/webhook-packet?id=… (bearer auth), then POST the packet's exact body with X-Receipt-Signature to a receiver you operate. Start the optional loopback receiver with WEBHOOK_KEY, INVOICE_BOOK, MERCHANT and **npm run receiver**. Duplicate events are recognized by chain, contract and invoice ID, and a conflicting event is flagged instead of being silently applied.

## Reproduce the testnet proof

After `npm ci --include=dev`, run `node recovery-proof.mjs` from the repository root. It reads the existing Aevum testnet transaction and replays receiver recovery in a fresh temporary database. No wallet keys, new transactions, or fees are required. See the [proof and transaction link](docs/aevum-proof.md) and [46-second demo](docs/receipt-relay-demo.mp4).

## Design and verification

- The contract has a single immutable merchant and token, no custody, no upgrade authority, no mainnet configuration, no automatic spending, and no over/underpayment path.
- Invoice IDs go on-chain. Use random opaque labels, never customer names or order details. Amounts, wallet addresses and timing are public on Aevum.
- The API calls the configured RPC to confirm current chain, token, receipt, and matching transfer; production would require independent RPCs, a deeper chain-specific settlement policy, tested reorg recovery, and a contract audit.
- There is no blanket allowance, push webhook job, automatic refund or finality guarantee. Signed packets can be pulled once a payment is verified, and the receiving side can deduplicate retries.
- [Aevum testnet recovery proof](docs/aevum-proof.md): a 1 tUSD8 payment settled while the receiver was offline. The original signed receipt was accepted after recovery; replay after a restart returned `already_applied`, and SQLite contained exactly one receipt. No second payment was sent.
- [Official builder challenge](https://qday.io/builder-challenge) · [QDay starter kit and network reference](https://github.com/qday-io/aevum-starter-kit).
