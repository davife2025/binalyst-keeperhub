# Session 1 — KeeperHub core infra + BSC execution layer

New:
- lib/keeperhub/client.ts   — shared Direct Execution API client (simulate → broadcast → poll, idempotency)
- lib/keeperhub/chains.ts   — chain ID map + note on non-EVM chains KeeperHub can't cover
- app/api/agent/wallet/route.ts — new GET route, returns the KeeperHub org wallet address

Changed (private key removed, KeeperHub-backed writes):
- lib/twak/client.ts, lib/twak/networkClient.ts
- app/api/agent/{execute,register,portfolio,status,loop}/route.ts
- lib/agentStore.ts        — dropped privateKey/encryptedKey fields
- components/tabs/AgentWalletTab.tsx — dropped generate/import/unlock wizard
- hooks/useAgentLoop.ts, hooks/usePortfolio.ts — dropped privateKey gating

Env: requires KEEPERHUB_API_KEY. See KEEPERHUB_MIGRATION.md for full detail.

Depends on nothing else. Apply this session first — session 2 (Celo) and
session 3 (Mantle) both import from lib/keeperhub/client.ts added here.
