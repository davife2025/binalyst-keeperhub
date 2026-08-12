# Session 2 — Celo payments agent → KeeperHub

Changed:
- lib/celo/client.ts   — sendCELO/sendToken/sendCUSD/approveToken/swapViaMento now via safeWrite; constructor no longer takes a privateKey
- lib/celo/erc8004.ts  — registerAgent() now via safeWrite instead of client.getWallet()

Requires session 1 (lib/keeperhub/client.ts).
No route currently instantiates CeloClient — wire it up wherever the Celo
payments agent's API route lives when that's built.
