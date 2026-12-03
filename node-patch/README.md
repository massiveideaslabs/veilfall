# Proposed RougeChain node patches

Base: `cyberdreadx/rougechain-node` commit `a80f890582d60a130e13d4529ae9d12775d8d4db`.

Apply in order:

1. `0001-canonical-nft-rest-ownership.patch` — use the existing activation-gated consensus owner check in native NFT transfer/burn/lock REST admission; includes regression tests.
2. `0002-native-nft-submission-txid.patch` — return the canonical accepted transaction ID from those native endpoints.

Both patches passed `git apply --check` against the source base and `git diff --check`. Rust/Cargo is not installed in the authoring environment, so Rust compilation and tests remain for the node developer. No running node was changed. Full reproduction and acceptance instructions: [ROUGECHAIN-NFT-BLOCKER.md](../docs/ROUGECHAIN-NFT-BLOCKER.md).
