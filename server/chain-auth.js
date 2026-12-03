import { createSignInMessage, verifySignIn, pubkeyToAddress } from '@rougechain/sdk';

export const TESTNET_CHAIN_ID = 'rougechain-devnet-1';
export const CHALLENGE_TTL_MS = 5 * 60_000;
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
export const randomId = () => hex(crypto.getRandomValues(new Uint8Array(24)));
export async function sha256Text(value) { return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))); }
export function checkedOrigin(origin) {
  const url = new URL(origin);
  if (url.origin !== origin || (!['https:'].includes(url.protocol) && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) throw Error('Invalid application origin.');
  return url;
}
export async function createWalletChallenge({ origin, address, publicKey, accountId, now = Date.now() }) {
  const url = checkedOrigin(origin);
  if (publicKey !== undefined) {
    if (!/^[a-f0-9]{3904}$/i.test(publicKey)) throw Error('Invalid ML-DSA-65 public key.');
    const derived = await pubkeyToAddress(publicKey.toLowerCase());
    if (address && derived !== address) throw Error('Wallet address does not match its key.');
    address = derived;
  }
  if (typeof address !== 'string' || !/^rouge1[a-z0-9]{40,80}$/.test(address)) throw Error('Invalid RougeChain wallet address.');
  if (typeof accountId !== 'string' || !accountId) throw Error('Account is required.');
  const nonce = randomId();
  const expiresAt = now + CHALLENGE_TTL_MS;
  const message = createSignInMessage({
    domain: url.host, address, uri: `${origin}/api/chain/link`,
    statement: 'Link this wallet to your Veilfall account. This does not authorize transfers or spending.',
    chainId: TESTNET_CHAIN_ID, nonce,
    issuedAt: new Date(now).toISOString(), expirationTime: new Date(expiresAt).toISOString(),
    resources: [`${origin}/account/${encodeURIComponent(accountId)}`],
  });
  return { id: randomId(), account_id: accountId, address, message, nonce, expires_at: expiresAt, consumed_at: null };
}
export async function verifyWalletChallenge(challenge, signed, { origin, accountId, now = Date.now() } = {}) {
  const url = checkedOrigin(origin);
  if (!challenge || challenge.account_id !== accountId || challenge.consumed_at !== null || challenge.expires_at <= now) throw Error('Unknown, used, or expired wallet challenge.');
  if (!signed || !/^[a-f0-9]{3904}$/i.test(signed.publicKey || '') || !/^[a-f0-9]{6618}$/i.test(signed.signature || '')) throw Error('Malformed wallet signature.');
  if (signed.message !== undefined && signed.message !== challenge.message) throw Error('The signed message differs from the server challenge.');
  const result = await verifySignIn({
    message: challenge.message, publicKey: signed.publicKey, signature: signed.signature,
    expectedDomain: url.host, expectedNonce: challenge.nonce, expectedChainId: TESTNET_CHAIN_ID,
    now, maxClockSkewMs: 5000, maxAgeMs: CHALLENGE_TTL_MS,
  });
  if (!result.valid) throw Error(`Wallet verification failed: ${result.error}`);
  if (result.address !== challenge.address || (signed.address && result.address !== signed.address)) throw Error('Wallet address mismatch.');
  if (result.fields.uri !== `${origin}/api/chain/link` || result.fields.resources?.[0] !== `${origin}/account/${encodeURIComponent(accountId)}`) throw Error('Wallet challenge belongs to a different application account.');
  return { address: result.address, publicKey: result.publicKey.toLowerCase(), chainId: TESTNET_CHAIN_ID };
}
