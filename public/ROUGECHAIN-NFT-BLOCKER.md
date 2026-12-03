# RougeChain developer handoff: canonical NFT owner rejected by REST

## Observed on public testnet, 2026-11-19

`POST https://testnet.rougechain.io/api/v2/nft/transfer` rejects a properly signed transfer with HTTP **403**:

```json
{"error":"you do not own this NFT","success":false}
```

The NFT is held under the signer's canonical `rouge1` address. The REST route compares that address to the raw ML-DSA public-key hex. Consensus execution already implements the correct activation-gated equivalence, so this is an admission-layer inconsistency.

Public reproducible fixture:

| Evidence | Value |
| --- | --- |
| Network | `rougechain-devnet-1` |
| Collection/token | `col:389d22319506c832:VFR` / `5` |
| Actual owner and derived signer address | `rouge10a8c5zk7sv84xm7zdsypnfmpdt3xyvdcp6zugz3gr88utvzvz4wqhd9ygm` |
| Mint transaction | `9f96b919b705dad2aac4fbd5ef7eac834d5049dd709683235ed120e6831f497e` |
| Successful seller-authorized reservation | `957aef5dd8b0edb49ccf1ffbaebd8abcabaeb523e9c5565105d2410a279f65ee` |
| Escrow destination | `7a646a240ff8381635d693205b1fd9933a16dc3a` |
| Observation | `2026-11-19T05:15:32.769Z`, reported finalized height `1526` |

The reservation's signature, signer public key and exact payload are public at `/api/tx/<reservation-tx-id>`; no private key is needed to inspect them. `/api/nft/token/col%3A389d22319506c832%3AVFR/5` reports the canonical owner. The evidence snapshot [smoke.json](../contracts/marketplace/smoke.json) confirms **zero NFTs in escrow, zero XRGE balance, zero completed sales and zero collected marketplace fees**. The rejected deposit created no transaction ID. The fixture uses synthetic testnet items and faucet tokens.

## Source and narrow fix

