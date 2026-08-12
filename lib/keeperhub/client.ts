/**
 * lib/keeperhub/client.ts
 *
 * KeeperHub Direct Execution API client — the shared onchain execution layer
 * for every EVM chain in Binalyst (BSC, Celo, Mantle, X Layer, ...).
 *
 * This replaces local private-key signing (ethers.Wallet + AGENT_PRIVATE_KEY)
 * with KeeperHub's Turnkey-secured, org-scoped wallet. Binalyst never holds a
 * signing key for these chains — every write follows the documented
 * "safe first-write sequence":
 *
 *   1. POST with `simulate: true`  — estimate gas, catch reverts, nothing signed
 *   2. Same body, no `simulate`, + a fresh `Idempotency-Key` header — broadcasts
 *   3. Poll GET /api/execute/{executionId}/status until `completed`/`failed`,
 *      honoring the `X-Poll-Interval-Hint` response header
 *
 * Docs: https://docs.keeperhub.com/api/direct-execution
 */

const KEEPERHUB_API_BASE = process.env.KEEPERHUB_API_BASE || 'https://app.keeperhub.com'

// ─────────────────────────────────────────────────────────────────────────────
// Auth + low-level fetch
// ─────────────────────────────────────────────────────────────────────────────

function apiKey(): string {
  const key = process.env.KEEPERHUB_API_KEY
  if (!key) {
    throw new Error(
      'KEEPERHUB_API_KEY is not set. Create an organization API key at ' +
      'app.keeperhub.com → Settings → API Keys → Organisation, then set ' +
      'KEEPERHUB_API_KEY in your environment.'
    )
  }
  return key
}

export class KeeperHubError extends Error {
  status: number
  code?: string
  body: any
  constructor(message: string, status: number, body: any) {
    super(message)
    this.name = 'KeeperHubError'
    this.status = status
    this.code = body?.code
    this.body = body
  }
}

async function khFetch(
  path: string,
  init: RequestInit & { idempotencyKey?: string } = {}
): Promise<{ body: any; pollHint: number | null; status: number; ok: boolean }> {
  const headers: Record<string, string> = {
    'Authorization': `Bearer ${apiKey()}`,
    'Content-Type':  'application/json',
    ...((init.headers as Record<string, string>) ?? {}),
  }
  if (init.idempotencyKey) headers['Idempotency-Key'] = init.idempotencyKey

  const res = await fetch(`${KEEPERHUB_API_BASE}${path}`, { ...init, headers })
  const pollHintHeader = res.headers.get('X-Poll-Interval-Hint')

  let body: any = null
  try { body = await res.json() } catch { /* empty/non-JSON body */ }

  // 400 with a decoded revert is a *successful* simulate call that found a
  // problem — the caller (simulateTransfer/simulateContractCall) wants that
  // body, not an exception. Every other non-2xx is a hard error.
  const isSimulateRevert = res.status === 400 && body?.status === 'simulated'
  if (!res.ok && !isSimulateRevert) {
    const msg = body?.error || body?.revertReason || body?.detail || `KeeperHub request failed (${res.status})`
    throw new KeeperHubError(msg, res.status, body)
  }

  return {
    body,
    pollHint: pollHintHeader !== null ? Number(pollHintHeader) : null,
    status: res.status,
    ok: res.ok,
  }
}

