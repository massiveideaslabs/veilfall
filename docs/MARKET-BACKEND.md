# Veilfall marketplace and ownership service

The marketplace is restricted to RougeChain testnet, the pinned Veilfall relic collection, and the pinned escrow deployment. Player wallets authorize every transaction. The game issuer never receives player private keys and does not sign trades on a player's behalf. Native account authentication, same-origin JSON checks, request-size limits, and endpoint throttles remain enforced by `server/api.js`.

## Current live constraint

**Trading is disabled by default.** The running RougeChain native NFT transfer route rejects our contract-minted NFTs because their owner is a canonical `rouge1…` address and the route compares it to the signing public-key hex. A real API run linked two wallets, minted token 7, and confirmed a listing reservation, then failed at native escrow deposit with HTTP 403. No escrow deposit or purchase completed. See `MARKET-API-SMOKE.json` and `ROUGECHAIN-NFT-BLOCKER.md`.

`ROUGECHAIN_MARKET_TRADING_ENABLED` must equal the literal string `true` to allow new reserve, deposit, activate, or buy intents and broadcasts. Current publication leaves it disabled. Cancellation, recovery of already-broadcast transactions, listing reads, and ownership importing remain available. Do not enable trading until the node repair and complete live smoke pass. The compiled contract tests exercise atomic purchases and rollback, but they do not replace a live successful trade.

## Contracts and wallet review

The relic deployment is configured through the existing `ROUGECHAIN_CONTRACT_ADDRESS`, `ROUGECHAIN_CONTRACT_CODE_HASH`, and issuer public-key bindings. The new escrow deployment uses `ROUGECHAIN_MARKET_CONTRACT_ADDRESS` and `ROUGECHAIN_MARKET_CONTRACT_CODE_HASH`; its deployer is pinned to the same public key. A policy read checks the collection, network, zero marketplace fee, and 1,000–1,000,000,000,000 quanta price range before creating intents.

RougeChain currently has no NFT pull approval. Selling therefore uses three explicit wallet approvals:

1. Reserve the token and immutable price while the seller still owns it.
2. Transfer that exact NFT to the reserved escrow contract.
3. Activate the deposited listing.

Buying uses an exact attached XRGE amount. Cancellation is a separate seller authorization. The contract enforces full seller payout and item transfer together. There is no game-gold payment bridge. At very low prices, network fees can exceed the trade price; the review displays the network fee ceiling separately and the seller proceeds.

The backend's intent includes the complete unsigned payload, network, sender, destination, method, arguments, attachment, gas limit, timestamp, nonce and expiry. The linked wallet's ML-DSA signature must cover those exact fields. Modified recipient, amount, network, method, or extra fields are rejected. Exact signed bytes are accepted only if they round-trip without duplicate keys or ambiguous JSON and verify against the linked public key. No wallet login proof authorizes a transfer.

## Durable transaction lifecycle

`market_intents` stores account-scoped intent IDs, immutable request/review JSON, signed envelopes, transaction IDs, attempts and leases. Signed bytes commit before the network call. Concurrent workers acquire random fenced leases; a replaced worker cannot update the newer result. Retries reuse the same authorization. Expired authorizations are never re-signed automatically.

States are `prepared`, `signed`, `submitting`, `submitted`, `uncertain`, `confirmed`, or `failed`. A submitted transaction is confirmed only after fetching its exact signed payload, verifying its signature against the original intent, checking a successful matching execution receipt and reported finality, and reconciling the escrow record. A failed mined transaction never becomes a successful trade. Subsequent legitimate transfers do not invalidate historical sale evidence; equipment ownership is always checked separately.

Lost contract-call responses can be recovered from matching contract events and then verified against the exact signed transaction. The automatic event scan is bounded to the latest 100 events. An explicit transaction ID can recover older or native-transfer submissions through `/api/market/observe` or `/settle`; a hash for another authorization is rejected. Unknown native deposit outcomes stay uncertain until their exact transaction is found. If the node explicitly accepts a native transfer but omits a transaction ID, its intent stays submitted and is never automatically broadcast again; a canonical transaction hash is required for recovery. There is no automatic new-signature fallback.

