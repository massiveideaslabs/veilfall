# Veilfall marketplace on RougeChain testnet

## Release status

**Deployed and locally tested; live trading is blocked by the node's native NFT ownership admission bug.** A seller's reservation executed successfully. The next native NFT deposit was rejected with HTTP 403 even though the signer controls the token's recorded `rouge1` owner. No NFT entered escrow and no buyer payment was submitted. The game must keep `ROUGECHAIN_MARKET_TRADING_ENABLED=false` until the node fix and complete live acceptance tests pass.

See [the developer handoff](ROUGECHAIN-NFT-BLOCKER.md), [captured live evidence](../contracts/marketplace/smoke.json), and [deployment fingerprint](../contracts/marketplace/deployment.json). These are operator-node observations, not independent cryptographic state proofs.

| Property | Pinned value |
| --- | --- |
| API | `https://testnet.rougechain.io/api` |
| Chain ID | `rougechain-devnet-1` |
| Escrow contract | `7a646a240ff8381635d693205b1fd9933a16dc3a` |
| WASM SHA-256 | `da332a2c826173f11bda70081309931ac3848c3b5a460abdcd0ea7e9fb828dc8` |
| Approved relic collection | `col:389d22319506c832:VFR` |
| Relic issuer contract | `389d22319506c8323dc68ad87d5320fca07e8059` |
| Legacy treasury (original contract) | `rouge166p0jlgnc5jy3fmpklxpeelsm80ksewxd0q5ra4e4p4hdass7ewqed093y` |
| Original deployed contract fee | Immutable 500 basis points (5%) |
| Replacement contract fee | 0%; sellers receive the full sale price |
| Price range | 1,000–1,000,000,000,000 integer quanta |

One XRGE is 1,000,000,000 quanta. Testnet XRGE and these synthetic relics have no promised cash redemption. Historical fee counters remain in the legacy ABI and stay at zero for the replacement contract; volume counters are decimal strings and must use integer arithmetic. Per-sale numbers fit JavaScript's safe integer range. Listing count is capped at 100,000 so aggregate counters remain within signed 64-bit bounds.

## Ownership and signing workflow

1. **Reserve:** the seller signs `reserve_listing`. The contract verifies the token is currently owned by the seller's canonical address, then fixes the seller, token and exact price.
2. **Deposit:** after verifying the reservation's successful receipt and current ownership, the same seller signs the native `nft_transfer` to this escrow address. This is a separate transaction with a separate network fee.
3. **Activate:** after verifying the deposit's receipt and actual NFT custody, the seller signs `activate_listing`. Buyers can purchase only active listings whose NFT remains in escrow.
4. **Buy:** a different linked wallet signs `buy` with exact attached XRGE quanta. One contract execution sends the NFT to the buyer, pays the seller the full price and marks the listing sold. A second buyer cannot purchase the same listing.
5. **Cancel/recover:** the seller may cancel an unsold listing. If the contract holds that token for this current reservation it returns the NFT. Calling cancellation again can recover a deposit that arrived after cancellation.

The game prepares exact expiring intents, verifies player wallet signatures, stores the signed transaction before submission, and checks the indexed signed payload, successful receipt, reported finality and resulting state before recording settlement. Wallet private keys never go to the game server. The issuer does not sign player sales or supply their purchase payments.

### Fees and affordability

The marketplace fee is zero. Seller proceeds equal the full price. Participants still pay RougeChain network transaction fees separately.

Listing needs three signatures and three network fees. The measured live reservation used 1,824,855 gas, submitted with a 2,738,283 cap, costing **2.738283 test XRGE**. A native deposit currently costs **1 test XRGE**. Activation and purchase gas have not been measured live because the deposit is blocked. The application caps each contract call at 3,000,000 gas and must show its quote before signing. These network fees can exceed an item's asking price; small-value listings are not presently economical. Gas charges are based on the signed gas limit, not only consumed gas. An included failed call may charge gas while leaving its attached payment with the buyer; an HTTP preflight refusal does not submit a transaction.

## Contract ABI

Every mutation includes `network: 'rougechain-devnet-1'` and `contract: '<this escrow address>'`. Listing IDs are exactly 64 lowercase hexadecimal characters. Token IDs and prices are JSON integers. Methods except `buy` reject nonzero attachments.

| Method | Arguments beyond network/contract | Authorization and result |
| --- | --- | --- |
| `reserve_listing` | `listingId`, `tokenId`, `price` | Current token owner; records immutable reservation. Same ID and same parameters return the existing record. Conflicting reuse rejects. |
| native `nft_transfer` | `collectionId`, `tokenId`, `to` | Seller wallet; destination is escrow. This is a node transaction, not a contract method. |
| `activate_listing` | `listingId` | Seller only; requires current reservation and custody. |
| `buy` | `listingId`; attach `{symbol:'XRGE',amount:price}` | Exact payment, no self-purchase, active current listing and custody. Terminal sold state. |
| `cancel_listing` | `listingId` | Seller only. Unsold cancellation; current pointer required to recover custody. |

Read-only methods:

