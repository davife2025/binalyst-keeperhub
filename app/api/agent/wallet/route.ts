/**
 * app/api/agent/wallet/route.ts
 *
 * Returns the KeeperHub-managed org wallet address for the BSC trading
 * agent. Replaces the old client-side "generate/import a private key"
 * flow — Binalyst no longer generates, stores, or handles a signing key
 * for this agent. The wallet itself is provisioned and secured by
 * KeeperHub's Turnkey integration.
 */

import { NextRequest, NextResponse } from 'next/server'
import { NetworkTWAKClient }         from '@/lib/twak/networkClient'
import { type Network }              from '@/lib/twak/networks'
import { rateLimit }                 from '@/lib/rateLimit'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for') ?? 'unknown'
  const rl = rateLimit(`agent-wallet:${ip}`, 'market')
  if (!rl.allowed) return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 })

  try {
    const network = (req.nextUrl.searchParams.get('network') as Network) || 'testnet'
    const client   = new NetworkTWAKClient(network)
    const address  = await client.ready()

    return NextResponse.json({ success: true, address, network, executionLayer: 'keeperhub' })
  } catch (err: any) {
    console.error('[agent/wallet]', err.message)
    return NextResponse.json({ success: false, error: err.message }, { status: 500 })
  }
}