The service checks sanctuary status when preparing an intent, accepting a new signature, and immediately before a new broadcast. Cancellation and receipt recovery remain available during an expedition. These checks are not an atomic lock spanning a blockchain and the game database.

## Imported equipment

`nft_entitlements` has one canonical key per network, approved collection and token ID. Importing requires the account's linked wallet to own the live NFT. The service checks the issuer deployment, NFT creator, collection, token, template, reward ID, receipt hash, and the original contract reward record. Stats and item names come from the game's trusted recipe catalog; NFT metadata cannot inject combat power.

The importer checks reported finality before and after its reads and requires an unchanged tip. A newer ownership observation cannot be replaced by an older height, nor by a different owner at the same height. SQLite account/entitlement/room compare-and-swap guards make the local transfer atomic and retryable.

A transferred imported replica is removed from the former local account and unequipped. An original minted item remains as an encumbered provenance record, but is unequipped and cannot be used without current ownership. If a former owner is in an expedition, importing atomically evicts that player and clears their room membership, avoiding continued use of cached equipment stats. Returning a token to its original crafter reuses the original item ID instead of creating a second replica. Repeated imports cannot duplicate equipment.

Imported items cannot be sold to the NPC merchant, reminted, or converted to game gold. Ownership gates reject revoked imports before equip, room entry, and reward-producing actions. Manual reconciliation removes transferred imported items while in the sanctuary. Empty equipment slots are valid. Historical listing metadata tolerates burned NFTs without hiding the trade history.

The RPC still exposes current state rather than a cryptographically authenticated ownership snapshot. A transfer between a successful ownership read and a later game action remains a cross-system timing boundary. Valuable production requires equipment session escrow or a precisely defined entitlement window. The game makes no atomic ownership-lock claim.

## API

| Route | Purpose |
| --- | --- |
| `GET /api/market/status` | Capabilities, disabled reason, linked wallet, wallet relics, recent intents, seller listings, on-chain volume/fee counters |
| `GET /api/market/listings?cursor=0` | Bounded contract listing page with cursor |
| `GET /api/market/listing?listingId=…` | Direct listing recovery/history lookup |
| `POST /api/market/import` `{tokenId}` | Verify ownership and import canonical equipment |
| `POST /api/market/reconcile` `{}` | Remove revoked imported equipment in the sanctuary |
| `POST /api/market/intent` | Prepare `reserve`, `deposit`, `activate`, `buy`, or `cancel` for wallet review |
| `POST /api/market/submit` `{intentId,signed}` | Validate and persist the reviewed wallet authorization, then submit it |
| `POST /api/market/settle` `{intentId,txId?}` | Recover or check the existing intent |
| `POST /api/market/observe` `{intentId,txId}` | Reconcile a known transaction against the exact reviewed intent |

`priceQuanta` is a decimal integer string. There are one billion quanta per XRGE. Intent signatures expire after four minutes. Native NFT deposits disclose a one-test-XRGE network fee; contract calls use a measured estimate with headroom and a three-million-gas maximum. No marketplace request may attach a mainnet payment.

## Storage and checks

Migration `drizzle/0001_daily_blizzard.sql` adds the entitlement and intent tables and indexes; the original applied migration is unchanged. Apply migrations once and in order. Runtime wallets and smoke databases stay under ignored `.chain-secrets/`.

`node --test tests/market-api.test.js` covers canonical import, metadata forgery, duplicate import, ownership revocation, old-owner eviction, original-owner return, stale ownership reads, network failure, price limits and zero fee, exact ML-DSA authorization, ambiguous JSON rejection, concurrent and stale workers, lost responses, failed receipts, wrong transaction hashes, burned history and the default-disabled trade gate.

After the node repair, use `node scripts/market-api-smoke.mjs --issuer-file .chain-secrets/issuer.json --verify-node-fix` only with the dedicated testnet issuer. The explicit flag enables trading solely inside the isolated test harness; it does not change hosted runtime configuration. This script uses synthetic crafting resources and two generated test wallets, and never opens hosted player data. Existing uncertain authorizations must be reconciled before restarting a trade with a fresh signature.