| Method | Arguments | Return |
| --- | --- | --- |
| `info` | `{}` | Immutable policy, listing count, completed-sales count and decimal-string volume/fee counters. |
| `listing` | `{listingId}` | Record or `{listingId,exists:false}`. |
| `token_listing` | `{tokenId}` | Current reservation record or `{tokenId,exists:false}`. |
| `listing_page` | `{cursor:0,limit:20}` | `{listings,nextCursor,total}`; cursor is an integer index, limit 1–20, final cursor null. |

Individual records contain `listingId`, `tokenId`, `collection`, `seller`, `sellerKey`, `price`, `fee`, `sellerProceeds`, `status`, `buyer`, `createdAt`, `soldAt`, `network`, `exists`, `escrowed`, and `active`. Page rows omit the large raw public key. `seller` and `buyer` use canonical addresses. `status` is `reserved`, `active`, `sold`, `cancelled`, or `superseded`. `escrowed` is calculated from current NFT custody and the current reservation pointer, never a saved boolean. A historical burned token cannot break pagination.

Events use topics `reserved`, `activated`, `sold`, and `cancelled`; their data includes the record, `listingId` and `operation` (`reserve`, `activate`, `buy`, `cancel`). Events aid discovery; they do not replace receipt, signature or state verification. A repeat identical reservation can return its state without a second event, so recovery must also use the indexed transaction.

## Security boundaries and known limitations

- There is no owner/admin withdrawal, price mutation, collection replacement, treasury change or admin NFT seizure. Contract-owned custody may leave only through seller cancellation or exact-price purchase.
- Native transfers cannot atomically bind a deposit to a reservation, price or depositor. The VM exposes current NFT owner but not authenticated deposit provenance. A stale reservation can survive an off-market ownership change; the prior seller must not retain authority over a later owner's deposit. The UI and server check fresh ownership and reservation before signing, but cannot eliminate this race at consensus level. **Use no valuable assets until an atomic NFT transfer-and-call or approved-pull primitive binds the depositor and listing in one transaction.**
- Never send an NFT directly to escrow without the seller's current confirmed reservation. Unsolicited deposits, deposits to a sold reservation, or assets from another collection can become unrecoverable. No admin rescue key exists. Cancelled late deposits are recoverable only while that cancelled reservation remains the token's current pointer; superseded reservations cannot seize new custody.
- Multi-account wash trading cannot be eliminated by rejecting a same-wallet purchase. Sale volume is a diagnostic counter, not proof of economic demand. No trading-volume rewards or guaranteed yield are issued.
- The client trusts the pinned operator node for chain identity, receipts, current ownership and reported finality. Network/domain fields constrain this application; they do not independently prove node consensus or prevent every cross-network replay before RougeChain's chain-domain enforcement activates.
- Atomic payment/NFT rollback follows RougeChain's documented staged execution. Real WASM tests simulate staged host effects and injected failures; the deployed buy path has **not** been exercised because the deposit is blocked. This is not an independent security audit.

RougeChain sources: [smart-contract host ABI](https://docs.rougechain.io/advanced/smart-contracts), [XRGE custody](https://docs.rougechain.io/advanced/contract-xrge-custody), [contract API](https://docs.rougechain.io/api-reference/smart-contracts), and [official marketplace reference](https://github.com/cyberdreadx/rougechain-node/blob/a80f890582d60a130e13d4529ae9d12775d8d4db/contracts/nft_marketplace/src/lib.rs).

## Build, test, deploy and resume

```sh
node --test tests/market-contract.test.js
node scripts/market-build.mjs --issuer-file .chain-secrets/issuer.json
node scripts/market-deploy.mjs --issuer-file .chain-secrets/issuer.json
# Only after the node fixes are verified; synthetic testnet assets only:
node scripts/market-smoke.mjs --issuer-file .chain-secrets/issuer.json
```

The test harness runs the compiled WASM and checks wrong signer/domain/deployment, immutable IDs, stale cancellation, exact payment, no self-purchase, one settlement, full seller payout, zero marketplace fee, staged rollback on NFT/seller failure, late-deposit recovery, malformed prices and memory-bounded pagination. Seven tests currently pass. Live smoke is resumable through ignored `.chain-secrets` files; it must end with a successful report, exact payout deltas, a single buyer, cancellation and late-deposit recovery before trading is enabled.

An earlier empty test deployment, `2a9163dc02bde70f0502c006fa0701875a6c45a6`, is retired because an implementation error passed hex text instead of raw public-key bytes to `host_pqc_pubkey_to_address`. The current WASM and tests correct that ABI use. This was a game-contract bug, distinct from the native node REST rejection. Its deployment record is retained for traceability; never configure clients to use it.


## Fee-free replacement

The original contract at the address above is immutable and retains its 5% fee policy. The source now builds a zero-fee replacement contract. Deployment writes to `contracts/marketplace/deployment-fee-free.json`, preserving the original record. It has not been deployed. Trading remains disabled until the replacement is deployed, its new address and code hash are configured, and the full live acceptance procedure passes.
