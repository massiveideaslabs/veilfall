import { createSignedContractCall, Wallet } from '@rougechain/sdk';
import { TESTNET_CHAIN_ID } from './chain-auth.js';

export const TESTNET_API = 'https://testnet.rougechain.io/api';
export const MAX_CALL_GAS = 1_000_000; // Hard cap: 1 test XRGE, no attach/payment.
export function chainConfig(env = {}, { requireSigner = false } = {}) {
  const contract = env.ROUGECHAIN_CONTRACT_ADDRESS || '';
  const codeHash = env.ROUGECHAIN_CONTRACT_CODE_HASH || '';
  const publicKey = env.ROUGECHAIN_ISSUER_PUBLIC_KEY || '';
  // ML-DSA private keys exceed some hosting platforms' per-binding size limit.
  const privateKey = env.ROUGECHAIN_ISSUER_PRIVATE_KEY || ((env.ROUGECHAIN_ISSUER_PRIVATE_KEY_PART_1 || '') + (env.ROUGECHAIN_ISSUER_PRIVATE_KEY_PART_2 || ''));
  const configured = /^[a-f0-9]{40}$/.test(contract) && /^[a-f0-9]{64}$/.test(codeHash) && /^[a-f0-9]{3904}$/.test(publicKey);
  if (requireSigner && (!configured || !/^[a-f0-9]{8064}$/.test(privateKey))) throw Error('RougeChain testnet deployment is not configured.');
  return { api: TESTNET_API, chainId: TESTNET_CHAIN_ID, contract, codeHash, publicKey, privateKey, configured, signingEnabled: configured && /^[a-f0-9]{8064}$/.test(privateKey) };
}
export async function nodeJson(path, { method = 'GET', body, fetchImpl = fetch, timeoutMs = 10000 } = {}) {
  if (!path.startsWith('/') || path.includes('://')) throw Error('Invalid node path.');
  const response = await fetchImpl(`${TESTNET_API}${path}`, { method, headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) { const error = Error(`RougeChain returned HTTP ${response.status}.`); error.httpStatus = response.status; throw error; }
  const data = await response.json();
  if (!data || typeof data !== 'object') throw Error('Invalid RougeChain response.');
  return data;
}
export async function assertTestnet(fetchImpl = fetch) {
  const stats = await nodeJson('/stats', { fetchImpl });
  if (stats.chain_id !== TESTNET_CHAIN_ID || !Number.isSafeInteger(stats.network_height) || !Number.isSafeInteger(stats.finalized_height)) throw Error('Unexpected chain identity or height. Settlement stopped.');
  return stats;
}
export async function assertDeployment(config, fetchImpl = fetch) {
  await assertTestnet(fetchImpl);
  const result = await nodeJson(`/contract/${config.contract}`, { fetchImpl });
  const c = result.contract;
  if (!result.success || c?.address !== config.contract || c?.code_hash !== config.codeHash || c?.deployer !== config.publicKey) throw Error('Contract deployment fingerprint mismatch. Settlement stopped.');
  return c;
}
export async function queryContract(config, method, args, { caller, fetchImpl = fetch } = {}) {
  const result = await nodeJson(`/contract/${config.contract}/query`, { method: 'POST', body: { method, args, ...(caller ? { caller } : {}) }, fetchImpl });
  if (!result.success || result.error) throw Error(`Contract query failed: ${String(result.error || 'unsuccessful response').slice(0,200)}`);
  return result;
}
export async function prepareContractCall(config, method, args, fetchImpl = fetch) {
  if (!['mint_item', 'checkpoint'].includes(method)) throw Error('Method is not allowed for game settlement.');
  await assertDeployment(config, fetchImpl);
  const wallet = Wallet.fromKeys(config.publicKey, config.privateKey);
  if (!wallet.verify()) throw Error('Issuer keypair is invalid.');
  const preview = await queryContract(config, method, args, { caller: config.publicKey, fetchImpl });
  if (!Number.isSafeInteger(preview.gasUsed) || preview.gasUsed < 0) throw Error('Invalid gas estimate.');
  const gas = Math.ceil(preview.gasUsed * 1.5) + 1000;
  if (gas > MAX_CALL_GAS) throw Error('Contract call exceeds the configured testnet fee cap.');
  const signed = createSignedContractCall({ publicKey: config.publicKey, privateKey: config.privateKey, chainId: TESTNET_CHAIN_ID }, config.contract, method, args, gas);
  if (signed.payload.chainId !== TESTNET_CHAIN_ID || signed.payload.attach !== undefined) throw Error('Invalid signed settlement domain.');
  return signed;
}
export async function submitSignedCall(config, signed, fetchImpl = fetch) {
  if (signed?.payload?.chainId !== TESTNET_CHAIN_ID || signed.payload.from !== config.publicKey || signed.public_key !== config.publicKey || signed.payload.contractAddr !== config.contract || signed.payload.attach !== undefined || !['mint_item', 'checkpoint'].includes(signed.payload.method) || signed.payload.gasLimit > MAX_CALL_GAS) throw Error('Stored transaction does not match this deployment.');
  await assertDeployment(config, fetchImpl);
  const result = await nodeJson('/v2/contract/execute', { method: 'POST', body: signed, fetchImpl });
  if (!result.success || !/^[a-f0-9]{64}$/.test(result.txId || '')) throw Error(`Transaction was not accepted: ${String(result.error || 'missing transaction ID').slice(0,200)}`);
  return { txId: result.txId };
}
export function validateExecutionReceipt(receipt, txId, stats, config) {
  if (!receipt || receipt.tx_hash !== txId || receipt.tx_type !== 'contract_call' || receipt.from !== config.publicKey || !Number.isSafeInteger(receipt.block_height) || receipt.block_height < 0 || !/^[a-f0-9]{64}$/.test(receipt.block_hash || '')) throw Error('Receipt identity mismatch.');
  if (receipt.status !== 'Success') throw Error('The transaction did not execute successfully.');
  if (stats.chain_id !== TESTNET_CHAIN_ID || !Number.isSafeInteger(stats.finalized_height) || stats.finalized_height < receipt.block_height) return false;
  return true;
}
export async function reconcileJob(config, job, fetchImpl = fetch) {
  const args = JSON.parse(job.payload);
  await assertDeployment(config, fetchImpl);
  const stats = await assertTestnet(fetchImpl);
  const method = job.kind === 'item' ? 'reward' : 'checkpoint_receipt';
  const queried = await queryContract(config, method, { reward_id: args.reward_id }, { fetchImpl });
  const value = queried.returnData;
  if (!value?.exists) return { confirmed: false, reason: 'Contract receipt is not present yet.' };
  if (value.rewardId !== args.reward_id || value.owner !== args.owner || value.network !== TESTNET_CHAIN_ID) throw Error('Recorded reward identity mismatch.');
  if (job.kind === 'item' && (value.template !== args.template || value.receiptHash !== args.receipt_hash || !Number.isSafeInteger(value.tokenId) || value.tokenId <= 0 || value.collection !== `col:${config.contract.slice(0,16)}:VFR`)) throw Error('Recorded NFT metadata mismatch.');
  if (job.kind === 'checkpoint' && (value.sequence !== args.sequence || value.stateHash !== args.character_hash)) throw Error('Recorded character checkpoint mismatch.');
  let txId = job.tx_id;
  if (!txId) {
    // Recover a lost submit response from a matching on-chain event, never submit a second reward blindly.
    const events = await nodeJson(`/contract/${config.contract}/events?limit=100`, { fetchImpl });
    const match = events.events?.find(e => { try { const data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; return e.contract_addr === config.contract && data?.rewardId === args.reward_id && data?.owner === args.owner; } catch { return false; } });
    txId = match?.tx_hash;
  }
  if (!/^[a-f0-9]{64}$/.test(txId || '')) return { confirmed: false, reason: 'State exists but its successful transaction receipt is not found. Manual reconciliation required.' };
  const response = await nodeJson(`/tx/${txId}/receipt`, { fetchImpl });
  const receipt = response.receipt;
  if (!validateExecutionReceipt(receipt, txId, stats, config)) return { confirmed: false, txId, reason: 'Execution is present; waiting for reported finality.' };
  if (job.kind === 'item') {
    const ownership = await nodeJson(`/nft/token/${encodeURIComponent(value.collection)}/${value.tokenId}`, { fetchImpl });
    // The running node returns the token directly; tolerate SDK envelope variants too.
    const nft = ownership.nft || ownership.token || ownership;
    if (!nft || nft.collection_id !== value.collection || Number(nft.token_id) !== value.tokenId || nft.owner !== args.owner || nft.creator !== config.contract || nft.attributes?.rewardId !== args.reward_id || nft.attributes?.receiptHash !== args.receipt_hash || nft.attributes?.template !== args.template) throw Error('NFT ownership or provenance does not match the earned-item recipient.');
  }
  return { confirmed: true, txId, value, blockHeight: receipt.block_height, verification: 'operator-node receipt and state; not an independent state proof' };
}
