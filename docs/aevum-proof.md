# Aevum Testnet recovery proof

The deployed invoice book on chain 44005 is [0x4b29563Bb3f36cBAbf232168A623ff3B6377eA1A](https://explorer-test.qday.info/address/0x4b29563Bb3f36cBAbf232168A623ff3B6377eA1A). No mainnet activity was performed.

On December 8, 2026, invoice `recovery-demo-001` settled exactly 1 test tUSD8 directly to the merchant in [transaction 0xea3e…44e9](https://explorer-test.qday.info/tx/0xea3ea3b913479401aff4847c1f5edd029cf5acf9b93b11079f242a678fac44e9), block 5180246. The viewer verified the receipt, invoice event, matching official token transfer, and 7 confirmations (minimum 2). The merchant receiver was offline: the signed receipt was available, but an HTTP delivery attempt failed. After starting the receiver, retrying the signed receipt returned `accepted`. After a receiver restart, sending the exact same packet returned `already_applied`. SQLite contained one receipt. No payment was resubmitted.

With dependencies installed, run `node recovery-proof.mjs` from the repository root. This re-reads the existing testnet payment and reproduces the delivery/restart sequence in a fresh temporary database without any wallet keys, new transactions, or fees. Port 18878 must be free (override with `PROOF_RECEIVER_PORT`).
