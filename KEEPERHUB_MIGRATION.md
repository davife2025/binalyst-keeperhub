# KeeperHub Execution Layer Migration

## What changed

Binalyst's onchain execution now runs through **KeeperHub's Direct Execution
API** instead of locally-held private keys. Every write (register, approve,
swap, transfer, ERC-8004 registration) follows KeeperHub's documented
sequence: **simulate → broadcast with an idempotency key → poll to a
terminal status**, using the org's Turnkey-secured wallet.

New shared client: `lib/keeperhub/client.ts` (+ `lib/keeperhub/chains.ts`
for chain IDs). Everything below imports from it instead of holding an
`ethers.Wallet`.

**Required env var:** `KEEPERHUB_API_KEY` (organization key from
app.keeperhub.com → Settings → API Keys). Optional: `KEEPERHUB_API_BASE` if
you're pointed at a non-default deployment.

## Fully migrated (compiles clean, no private key accepted anywhere)

| Chain | Files |
|---|---|
| **BSC — trading agent** (primary hackathon path) | `lib/twak/client.ts`, `lib/twak/networkClient.ts`, `app/api/agent/execute`, `register`, `portfolio`, `status`, `loop`, new `app/api/agent/wallet` (GET), `lib/agentStore.ts`, `components/tabs/AgentWalletTab.tsx`, `hooks/useAgentLoop.ts`, `hooks/usePortfolio.ts` |
| **Celo — payments agent** | `lib/celo/client.ts`, `lib/celo/erc8004.ts` |
| **Mantle — trading/identity agent** | `lib/mantle/client.ts`, `lib/mantle/erc8004.ts`; `lib/mantle/benchmark.ts` now returns `skipped` with an explanation (see note below) |

The old "generate / import / unlock a private key" wallet wizard is gone.
`AgentWalletTab` now just fetches the org's KeeperHub wallet address and
shows balances + registration status — nothing to back up, nothing that can
leak.

## Not migrated — needs your attention

1. **Sui and Stellar are non-EVM.** KeeperHub's execution layer is EVM-only,
   so `lib/sui/*` and `lib/stellar/*` cannot route through it and were left
   untouched. If the hackathon entry needs one consistent execution-layer
   story, scope the submission to the EVM agents (BSC / Celo / Mantle /
   X Layer) and describe Sui/Stellar separately rather than claiming
   KeeperHub coverage there. See the note in `lib/keeperhub/chains.ts`.

2. **`lib/mantle/benchmark.ts`** wrote arbitrary calldata in a zero-value
   transaction (an on-chain log, not a contract call). KeeperHub's API
   executes transfers and ABI-described contract calls, not raw calldata —
   there's no clean mapping. It now safely no-ops with an explanation. Fix:
   deploy a tiny sink contract with a real `record(bytes)` function so it
   can go through `safeWrite('contract-call', ...)` like everything else.

3. **Not touched (out of scope for this pass, same pattern applies):**
   - `lib/xlayer/provider.ts` (X Layer)
   - `app/api/cap/*` (x402/CAP payment routes) and `lib/croo/usdcPayment.ts`
   - `lib/skills/byreal.ts`
   - The entire `supabase/` directory — a **separate, self-contained mirror
     deployment** with its own copies of `agentStore.ts`, the API routes,
     and `AgentWalletTab.tsx`. It needs the identical migration applied
     independently; right now it still references the removed
     `privateKey`/`encryptedKey` store fields and will fail to build.

4. **Pre-existing bugs, unrelated to this migration** (found by `tsc`, not
   introduced by it): `app/api/zk/verify/route.ts:50` (wrong arg count) and
   `lib/stellar/client.ts:13` (`SorobanRpc` isn't exported by the installed
   `@stellar/stellar-sdk` version).

## Verifying

```
npm install
npx tsc --noEmit
```
Only the items in "Not migrated" above should show up.
