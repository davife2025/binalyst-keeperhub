/**
 * lib/keeperhub/chains.ts
 *
 * Chain IDs for every EVM chain Binalyst executes on through KeeperHub.
 * KeeperHub is EVM-only — see the note at the bottom for chains that
 * cannot be migrated.
 */

export const KEEPERHUB_CHAIN_ID = {
  ETHEREUM:         1,
  SEPOLIA:          11155111,
  BSC:              56,
  BSC_TESTNET:      97,
  BASE:             8453,
  ARBITRUM:         42161,
  POLYGON:          137,
  CELO:             42220,
  CELO_ALFAJORES:   44787,
  MANTLE:           5000,
  MANTLE_SEPOLIA:   5003,
  XLAYER:           196,
  XLAYER_TESTNET:   195,
} as const

export type KeeperHubChainName = keyof typeof KEEPERHUB_CHAIN_ID

/**
 * NON-EVM CHAINS — NOT SUPPORTED BY KEEPERHUB
 * ─────────────────────────────────────────────
 * KeeperHub's Direct Execution API and Turnkey wallet are EVM-only
 * (https://docs.keeperhub.com/ → "KeeperHub operates on Ethereum, Base,
 * Arbitrum, Polygon, Sepolia, and additional EVM-compatible networks").
 *
 * The following chains in Binalyst are NOT EVM and cannot use KeeperHub
 * as their execution layer:
 *   - Sui      (lib/sui/*)      — Move VM, object-owned model
 *   - Stellar  (lib/stellar/*)  — Stellar Consensus Protocol / Soroban
 *
 * These keep their existing local-signing implementations. If the
 * hackathon submission needs a single execution layer story, scope the
 * entry to the EVM agents (BSC trading agent, Celo payments agent,
 * Mantle/identity agent, X Layer) and describe Sui/Stellar as separate,
 * non-KeeperHub integrations rather than claiming KeeperHub coverage
 * there.
 */
export const NON_EVM_CHAINS_NOT_ON_KEEPERHUB = ['sui', 'stellar'] as const
