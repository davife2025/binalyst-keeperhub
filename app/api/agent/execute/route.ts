/**
 * app/api/agent/execute/route.ts
 *
 * Execution layer: KeeperHub.
 * No private key is accepted here — the agent trades from the org's
 * KeeperHub Turnkey-managed wallet (KEEPERHUB_API_KEY env var). Every
 * live swap runs KeeperHub's documented safe first-write sequence:
 * simulate -> broadcast with an idempotency key -> poll to a terminal
 * status -> return the verified receipt.
 */

import { NextRequest, NextResponse }  from 'next/server'
import { ethers }                     from 'ethers'
import {
  ELIGIBLE_TOKENS,
  USDT_BSC_ADDRESS,
  PANCAKE_ROUTER,
  checkCompetitionGuardrails,
} from '@/lib/twak/client'
import { NetworkTWAKClient }          from '@/lib/twak/networkClient'
import { safeWrite, genIdempotencyKey } from '@/lib/keeperhub/client'
import { KEEPERHUB_CHAIN_ID }           from '@/lib/keeperhub/chains'
import { rateLimit } from '@/lib/rateLimit'

export const dynamic     = 'force-dynamic'
export const maxDuration = 30

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for') ?? 'unknown'
  const rl = rateLimit(`execute:${ip}`, 'trade')
  if (!rl.allowed) return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 })

  try {
    const body = await req.json()
    const {
      symbol,
      action,
      amountUSDT,
      portfolioUSD,
      drawdownPct,
      tradesToday,
      totalTrades,
      daysElapsed,
      maxPerTradePct,
      slippagePct,
      dryRun = true,
      idempotencyKey,
    } = body

    if (!symbol)      return NextResponse.json({ error: 'symbol required' },     { status: 400 })
    if (!action)      return NextResponse.json({ error: 'action required' },     { status: 400 })
    if (!amountUSDT)  return NextResponse.json({ error: 'amountUSDT required' }, { status: 400 })

    // ── Guardrail check ──────────────────────────────────────────────────
    const guardrail = checkCompetitionGuardrails({
      symbol,
      portfolioUSD:   portfolioUSD   ?? 100,
      drawdownPct:    drawdownPct    ?? 0,
      tradesToday:    tradesToday    ?? 0,
      totalTrades:    totalTrades    ?? 0,
      daysElapsed:    daysElapsed    ?? 0,
      tradeAmountUSD: amountUSDT,
      maxPerTradePct: maxPerTradePct ?? 15,
      slippagePct:    slippagePct    ?? 1.0,
    })

    if (!guardrail.allowed) {
      return NextResponse.json({
        success: false, blocked: true,
        reason:  guardrail.reason,
        warning: guardrail.warning,
      })
    }

    const token = ELIGIBLE_TOKENS[symbol]
    if (!token) {
      return NextResponse.json({
        success: false,
        reason:  `${symbol} not in known BSC address map.`,
      })
    }

    // KeeperHub-managed org wallet — resolves the "to"/"from" address, no key held here
    const client = new NetworkTWAKClient('mainnet')
    await client.ready()

    // ── Build swap path ──────────────────────────────────────────────────
    const path = action === 'BUY'
      ? [USDT_BSC_ADDRESS, token.address]
      : [token.address, USDT_BSC_ADDRESS]

    // ── Compute amounts ─────────────────────────────────────────────────
    const slip = (slippagePct ?? 1.0) / 100
    let amountInWei:     bigint
    let amountOutMinWei: bigint

    if (action === 'BUY') {
      amountInWei = ethers.parseUnits(amountUSDT.toFixed(6), 18)

      const routerAbi = ['function getAmountsOut(uint amountIn, address[] calldata path) view returns (uint[] memory amounts)']
      const provider  = new ethers.JsonRpcProvider('https://bsc-dataseed1.binance.org')
      const router    = new ethers.Contract(PANCAKE_ROUTER, routerAbi, provider)
      const amounts   = await router.getAmountsOut(amountInWei, path)
      const expected  = amounts[amounts.length - 1] as bigint
      amountOutMinWei = BigInt(Math.floor(Number(expected) * (1 - slip)))
    } else {
      const tokenPrice = await client.getTokenPriceUSDT(token.address, token.decimals)
      if (tokenPrice === 0) {
        return NextResponse.json({ success: false, reason: `Could not fetch price for ${symbol}` })
      }
      const tokenQty  = amountUSDT / tokenPrice
      amountInWei     = ethers.parseUnits(tokenQty.toFixed(token.decimals), token.decimals)
      amountOutMinWei = ethers.parseUnits((amountUSDT * (1 - slip)).toFixed(6), 18)
    }

    // ── Dry run — just report the intended trade, nothing sent to KeeperHub ─
    if (dryRun) {
      return NextResponse.json({
        success:  true,
        dryRun:   true,
        symbol, action, amountUSDT,
        amountInWei:     amountInWei.toString(),
        amountOutMinWei: amountOutMinWei.toString(),
        path,
        warning: guardrail.warning,
        message: `Dry run: ${action} $${amountUSDT} of ${symbol} — valid.`,
      })
    }

    // ── Live execution via KeeperHub ────────────────────────────────────────
    const spendToken = action === 'BUY' ? USDT_BSC_ADDRESS : token.address
    const key = idempotencyKey ?? genIdempotencyKey('trade')

    await client.approveToken(spendToken, PANCAKE_ROUTER, amountInWei * BigInt(2))

    const swapAbi = JSON.stringify([{
      type: 'function', name: 'swapExactTokensForTokens', stateMutability: 'nonpayable',
      inputs: [
        { name: 'amountIn', type: 'uint256' },
        { name: 'amountOutMin', type: 'uint256' },
        { name: 'path', type: 'address[]' },
        { name: 'to', type: 'address' },
        { name: 'deadline', type: 'uint256' },
      ],
      outputs: [{ name: 'amounts', type: 'uint256[]' }],
    }])

    const result = await safeWrite('contract-call', {
      contractAddress: PANCAKE_ROUTER,
      chainId:          KEEPERHUB_CHAIN_ID.BSC,
      functionName:     'swapExactTokensForTokens',
      functionArgs:     JSON.stringify([
        amountInWei.toString(),
        amountOutMinWei.toString(),
        path,
        client.address,
        Math.floor(Date.now() / 1000) + 300,
      ]),
      abi: swapAbi,
    }, { idempotencyKey: key })

    return NextResponse.json({
      success:  result.success,
      dryRun:   false,
      symbol, action, amountUSDT,
      txHash:   result.txHash,
      bscScan:  result.txHash ? `https://bscscan.com/tx/${result.txHash}` : null,
      sponsored: result.sponsored,
      warning:  guardrail.warning,
      message:  result.success
        ? `${action} $${amountUSDT} of ${symbol} executed via KeeperHub. Tx: ${result.txHash}`
        : `Swap failed: ${result.error ?? 'check BSC gas and liquidity.'}`,
    })
  } catch (err: any) {
    console.error('[execute]', err.message)
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