export function genIdempotencyKey(prefix = 'bnlst'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

// ─────────────────────────────────────────────────────────────────────────────
// Chains
// ─────────────────────────────────────────────────────────────────────────────

export interface KeeperHubChain {
  chainId: number
  name: string
  isEnabled: boolean
  isTestnet: boolean
}

export async function listChains(): Promise<KeeperHubChain[]> {
  const { body } = await khFetch('/api/chains', { method: 'GET' })
  return body?.chains ?? body ?? []
}

/** Throws a clear error if a chainId is not enabled on this org's KeeperHub account. */
export async function assertChainEnabled(chainId: number): Promise<void> {
  const chains = await listChains().catch(() => null)
  if (!chains) return // don't hard-fail on a flaky /api/chains — let the real call surface the error
  const chain = chains.find(c => c.chainId === chainId)
  if (!chain) {
    throw new Error(`Chain ${chainId} is not available on KeeperHub for this organization.`)
  }
  if (!chain.isEnabled) {
    throw new Error(`Chain ${chainId} (${chain.name}) is disabled for this KeeperHub organization.`)
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Org wallet (Turnkey-managed — Binalyst never sees the key)
// ─────────────────────────────────────────────────────────────────────────────

export async function getOrgWalletAddress(): Promise<string> {
  const { body } = await khFetch('/api/user/wallet', { method: 'GET' })
  const address = body?.walletAddress
  if (!address) {
    throw new Error(
      'No KeeperHub wallet configured for this organization yet. ' +
      'Set one up at app.keeperhub.com, or POST /api/integrations/wallet.'
    )
  }
  return address as string
}

export interface WalletBalance {
  chainId: number
  tokenAddress?: string
  symbol: string
  balance: string
  balanceFormatted?: string
  usdValue?: number
}

export async function getWalletBalances(chainId?: number): Promise<WalletBalance[]> {
  const qs = chainId ? `?chainId=${chainId}` : ''
  const { body } = await khFetch(`/api/user/wallet/balances${qs}`, { method: 'GET' })
  return body?.balances ?? body ?? []
}

// ─────────────────────────────────────────────────────────────────────────────
// Simulation result (shared shape for transfer + contract-call)
// ─────────────────────────────────────────────────────────────────────────────

export interface SimulateResult {
  success: boolean
  wouldRevert: boolean
  gasEstimate?: string
  simulatedReturnValue?: any
  revertReason?: string
  code?: string          // e.g. 'insufficient_balance'
  from?: string
  raw: any
}

function normalizeSimulate(body: any): SimulateResult {
  return {
    success:               !!body?.success,
    wouldRevert:           !!body?.wouldRevert,
    gasEstimate:           body?.gasEstimate,
    simulatedReturnValue:  body?.simulatedReturnValue,
    revertReason:          body?.revertReason ?? body?.error,
    code:                  body?.code,
    from:                  body?.from,
    raw:                   body,
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Transfer Funds  (POST /api/execute/transfer)
// ─────────────────────────────────────────────────────────────────────────────

export interface TransferParams {
  chainId: number
  recipientAddress: string
  amount: string              // human-readable units, e.g. "0.1"
  tokenAddress?: string       // omit for native transfer
  tokenConfig?: string        // JSON string, e.g. {"decimals":18,"symbol":"USDC"}
  gasLimitMultiplier?: string
}

export async function simulateTransfer(params: TransferParams): Promise<SimulateResult> {
  const { body } = await khFetch('/api/execute/transfer', {
    method: 'POST',
    body: JSON.stringify({ ...params, simulate: true }),
  })
  return normalizeSimulate(body)
}

export interface BroadcastResult {
  executionId?: string
  status: string
  transactionHash?: string
  transactionLink?: string
  result?: any
}

export async function executeTransfer(params: TransferParams, idempotencyKey?: string): Promise<BroadcastResult> {
  const { body } = await khFetch('/api/execute/transfer', {
    method: 'POST',
    idempotencyKey: idempotencyKey ?? genIdempotencyKey('transfer'),
    body: JSON.stringify(params),
  })
  return body as BroadcastResult
}

// ─────────────────────────────────────────────────────────────────────────────
// Call Smart Contract  (POST /api/execute/contract-call)
// ─────────────────────────────────────────────────────────────────────────────

export interface ContractCallParams {
  contractAddress: string
  chainId: number
  functionName: string
  functionArgs?: string   // JSON array string, e.g. '["0x...", "1000"]'
  abi?: string             // JSON string; auto-fetched from explorer if omitted
  value?: string           // decimal ether-units string, for payable functions
  gasLimitMultiplier?: string
}

export async function simulateContractCall(params: ContractCallParams): Promise<SimulateResult> {
  const { body } = await khFetch('/api/execute/contract-call', {
    method: 'POST',
    body: JSON.stringify({ ...params, simulate: true }),
  })
  return normalizeSimulate(body)
}

export async function executeContractCall(params: ContractCallParams, idempotencyKey?: string): Promise<BroadcastResult> {
  const { body } = await khFetch('/api/execute/contract-call', {
    method: 'POST',
    idempotencyKey: idempotencyKey ?? genIdempotencyKey('call'),
    body: JSON.stringify(params),
  })
  return body as BroadcastResult
}

// ─────────────────────────────────────────────────────────────────────────────
// Check and Execute  (POST /api/execute/check-and-execute)
// ─────────────────────────────────────────────────────────────────────────────

export interface CheckAndExecuteParams {
  contractAddress: string
  chainId: number
  functionName: string
  functionArgs?: string
  abi?: string
  condition: { operator: 'eq' | 'neq' | 'gt' | 'lt' | 'gte' | 'lte'; value: string }
  action: ContractCallParams
}

export async function executeCheckAndExecute(params: CheckAndExecuteParams, idempotencyKey?: string) {
  const { body } = await khFetch('/api/execute/check-and-execute', {
    method: 'POST',
    idempotencyKey: idempotencyKey ?? genIdempotencyKey('check'),
    body: JSON.stringify(params),
  })
  return body as { executed: boolean; executionId?: string; status?: string; condition: any }
}

// ─────────────────────────────────────────────────────────────────────────────
// Execution status polling
// ─────────────────────────────────────────────────────────────────────────────

export interface ExecutionReceipt {
  hash: string
  chainId: number
  verified: boolean
  receiptStatus: 'success' | 'reverted' | 'safe_inner_failure' | 'not_found' | 'timeout'
  blockNumber?: number
  gasUsed?: string
}

export interface ExecutionStatus {
  executionId: string
  status: 'pending' | 'running' | 'completed' | 'failed'
  type?: string
  transactionHash?: string
  transactionLink?: string
  sponsored?: boolean
  receipts?: ExecutionReceipt[]
  gasUsedWei?: string
  result?: any
  error?: string | null
}

export async function getExecutionStatus(executionId: string): Promise<ExecutionStatus & { pollHint: number | null }> {
  const { body, pollHint } = await khFetch(`/api/execute/${executionId}/status`, { method: 'GET' })
  return { ...(body as ExecutionStatus), pollHint }
}

/** Polls until the execution reaches a terminal state, honoring X-Poll-Interval-Hint. */
export async function pollExecution(executionId: string, opts: { maxWaitMs?: number } = {}): Promise<ExecutionStatus> {
  const maxWaitMs = opts.maxWaitMs ?? 60_000
  const startedAt = Date.now()

  while (true) {
    const status = await getExecutionStatus(executionId)
    if (status.status === 'completed' || status.status === 'failed') return status
    if (Date.now() - startedAt > maxWaitMs) return status

    const waitMs = status.pollHint !== null ? status.pollHint * 1000 : 2000
    await new Promise(resolve => setTimeout(resolve, Math.max(500, waitMs)))
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// safeWrite() — the one function most callers should use.
// Runs the full simulate → broadcast → poll sequence and returns a flat,
// easy-to-consume result.
// ─────────────────────────────────────────────────────────────────────────────

export interface SafeWriteResult {
  success: boolean
  txHash?: string
  txLink?: string
  executionId?: string
  sponsored?: boolean
  simulated?: SimulateResult
  error?: string
}

export async function safeWrite(
  kind: 'transfer' | 'contract-call',
  params: TransferParams | ContractCallParams,
  opts: { idempotencyKey?: string; skipSimulate?: boolean } = {}
): Promise<SafeWriteResult> {
  let simulated: SimulateResult | undefined

  if (!opts.skipSimulate) {
    simulated = kind === 'transfer'
      ? await simulateTransfer(params as TransferParams)
      : await simulateContractCall(params as ContractCallParams)

    if (simulated.wouldRevert) {
      return { success: false, error: simulated.revertReason || 'Simulation reverted', simulated }
    }
  }

  const idempotencyKey = opts.idempotencyKey ?? genIdempotencyKey(kind === 'transfer' ? 'transfer' : 'call')
  const broadcast = kind === 'transfer'
    ? await executeTransfer(params as TransferParams, idempotencyKey)
    : await executeContractCall(params as ContractCallParams, idempotencyKey)

  // Read-function contract calls resolve immediately with { result }, no executionId.
  if (!broadcast.executionId) {
    return { success: true, simulated }
  }

  const final = await pollExecution(broadcast.executionId)
  return {
    success:     final.status === 'completed',
    txHash:      final.transactionHash,
    txLink:      final.transactionLink,
    executionId: final.executionId,
    sponsored:   final.sponsored,
    simulated,
    error:       final.status === 'failed' ? (final.error ?? 'Execution failed') : undefined,
  }
}
