# RougeChain developer handoff — Veilfall

Verified November 18, 2026 Eastern / November 19 UTC. We operate RougeChain and control its nodes. The deployed integration deliberately trusts the operator's RPC execution receipts and resulting state. It does **not** claim independent verification or decentralization.

**No node change was needed to deploy the contract, mint real testnet NFTs, or record character checkpoints.** Those operations succeeded. This is a functional multiplayer development slice with real testnet settlement, not a completed AAA MMO or a cash-earning economy.

## Reproduced live results

Network: `rougechain-devnet-1`; API: `https://testnet.rougechain.io/api`; SDK: `@rougechain/sdk@1.15.0`. A dedicated testnet issuer paid testnet fees; no mainnet transactions or bridge transfers occurred.

| Operation | Public evidence |
| --- | --- |
| Published issuer-authorized WASM | Contract `389d22319506c8323dc68ad87d5320fca07e8059`; [contract metadata](https://testnet.rougechain.io/api/contract/389d22319506c8323dc68ad87d5320fca07e8059) |
| Compiled bytes | 34,823 bytes; SHA-256 `92b468d98ba57938a3f1fccf91af1a0708bf6af736effc6c0e0c101dd6e984db` |
| Deployment transaction | `2470d65dfa87f90e24b9fbfcdfdefcc689e88d47b6490fd6e262a7c3216b4c07` |
| Synthetic deployment NFT | Token 1 of `col:389d22319506c832:VFR`; [successful receipt, block 1510](https://testnet.rougechain.io/api/tx/49fa6cf78f1ec94d296d4b52a48235ed37e9c598d82d47cb2ed86eaae4b4c8fd/receipt) |
| Separate player's API craft → native NFT | [Successful transaction](https://testnet.rougechain.io/api/tx/f7bec0234da9d3c31b75a4008bc29c25ec292fc571550ae2b5b4f0e0ba6c5a59/receipt) |
| Same player's character/skills/quest digest | [Successful checkpoint transaction](https://testnet.rougechain.io/api/tx/552cf4f6ffa909f513ed780c13bd7712088878d6316a955b529af1c652587f98/receipt) |

The API smoke used an isolated SQLite database with explicitly synthetic crafting resources, a distinct generated player wallet, and real ML-DSA signatures. It exercised account persistence, challenge/link/replay rejection, authoritative craft receipts, mint/repeated mint, blocked local sale, current-owner equipment access, checkpoint, and status. It never opened the hosted production database. See `CHAIN-SMOKE.json` and `contracts/veilfall/deployment.json` for machine-readable evidence.

Testnet reported finalized height 1512 after this run. At height 1510, `chain_id_binding` and `contract_chain_id` were both `null`; game-ready upgrades were 1200, monetary-integrity 1390, AMM-integrity 1440, and shield V2 1480. These are observations from [testnet stats](https://testnet.rougechain.io/api/stats), not future availability guarantees.

One integration error was resolved: the live NFT lookup returns a **bare token object**, while our first client expected an envelope. We corrected normalization and now also check issuer contract, collection, token, owner, reward ID, template and receipt hash. This was our client bug, **not a reproduced node vulnerability**.

Hosting constraint resolved: the 8,064-character ML-DSA issuer private key exceeds the host's 5.1 kB per-text-binding limit. Hosted configuration stores it as two encrypted secret bindings, `ROUGECHAIN_ISSUER_PRIVATE_KEY_PART_1` and `_PART_2`, concatenated only inside the server. Each half is 4,032 characters. Local scripts may retain the single private-key setting. This requires no RougeChain node change and does not put private material in the browser.

## Marketplace-specific findings

**P0 — Confirmed blocking REST ownership bug.** A native NFT transfer returns HTTP 403 despite the signer’s derived address matching the on-chain owner. The REST transfer/burn/lock handlers compare canonical owner text to the raw public key; consensus already uses an activation-aware identity helper. The targeted fix is to reuse that helper in REST validation. Trading remains disabled. See [ROUGECHAIN-NFT-BLOCKER.md](ROUGECHAIN-NFT-BLOCKER.md) for the exact source revision, reproducible evidence and patch.

**P1 — Native NFT acceptance responses omit transaction IDs.** Transfer/burn/lock return success without `txId`, preventing immediate receipt reconciliation. This is source-confirmed; the blocked live transfer did not reach that response. The handoff includes a second patch returning the existing canonical transaction hash. Unknown submissions remain uncertain and must not cause fresh signatures or assumed success.

RougeChain permits contracts to transfer only NFTs they already own. Listing therefore needs reserve → native NFT deposit → activate, with a separate wallet authorization and network fee for each step. Purchases can exchange payment and escrowed NFT atomically. Add a reviewed conditional NFT-transfer/deposit or approval-and-pull primitive so token custody and listing terms can commit together. It must bind collection, token, recipient contract, reservation, seller, network and expiry; failed reservations must retain wallet ownership. Unsolicited transfers cannot be assigned safely without authenticated depositor history or a receive callback. The current contract deliberately has no administrator seizure path.

The live test also exposed high fuel costs for address derivation in our initial contract implementation. Report measured gas for each marketplace operation and optimize the binding/host path before assuming low-price trades are economical. This measurement describes the original fee-bearing contract; the replacement contract charges no marketplace fee, while wallet previews still disclose node costs.

Our first escrow candidate used hex text where the address host ABI requires decoded key bytes. It never received NFTs or payments and was replaced. This was a corrected application bug, not a demonstrated node vulnerability. Native NFT lookup response normalization and split signer-secret storage were also application/hosting fixes.

## Work for the RougeChain developer

Priorities concern valuable production use. “Validate” means the present evidence does not establish a defect; do not report it as an exploit.

| Priority / owner | Evidence and change needed | Acceptance test |
| --- | --- | --- |
| **P0 — Node: resolve network-binding activation** | Live activation fields are null. Document which signed paths enforce chain ID, including legacy endpoints; schedule `CONTRACT_CHAIN_ID` before cross-network vouchers. Its host function is unavailable before activation. We use a testnet constant, self-address check, dedicated testnet key and pinned RPC; a constant cannot discover the actual execution network. [Contract network binding](https://docs.rougechain.io/advanced/smart-contracts) | On isolated networks, replay signed calls across networks, deployments and methods; reject mismatches without mutation. Test pre/post activation and old clients. |
| **P1 — Optional stronger trust: authenticate execution proofs** | Finality proves inclusion, not success; outcomes are not header commitments. Current operator-trusted game checks execution success plus resulting state. Signed versioned receipts improve auditability; independently verifiable settlement additionally needs committed receipt/outcome roots and proofs. These upgrades are not required for the current stated operator trust model. [Finality limitations](https://docs.rougechain.io/advanced/verifying-finality) | Failed mined calls never grant assets. Corrupted proofs fail. Lost responses/restart yield one reward. Receipt keys rotate without accepting revoked statements. |
| **P0 — Ops/consensus: rehearse recovery** | Documentation says the largest-stake proposer has no fallback. Implement reviewed failover or a fenced operator recovery procedure; never run duplicate unfenced signers. [Current consensus](https://docs.rougechain.io/status) | Stop the proposer during queued settlement; restore within defined RTO/RPO without double-signing, divergent state or duplicate issuance. |
| **P1 — Node/API: durable recovery queries** | Our lost-response recovery searches only the latest 100 contract events. Add or document stable cursor/history lookup by contract + reward ID or signed-envelope digest, retention, and execution-status schema. This is a recovery requirement, not proof no other indexing endpoint exists. [Contract API](https://docs.rougechain.io/api-reference/smart-contracts) | Recover a lost submit response after over 100 later events and node restart without a fresh authorization. |
| **P1 — Node/API: consistent ownership reads** | The safe path makes several RPC reads before linked equipment use. Add batched reads at a specified finalized height and resumable NFT transfer events, or document equivalents. Game team then builds a validated index/cache. | Transfer equipped NFT, disconnect/reconnect events: old holder cannot obtain new rewards; importer cannot double-credit. Benchmark p95 read latency under target player load. |
| **P1 — Ops: verify versions and release truth** | Check actual daemon versions and signed manifests. Release 1.6.13 documents dependency security fixes; the older status page still calls 1.6.8 current. Update status and expose build/capabilities in health. [1.6.13 release](https://docs.rougechain.io/running-a-node/release-1.6.13) | All serving/proposing nodes have approved hashes; replay preserves roots. Health agrees with running binaries. |
| **P1 — Joint: capacity and fee budget** | Benchmark mint/checkpoint/ownership traffic, storage, backpressure and recovery; publish limits and fees. WASM memory/fuel bounds and signed-limit fees constrain batching. [Runtime and fees](https://docs.rougechain.io/advanced/smart-contracts) | Soak at agreed player count reports p50/p95/p99 latency, failures, fees, queue age and recovery. No MMO throughput is established here. |

Testnet faucet operation succeeded. The documented historical faucet-consistency defect has a released fix; do not file it as outstanding without reproduction. Verify every testnet node runs the compatible release. [1.6.11 testnet fix](https://docs.rougechain.io/running-a-node/release-1.6.11)

## Existing capabilities used successfully

- SDK ML-DSA sign-in verification with domain, network, account resource, random single-use nonce and five-minute expiry. Native identity remains separate from wallet linkage. [Wallet authentication](https://docs.rougechain.io/advanced/wallet-authentication)
- Signed deployment/calls, contract-created native NFT mint, storage/query/events, execution receipts and NFT owner reads. AssemblyScript WASM imports only documented `env.host_*` functions. [Official host examples](https://github.com/cyberdreadx/rougechain-node/tree/main/contracts)
- Issuer authorization, non-payable methods, field bounds, deterministic templates, idempotent reward IDs and monotonic character sequence. No random rewards, purchased loot, attached payments, custody of player private keys or promised yield.
- Database outbox persists signed bytes before broadcast, fences stale workers, retries the same authorization and reconciles uncertain results. Expired requests are never automatically re-signed. Database transactions and a trigger enforce item encumbrance; failed/uncertain jobs stay encumbered for operator review.
- Confirmation requires pinned deployment, matching contract receipt, successful transaction receipt, reported finality and matching native NFT provenance/owner. It means **operator-trusted reconciliation**, not a cryptographic state proof.

## Game work and limits, separate from node changes

The issuer can mint and publish progression. Production needs reviewed issuance policy, quotas, isolated signer custody, key rotation/recovery and migration. This test contract embeds one issuer key and has no administrator rotation path. Never reuse the testnet key for mainnet.

Only server-crafted relics qualify for minting. Merchant purchases cannot qualify by ID prefix alone. Character, skills and quests are anchored as a digest with level/chapter/sequence; full mutable gameplay state remains in D1. Individual movements and skill casts are not on-chain transactions.

Ownership is checked on equip, room join/rejoin and attack/interact when linked gear is equipped. External transfer removes permission to use that gear once checked; its previous holder can equip native gear. Recipient inventory import and a dedicated testnet player escrow marketplace are now implemented. See [MARKET-CHAIN.md](MARKET-CHAIN.md) for current deployment evidence, gas measurements and deposit limitations. RPC reads are not an atomic cross-system lock: valuable production needs escrow/session locking or a precise finalized-snapshot entitlement rule to close transfer/read races. No cash value depends on these checks now.

Settlement currently runs from player requests/retries. Per-account and global daily issuance-job limits are implemented. Production still needs scheduled draining, alerts, a reconciled issuer spending budget, historical reconciliation and operator tooling. Actual extension/mobile wallet UI still needs compatibility testing; successful cryptographic harness tests do not substitute for it.

Gold has a bounded internal ledger and no redemption path. Player earnings require buyers or explicitly funded rewards, sinks, fees, escrow, anti-bot controls and measurable demand. Token inflation cannot guarantee income. Bridges/withdrawals are out of scope; their custody and external review remain separate work. [Bridge trust status](https://docs.rougechain.io/status)

Tests cover malformed signatures, wrong domain/network/account, replay/expiry, contract authorization/idempotence, failed receipts, concurrent/stale leases, lost responses, encumbered items and transferred ownership. Live smoke proves a small successful testnet path. It does not prove hostile-node resistance, economic sustainability, high load, failover or independent security review.

## Reproduce safely

```sh
node --test tests/chain-auth.test.js tests/chain-contract.test.js tests/chain-outbox.test.js
node scripts/chain-build.mjs --issuer-file .chain-secrets/issuer.json
node scripts/chain-deploy.mjs --issuer-file .chain-secrets/issuer.json --proof
node scripts/chain-smoke.mjs --issuer-file .chain-secrets/issuer.json
```

Deployment reruns reconcile the existing recorded deployment/proof. Keep `.chain-secrets`, `.dev.vars`, issuer private keys and the synthetic smoke database out of source/artifact uploads. Public manifests/reports contain no private keys.