Inspected public source commit: [`a80f890582d60a130e13d4529ae9d12775d8d4db`](https://github.com/cyberdreadx/rougechain-node/tree/a80f890582d60a130e13d4529ae9d12775d8d4db).

- [`core/daemon/src/main.rs`, transfer ownership check at line 7149](https://github.com/cyberdreadx/rougechain-node/blob/a80f890582d60a130e13d4529ae9d12775d8d4db/core/daemon/src/main.rs#L7149): direct raw-key comparison. Burn at line 7196 and lock at line 7241 have the same defect. Only transfer was exercised live; burn/lock are source-confirmed affected checks.
- [`core/daemon/src/node.rs`, `nft_owner_matches`, line 607](https://github.com/cyberdreadx/rougechain-node/blob/a80f890582d60a130e13d4529ae9d12775d8d4db/core/daemon/src/node.rs#L607): existing exact-or-canonical ownership rule, gated by `GAME_READY_2` activation.
- [Consensus application, lines 8979/9025/9053](https://github.com/cyberdreadx/rougechain-node/blob/a80f890582d60a130e13d4529ae9d12775d8d4db/core/daemon/src/node.rs#L8979) already calls that helper for transfer/burn/lock. An existing marketplace execution test at line 14128 also transfers from a canonical owner.

Apply [0001-canonical-nft-rest-ownership.patch](../node-patch/0001-canonical-nft-rest-ownership.patch): expose the existing helper within the crate and use it in all three REST handlers at `tip + 1`. It preserves signature verification, legacy raw-key ownership, activation boundaries and locked-token checks. Height lookup failure or overflow returns 500 rather than guessing. It does **not** change consensus semantics or remove ownership validation.

The patch adds two Rust regression tests covering legacy keys, canonical owners before/at activation, an unrelated signer, a contract-owned token, invalid address, missing activation and unavailable/overflowed height. Patch applicability and whitespace checks passed against the exact source commit. **Rust/Cargo is absent from this workstation: the Rust tests have not been compiled or executed here.** Your node developer must run them before deployment.

```sh
# In the rougechain-node checkout at the inspected commit (review if HEAD has moved):
git apply --check /path/to/0001-canonical-nft-rest-ownership.patch
git apply /path/to/0001-canonical-nft-rest-ownership.patch
git apply --check /path/to/0002-native-nft-submission-txid.patch
git apply /path/to/0002-native-nft-submission-txid.patch
cd core
cargo test -p quantum-vault-daemon nft_rest_owner
cargo test -p quantum-vault-daemon nft_marketplace_royalty_to_a_splitter_contract_is_credited_and_split
```

Use the node project's normal package-specific CI too. Its workspace deliberately disallows building the daemon through `--workspace` because prover feature unification changes the build. These artifacts are proposed patches; no running node has been modified.

## Transaction receipt usability fix

The native transfer, burn and lock success responses omit `txId`. In contrast, player-signed contract calls return the canonical hash of the encoded transaction. This is source-confirmed; the blocked transfer never reached this response live.

Apply the separate [0002-native-nft-submission-txid.patch](../node-patch/0002-native-nft-submission-txid.patch) after patch 0001. It adds `compute_single_tx_hash(&tx)` to the three responses. It does not alter the transaction, signature, fee or consensus state. Successful acceptance still must be followed by receipt and resulting-state verification. A missing response must remain an uncertain persisted intent, not a reason to make a new signature and repeat payment. For robust recovery, add an indexed lookup by verified signed-envelope identity or idempotency key in a later node change; a raw signature hash is not the canonical transaction hash.

## Acceptance gate after the operator fixes the node

1. Test HTTP transfer, burn and lock using disposable tokens held at both raw public-key and canonical address forms. An unrelated signer must receive 403. Locked transfer must remain rejected. Check pre-activation behavior in local tests.
2. Run Veilfall's resumable `node scripts/market-smoke.mjs --issuer-file .chain-secrets/issuer.json` on testnet. Require successful reserve/deposit/activate, one winning buyer under contention, exact integer seller/treasury payout deltas, failed duplicate/under/over/self purchases, seller-only cancel and cancelled late-deposit recovery.
3. Run the API smoke and wallet browser flow. Verify each transaction's exact signed payload, successful execution, reported finality and resulting NFT ownership before importing or changing game entitlements.
4. Keep `ROUGECHAIN_MARKET_TRADING_ENABLED=false` until these pass. Measure activate/buy/cancel gas then; the present 3,000,000 cap has only been validated for reservation. Do not increase it speculatively.

## Further changes needed before valuable assets

**Atomic escrow entry:** add approved NFT pull scoped to a contract or native `transfer_and_call` with authenticated depositor, collection/token, listing ID and price bound to the same transaction. Failed invocation must roll back the NFT transfer. Current reservation → native deposit → activation spans three transactions and cannot eliminate a stale-reservation/off-market-transfer race. The VM cannot prove who made an unsolicited deposit. This also makes recovery of arbitrary mistaken deposits unsafe without an admin seizure power, which Veilfall intentionally does not have.

**Price usability:** reservation alone currently costs 2.738283 test XRGE plus the native deposit's 1 XRGE, before activation. Expose reliable fee estimates and assess storage/signature gas costs for ordinary item sales. Fee subsidies, if added later, require an explicit budget and abuse limits; they do not create sustainable player earnings.

**Verifiable settlement:** expose a pinned network capability/version response and independently verifiable receipt/state proofs. The current game checks the operator node's receipt and state and reported finalized height. That should not be represented as independent finality verification.

These are separate priorities: patch 0001 removes the observed testnet blocker; patch 0002 makes native settlement observable; atomic escrow entry and proven settlement are prerequisites for a stronger valuable-asset deployment.
