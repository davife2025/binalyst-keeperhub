'use client'

/**
 * components/tabs/AgentWalletTab.tsx
 *
 * Execution layer: KeeperHub.
 * The agent's BSC wallet is provisioned and secured by KeeperHub's
 * Turnkey integration (hardware-backed key storage) — Binalyst no
 * longer generates, imports, encrypts, or stores a private key for
 * this agent. This tab just loads the org's KeeperHub wallet address
 * and shows balances / registration status.
 */

import { useState, useEffect, useCallback } from 'react'
import { useAgentStore } from '@/lib/agentStore'
import { ELIGIBLE_TOKENS } from '@/lib/twak/client'

function Pill({
  label, value, color = 'var(--text)',
}: { label: string; value: string | number; color?: string }) {
  return (
    <div className="rounded-xl p-4" style={{ background: 'var(--bg2)', border: '1px solid var(--border)' }}>
      <div className="mono text-[10px] uppercase tracking-widest mb-1" style={{ color: 'var(--text3)' }}>{label}</div>
      <div className="mono text-lg font-extrabold truncate" style={{ color }}>{value}</div>
    </div>
  )
}

function StatusDot({ ok, pulse }: { ok: boolean; pulse?: boolean }) {
  return (
    <span
      className="w-2 h-2 rounded-full shrink-0"
      style={{
        background: ok ? 'var(--green)' : 'var(--text3)',
        animation: ok && pulse ? 'blink 2s infinite' : 'none',
      }}
    />
  )
}

function ErrBox({ msg }: { msg: string }) {
  return (
    <div className="mono text-xs p-3 rounded-lg"
      style={{ background: 'rgba(246,70,93,0.08)', border: '1px solid rgba(246,70,93,0.25)', color: 'var(--red)' }}>
      {msg}
    </div>
  )
}

function Spinner({ small }: { small?: boolean }) {
  const s = small ? 10 : 14
  return (
    <span className="rounded-full border-2 border-black/30 border-t-black animate-spin-slow"
      style={{ width: s, height: s, display: 'inline-block', flexShrink: 0 }} />
  )
}

