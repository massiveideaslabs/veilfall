/** RougeChain read-only integration. This module never signs, mints, or transfers. */
export const ROUGECHAIN = Object.freeze({
  name: 'RougeChain', chainId: 'rougechain-mainnet-1',
  apiUrl: 'https://api.rougechain.io',
  docsUrl: 'https://docs.rougechain.io/advanced/smart-contracts',
  statusUrl: 'https://docs.rougechain.io/status',
  explorerUrl: 'https://rougechain.io/explorer',
});
export async function getChainStatus({ fetchImpl = globalThis.fetch, timeoutMs = 6000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`${ROUGECHAIN.apiUrl}/api/stats`, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    const stats = await response.json();
    const height = stats.network_height ?? stats.height;
    if (stats.chain_id !== ROUGECHAIN.chainId || !Number.isSafeInteger(height) || height < 0) throw Error('Unexpected chain response');
    return {
      online: true, status: 'online', chainId: stats.chain_id, height,
      finalizedHeight: Number.isSafeInteger(stats.finalized_height) ? stats.finalized_height : null,
      checkedAt: new Date().toISOString(),
      message: 'Live network status · Read only',
    };
  } catch {
    return { online: false, status: 'unavailable', chainId: ROUGECHAIN.chainId, height: null, finalizedHeight: null, checkedAt: new Date().toISOString(), message: 'Network status unavailable. Your local realm remains playable.' };
  } finally { clearTimeout(timer); }
}
export const readChainStatus = getChainStatus;
