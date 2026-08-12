/**
 * app/api/agent/register/route.ts
 * Registers the KeeperHub-managed agent wallet in the BSC competition contract.
 *
 * Execution layer: KeeperHub. No private key is accepted or held here —
 * registration executes through KeeperHub's Direct Execution API using
 * the org's Turnkey-managed wallet (KEEPERHUB_API_KEY).
 */

import { NextRequest, NextResponse } from 'next/server'
import { NetworkTWAKClient }         from '@/lib/twak/networkClient'
import { type Network }              from '@/lib/twak/networks'
import { rateLimit }                 from '@/lib/rateLimit'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for') ?? 'unknown'
  const rl = rateLimit(`agent-reg:${ip}`, 'default')
  if (!rl.allowed) return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 })

  try {
    const { network = 'mainnet' } = await req.json().catch(() => ({}))
    const client = new NetworkTWAKClient(network as Network)

    const already = await client.isRegistered()
    if (already) {
      return NextResponse.json({
        success: true,
        already: true,
        address: client.address,
        message: 'Agent already registered for competition.',
      })
    }

    const result = await client.registerForCompetition()
    return NextResponse.json({
      success:  result.success,
      address:  client.address,
      txHash:   result.txHash,
      message:  result.message,
      bscScan:  result.txHash
        ? `https://bscscan.com/tx/${result.txHash}`
        : null,
    })
  } catch (err: any) {
    console.error('[agent/register]', err.message)
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