export default function AgentWalletTab() {
  const {
    agentAddress, isWalletLoaded,
    bnbBalance, usdtBalance, network, setNetwork,
    setWallet, clearWallet, setBNBBalance, setUSDTBalance,
    session, updateSession,
  } = useAgentStore()

  const [connecting,    setConnecting]    = useState(false)
  const [registering,   setRegistering]   = useState(false)
  const [refreshing,    setRefreshing]    = useState(false)
  const [error,         setError]         = useState('')
  const [regResult,     setRegResult]     = useState<{ success: boolean; txHash?: string; message: string } | null>(null)
  const [copied,        setCopied]        = useState('')

  // ── Connect: fetch the org's KeeperHub wallet address ────────────────────
  const connectWallet = useCallback(async () => {
    setConnecting(true); setError('')
    try {
      const res  = await fetch(`/api/agent/wallet?network=${network}`, { cache: 'no-store' })
      const data = await res.json()
      if (!data.success) { setError(data.error ?? 'Could not reach KeeperHub'); setConnecting(false); return }
      setWallet(data.address)
    } catch (e: any) {
      setError(e.message)
    }
    setConnecting(false)
  }, [network])

  useEffect(() => { if (!isWalletLoaded) connectWallet() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Balance refresh ──────────────────────────────────────────────────────
  const refreshBalances = useCallback(async () => {
    if (!isWalletLoaded) return
    setRefreshing(true)
    try {
      const res  = await fetch('/api/agent/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ network, tokens: ['USDT', 'FDUSD', 'BNB'] }),
        cache: 'no-store',
      })
      const data = await res.json()
      if (data.success) {
        setBNBBalance(data.bnbBalance)
        setUSDTBalance(data.tokenBalances?.USDT ?? 0)
        if (data.isRegistered) updateSession({ isRegistered: true })
      }
    } catch {}
    setRefreshing(false)
  }, [isWalletLoaded, network])

  useEffect(() => {
    if (isWalletLoaded) refreshBalances()
  }, [isWalletLoaded, network]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Competition registration ─────────────────────────────────────────────
  async function handleRegister() {
    if (!isWalletLoaded) return
    setRegistering(true); setRegResult(null); setError('')
    try {
      const res  = await fetch('/api/agent/register', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ network }),
      })
      const data = await res.json()
      setRegResult({ success: data.success, txHash: data.txHash, message: data.message })
      if (data.success) updateSession({ isRegistered: true, registrationTx: data.txHash ?? '' })
    } catch (e: any) { setError(e.message) }
    setRegistering(false)
  }

  function copy(text: string, label: string) {
    navigator.clipboard.writeText(text)
    setCopied(label)
    setTimeout(() => setCopied(''), 2000)
  }

  const isRegistered = session?.isRegistered ?? false

  // ════════════════════════════════════════════════════════════════════════
  // Render
  // ════════════════════════════════════════════════════════════════════════
  return (
    <div className="max-w-3xl mx-auto px-6 py-6 flex flex-col gap-6">

      {/* Header */}
      <div>
        <h2 className="text-lg font-extrabold" style={{ color: 'var(--text)' }}>Agent Wallet</h2>
        <p className="mono text-xs mt-1" style={{ color: 'var(--text3)' }}>
          Onchain execution layer: KeeperHub · Turnkey-secured org wallet · Binalyst never holds a signing key
        </p>
      </div>

      {/* Status strip */}
      <div className="flex items-center gap-4 flex-wrap">
        {[
          { label: 'KeeperHub wallet', ok: isWalletLoaded },
          { label: 'Registered',       ok: isRegistered },
          { label: 'BNB funded',       ok: bnbBalance > 0.005 },
          { label: 'USDT ready',       ok: usdtBalance > 1 },
        ].map(s => (
          <div key={s.label} className="flex items-center gap-2 px-3 py-1.5 rounded-full"
            style={{ background: 'var(--bg2)', border: '1px solid var(--border)' }}>
            <StatusDot ok={s.ok} pulse={s.ok} />
            <span className="mono text-[10px]" style={{ color: s.ok ? 'var(--green)' : 'var(--text3)' }}>
              {s.label}
            </span>
          </div>
        ))}
      </div>

      {/* ── Not yet connected ────────────────────────────────────────────── */}
      {!isWalletLoaded && (
        <div className="rounded-xl p-6 flex flex-col gap-4" style={{ background: 'var(--bg2)', border: '1px solid var(--border)' }}>
          <div className="mono text-[10px] uppercase tracking-widest" style={{ color: 'var(--text3)' }}>
            Connect the agent wallet
          </div>
          <p className="text-sm" style={{ color: 'var(--text2)' }}>
            The trading agent signs and broadcasts through KeeperHub's Direct Execution API using
            an org wallet secured by Turnkey (hardware-backed key storage) — nothing to generate,
            back up, or unlock here. Make sure <code className="mono">KEEPERHUB_API_KEY</code> is
            set on the server, then connect.
          </p>
          {error && <ErrBox msg={error} />}
          <button onClick={connectWallet} disabled={connecting}
            className="py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2"
            style={{ background: connecting ? 'var(--bg4)' : 'var(--yellow)', color: connecting ? 'var(--text3)' : '#000' }}>
            {connecting && <Spinner />}
            {connecting ? 'Connecting to KeeperHub...' : '⚡ Connect via KeeperHub'}
          </button>
        </div>
      )}

      {/* ── Connected ─────────────────────────────────────────────────────── */}
      {isWalletLoaded && (
        <>
          {/* Network selector */}
          <div className="rounded-xl p-4" style={{ background: 'var(--bg2)', border: '1px solid var(--border)' }}>
            <div className="mono text-[10px] uppercase tracking-widest mb-3" style={{ color: 'var(--text3)' }}>
              BSC Network
            </div>
            <div className="flex gap-2">
              {(['mainnet', 'testnet'] as const).map(n => (
                <button key={n} onClick={() => { setNetwork(n); clearWallet(); setTimeout(connectWallet, 50) }}
                  className="flex-1 rounded-xl py-2.5 px-3 text-left transition-all"
                  style={{
                    background: network === n ? 'rgba(240,185,11,0.1)' : 'var(--bg3)',
                    border: `1px solid ${network === n ? 'rgba(240,185,11,0.4)' : 'var(--border)'}`,
                    cursor: 'pointer',
                  }}>
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full shrink-0"
                      style={{ background: network === n ? (n === 'mainnet' ? 'var(--green)' : 'var(--yellow)') : 'var(--text3)' }} />
                    <span className="mono text-xs font-bold"
                      style={{ color: network === n ? 'var(--yellow)' : 'var(--text2)' }}>
                      {n === 'mainnet' ? 'BSC Mainnet' : 'BSC Testnet'}
                    </span>
                    {network === n && (
                      <span className="mono text-[9px] ml-auto px-1.5 py-0.5 rounded"
                        style={{ background: 'rgba(240,185,11,0.15)', color: 'var(--yellow)' }}>
                        ACTIVE
                      </span>
                    )}
                  </div>
                  <div className="mono text-[9px] mt-0.5" style={{ color: 'var(--text3)' }}>
                    {n === 'mainnet' ? 'Real funds · chainId 56' : 'Test funds · chainId 97'}
                  </div>
                </button>
              ))}
            </div>
            {network === 'mainnet' && (
              <div className="mono text-[10px] mt-2 p-2 rounded-lg"
                style={{ background: 'rgba(14,203,129,0.07)', border: '1px solid rgba(14,203,129,0.2)', color: 'var(--green)' }}>
                Mainnet active — showing real wallet balances
              </div>
            )}
          </div>

          {/* Wallet stats */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Pill label="BNB Balance"    value={bnbBalance.toFixed(4) + ' BNB'} color={bnbBalance > 0.005 ? 'var(--green)' : 'var(--red)'} />
            <Pill label="USDT Balance"   value={'$' + usdtBalance.toFixed(2)}   color="var(--text)" />
            <Pill label="Execution"      value="KeeperHub"                      color="var(--yellow)" />
            <Pill label="Competition"    value={isRegistered ? '✓ Registered' : 'Not registered'} color={isRegistered ? 'var(--green)' : 'var(--text3)'} />
          </div>

          {/* Address card */}
          <div className="rounded-xl p-5" style={{ background: 'var(--bg2)', border: '1px solid var(--border)' }}>
            <div className="mono text-[10px] uppercase tracking-widest mb-3" style={{ color: 'var(--text3)' }}>
              KeeperHub Agent Wallet Address
            </div>
            <div className="flex items-center gap-2">
              <div className="mono text-sm flex-1 truncate px-3 py-2.5 rounded-lg"
                style={{ background: 'var(--bg3)', color: 'var(--text)' }}>
                {agentAddress}
              </div>
              <button onClick={() => copy(agentAddress, 'addr')}
                className="mono text-[10px] px-3 py-2.5 rounded-lg transition-all shrink-0"
                style={{ background: 'var(--bg3)', color: copied === 'addr' ? 'var(--green)' : 'var(--text3)', border: '1px solid var(--border)' }}>
                {copied === 'addr' ? '✓ Copied' : 'Copy'}
              </button>
              <a href={`https://bscscan.com/address/${agentAddress}`} target="_blank" rel="noreferrer"
                className="mono text-[10px] px-3 py-2.5 rounded-lg shrink-0"
                style={{ background: 'var(--bg3)', color: 'var(--text3)', border: '1px solid var(--border)' }}>
                BSCScan ↗
              </a>
            </div>
            <div className="mono text-[10px] mt-2" style={{ color: 'var(--text3)' }}>
              Fund this address with BNB (gas) and USDT (trading capital) before running the agent.
              Manage the underlying key at app.keeperhub.com — Binalyst has no access to it.
            </div>
          </div>

          {/* Registration */}
          {!isRegistered ? (
            <div className="rounded-xl p-5" style={{ background: 'var(--bg2)', border: '1px solid var(--border)' }}>
              <div className="mono text-[10px] uppercase tracking-widest mb-2" style={{ color: 'var(--text3)' }}>
                Competition Registration
              </div>
              <p className="text-sm mb-4" style={{ color: 'var(--text2)' }}>
                Register your agent wallet on the BSC competition contract to participate in live trading.
                This runs through KeeperHub's Direct Execution API: simulate → broadcast → verified receipt.
              </p>
              <div className="mono text-xs p-3 rounded-lg mb-4"
                style={{ background: 'var(--bg3)', color: 'var(--text2)' }}>
                Contract: <a href="https://bscscan.com/address/0x212c61b9b72c95d95bf29cf032f5e5635629aed5"
                  target="_blank" rel="noreferrer" style={{ color: 'var(--yellow)' }}>
                  0x212c...aed5 ↗
                </a>
              </div>

              {regResult && (
                <div className="mono text-xs p-3 rounded-lg mb-4"
                  style={{
                    background: regResult.success ? 'rgba(14,203,129,0.08)' : 'rgba(246,70,93,0.08)',
                    border: `1px solid ${regResult.success ? 'rgba(14,203,129,0.25)' : 'rgba(246,70,93,0.25)'}`,
                    color: regResult.success ? 'var(--green)' : 'var(--red)',
                  }}>
                  {regResult.message}
                  {regResult.txHash && (
                    <a href={`https://bscscan.com/tx/${regResult.txHash}`} target="_blank" rel="noreferrer"
                      className="block mt-1" style={{ color: 'var(--yellow)' }}>
                      View on BSCScan ↗
                    </a>
                  )}
                </div>
              )}

              <button onClick={handleRegister} disabled={registering || bnbBalance < 0.001}
                className="w-full py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2"
                style={{
                  background: registering || bnbBalance < 0.001 ? 'var(--bg4)' : 'var(--yellow)',
                  color: registering || bnbBalance < 0.001 ? 'var(--text3)' : '#000',
                  cursor: registering || bnbBalance < 0.001 ? 'not-allowed' : 'pointer',
                }}>
                {registering && <Spinner />}
                {registering ? 'Registering via KeeperHub...' : bnbBalance < 0.001 ? 'Fund wallet first (need BNB for gas)' : '⚡ Register for Competition'}
              </button>
            </div>
          ) : (
            <div className="rounded-xl p-4 flex items-center gap-3"
              style={{ background: 'rgba(14,203,129,0.06)', border: '1px solid rgba(14,203,129,0.2)' }}>
              <span className="text-2xl">✓</span>
              <div>
                <div className="font-semibold text-sm" style={{ color: 'var(--green)' }}>Registered for competition</div>
                {session?.registrationTx && (
                  <a href={`https://bscscan.com/tx/${session.registrationTx}`} target="_blank" rel="noreferrer"
                    className="mono text-[10px]" style={{ color: 'var(--text3)' }}>
                    Tx: {session.registrationTx.slice(0, 18)}... ↗
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Actions row */}
          <div className="flex gap-2 flex-wrap">
            <button onClick={refreshBalances} disabled={refreshing}
              className="flex items-center gap-2 px-4 py-2 rounded-lg mono text-xs transition-all"
              style={{ background: 'var(--bg2)', border: '1px solid var(--border)', color: 'var(--text2)' }}>
              {refreshing && <Spinner small />}
              {refreshing ? 'Refreshing...' : '↻ Refresh balances'}
            </button>
            <button onClick={() => { clearWallet() }}
              className="px-4 py-2 rounded-lg mono text-xs"
              style={{ background: 'rgba(246,70,93,0.06)', border: '1px solid rgba(246,70,93,0.2)', color: 'var(--red)' }}>
              Disconnect
            </button>
          </div>

          {/* Eligible tokens preview */}
          <div className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--border)' }}>
            <div className="px-4 py-3 border-b" style={{ borderColor: 'var(--border)', background: 'var(--bg2)' }}>
              <span className="mono text-[10px] uppercase tracking-widest" style={{ color: 'var(--text3)' }}>
                Eligible Tokens ({Object.keys(ELIGIBLE_TOKENS).length})
              </span>
            </div>
            <div className="flex flex-wrap gap-2 p-4" style={{ background: 'var(--bg2)' }}>
              {Object.keys(ELIGIBLE_TOKENS).map(sym => (
                <span key={sym} className="mono text-[10px] px-2 py-1 rounded"
                  style={{ background: 'var(--bg3)', color: 'var(--text2)', border: '1px solid var(--border)' }}>
                  {sym}
                </span>
              ))}
            </div>
          </div>
        </>
      )}

      {error && isWalletLoaded && <ErrBox msg={error} />}
    </div>
  )
}
