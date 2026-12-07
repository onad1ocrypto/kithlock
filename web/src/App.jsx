import React, { useMemo, useState } from 'react'
import {
  DEFAULT_REALM_PATH,
  DEFAULT_RPC_URL,
  callRealm,
  connectAdena,
  hasAdena,
  queryEval,
} from './adena.js'

const DEMO_ACTORS = [
  { id: 'owner', code: 'OWN', name: 'Alice (Owner)', addr: 'g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5' },
  { id: 'g1', code: 'G-01', name: 'Bob', addr: 'g1f4v282mwyhu29afke4vq5r2xzcm6z3ftnugcnv' },
  { id: 'g2', code: 'G-02', name: 'Carol', addr: 'g127jydsh6cms3lrtdenydxsckh23a8d6emqcvfa' },
  { id: 'g3', code: 'G-03', name: 'Dave', addr: 'g1q6jrp203fq0239pv38sdq3y3urvd6vt5azacpv' },
  { id: 'newOwner', code: 'NEW', name: 'Alice #2', addr: 'g1us8428u2a5satrlxzagqqa5m6vmuze025anjlj' },
]

function createInitialDemoState() {
  return {
    height: 1042,
    vaults: [
      {
        id: 1,
        label: 'CORE TREASURY // 01',
        owner: DEMO_ACTORS[0].addr,
        balance: 2_500_000,
        threshold: 2,
        timelockBlocks: 10,
        recoveryCount: 0,
        currentHeight: 1042,
        guardians: [DEMO_ACTORS[1].addr, DEMO_ACTORS[2].addr, DEMO_ACTORS[3].addr],
        activeProposal: {
          proposedOwner: DEMO_ACTORS[4].addr,
          initiatedBy: DEMO_ACTORS[1].addr,
          initiatedAt: 1030,
          quorumMetAt: 1036,
          executeAfter: 1046,
          remainingBlocks: 4,
          canExecute: false,
          approvals: [DEMO_ACTORS[1].addr, DEMO_ACTORS[2].addr],
        },
      },
      {
        id: 2,
        label: 'OPERATIONAL RESERVE // 02',
        owner: DEMO_ACTORS[0].addr,
        balance: 750_000,
        threshold: 2,
        timelockBlocks: 5,
        recoveryCount: 0,
        currentHeight: 1042,
        guardians: [DEMO_ACTORS[1].addr, DEMO_ACTORS[2].addr],
        activeProposal: null,
      },
    ],
  }
}

function formatGnot(ugnot) {
  return (ugnot / 1_000_000).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  })
}

function shortAddr(addr) {
  if (!addr || addr.length < 16) return addr || ''
  return `${addr.slice(0, 8)}...${addr.slice(-6)}`
}

function actorMeta(addr) {
  const found = DEMO_ACTORS.find((a) => a.addr === addr)
  if (found) return { label: found.name, code: found.code }
  return { label: shortAddr(addr), code: 'EXT' }
}

function SegmentedTimelock({ total, remaining, ready }) {
  const segments = Math.min(Math.max(total, 1), 20)
  const elapsed = Math.max(0, total - remaining)
  const filledCount = ready ? segments : Math.round((elapsed / Math.max(total, 1)) * segments)

  return (
    <div className="seg-bar" role="progressbar" aria-valuenow={elapsed} aria-valuemax={total}>
      {Array.from({ length: segments }).map((_, i) => (
        <span
          key={i}
          className={`seg-cell ${i < filledCount ? (ready ? 'ready' : 'active') : ''}`}
        />
      ))}
    </div>
  )
}

export default function App() {
  const [rpcUrl, setRpcUrl] = useState(DEFAULT_RPC_URL)
  const [realmPath, setRealmPath] = useState(DEFAULT_REALM_PATH)
  const [showSettings, setShowSettings] = useState(false)

  const [account, setAccount] = useState(null)
  const [isDemoMode, setIsDemoMode] = useState(true)
  const [demoState, setDemoState] = useState(createInitialDemoState)
  const [demoActorId, setDemoActorId] = useState('owner')
  const [liveVaults, setLiveVaults] = useState([])

  const [tab, setTab] = useState('vaults')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  const [openPanel, setOpenPanel] = useState(null)
  const [amountInput, setAmountInput] = useState('0.5')
  const [withdrawTo, setWithdrawTo] = useState('')
  const [newGuardianAddr, setNewGuardianAddr] = useState('')

  const [label, setLabel] = useState('COLD STORAGE // 03')
  const [guardiansCSV, setGuardiansCSV] = useState(
    `${DEMO_ACTORS[1].addr}, ${DEMO_ACTORS[2].addr}, ${DEMO_ACTORS[3].addr}`
  )
  const [threshold, setThreshold] = useState(2)
  const [timelock, setTimelock] = useState(10)
  const [initialGnot, setInitialGnot] = useState('1.5')

  const [recVaultId, setRecVaultId] = useState('2')
  const [recNewOwner, setRecNewOwner] = useState(DEMO_ACTORS[4].addr)

  const activeAddress = isDemoMode
    ? DEMO_ACTORS.find((a) => a.id === demoActorId)?.addr || DEMO_ACTORS[0].addr
    : account?.address || ''

  const vaults = useMemo(() => {
    if (!isDemoMode) return liveVaults
    return demoState.vaults.map((v) => {
      if (!v.activeProposal) return { ...v, currentHeight: demoState.height }
      const prop = v.activeProposal
      const rem = prop.quorumMetAt > 0 ? Math.max(0, prop.executeAfter - demoState.height) : 0
      const canExec = prop.quorumMetAt > 0 && demoState.height >= prop.executeAfter
      return {
        ...v,
        currentHeight: demoState.height,
        activeProposal: { ...prop, remainingBlocks: rem, canExecute: canExec },
      }
    })
  }, [isDemoMode, demoState, liveVaults])

  const stats = useMemo(() => {
    const totalBalance = vaults.reduce((acc, v) => acc + v.balance, 0)
    const ownedCount = vaults.filter((v) => v.owner === activeAddress).length
    const guardedCount = vaults.filter((v) => v.guardians.includes(activeAddress)).length
    const activeRecoveries = vaults.filter((v) => Boolean(v.activeProposal)).length
    const height = vaults[0]?.currentHeight || demoState.height
    return { totalBalance, ownedCount, guardedCount, activeRecoveries, height }
  }, [vaults, activeAddress, demoState.height])

  function switchTab(nextTab) {
    setTab(nextTab)
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  function flash(msg) {
    setError('')
    setStatus(msg)
  }

  function fail(msg) {
    setStatus('')
    setError(msg)
  }

  async function handleConnect() {
    flash('HANDSHAKE // Connecting to Adena Wallet...')
    try {
      const acct = await connectAdena()
      setAccount(acct)
      setIsDemoMode(false)
      flash(`SESSION ACTIVE // ${shortAddr(acct.address)}`)
      await refreshVaults(acct.address)
    } catch (e) {
      fail(e.message)
    }
  }

  async function refreshVaults(addr = account?.address) {
    if (!addr) return
    flash('SYNCING // Querying Onyx testnet RPC...')
    try {
      const raw = await queryEval(rpcUrl, realmPath, `GetVaultsForAddressJSON("${addr}")`)
      const parsed = JSON.parse(raw)
      setLiveVaults(parsed)
      setIsDemoMode(false)
      flash(`SYNC COMPLETE // ${parsed.length} vault(s) loaded from ${realmPath}`)
    } catch (e) {
      fail(`RPC query failed (${e.message}). Switch to Simulation Mode to explore locally.`)
    }
  }

  function advanceDemoBlocks(n) {
    setDemoState((prev) => ({ ...prev, height: prev.height + n }))
    flash(`CHAIN ADVANCE // +${n} block(s) → HEIGHT #${demoState.height + n}`)
  }

  function resetDemo() {
    setDemoState(createInitialDemoState())
    setDemoActorId('owner')
    setOpenPanel(null)
    flash('SIMULATOR RESET // Restored baseline state at HEIGHT #1042')
  }

  async function handleCreateVault(e) {
    e.preventDefault()
    const guardians = guardiansCSV
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const ugnotAmt = Math.round(Number(initialGnot || 0) * 1_000_000)

    if (guardians.length === 0) return fail('At least 1 guardian address is required.')
    if (threshold < 1 || threshold > guardians.length) {
      return fail(`Threshold M must be between 1 and ${guardians.length}.`)
    }

    if (isDemoMode) {
      if (guardians.includes(activeAddress)) {
        return fail('Owner address cannot also be registered as a guardian.')
      }
      const nextId = demoState.vaults.length + 1
      const newVault = {
        id: nextId,
        label: label.trim() || `VAULT // 0${nextId}`,
        owner: activeAddress,
        balance: Math.max(0, ugnotAmt),
        threshold: Number(threshold),
        timelockBlocks: Number(timelock),
        recoveryCount: 0,
        currentHeight: demoState.height,
        guardians,
        activeProposal: null,
      }
      setDemoState((prev) => ({ ...prev, vaults: [...prev.vaults, newVault] }))
      flash(`VAULT DEPLOYED // #0${nextId} (${newVault.label}) armed in simulator.`)
      setTab('vaults')
      return
    }

    if (!account) return fail('Connect Adena Wallet first.')
    flash('BROADCASTING // Deploying CreateVault on Onyx...')
    try {
      const send = ugnotAmt > 0 ? `${ugnotAmt}ugnot` : ''
      await callRealm({
        realmPath,
        func: 'CreateVault',
        args: [label, guardians.join(','), threshold, timelock],
        send,
        caller: account.address,
      })
      flash('CONFIRMED // Vault deployed on Onyx testnet.')
      await refreshVaults(account.address)
      setTab('vaults')
    } catch (err) {
      fail(err.message)
    }
  }

  async function handleDeposit(vaultId) {
    const ugnotAmt = Math.round(Number(amountInput || 0) * 1_000_000)
    if (ugnotAmt <= 0) return fail('Enter a positive GNOT amount.')

    if (isDemoMode) {
      setDemoState((prev) => ({
        ...prev,
        vaults: prev.vaults.map((v) =>
          v.id === vaultId ? { ...v, balance: v.balance + ugnotAmt } : v
        ),
      }))
      setOpenPanel(null)
      return flash(`DEPOSIT RECORDED // +${formatGnot(ugnotAmt)} GNOT → VAULT #${vaultId}`)
    }

    flash(`BROADCASTING // Depositing ${formatGnot(ugnotAmt)} GNOT...`)
    try {
      await callRealm({
        realmPath,
        func: 'Deposit',
        args: [vaultId],
        send: `${ugnotAmt}ugnot`,
        caller: account.address,
      })
      setOpenPanel(null)
      flash('CONFIRMED // Deposit credited on-chain.')
      await refreshVaults()
    } catch (err) {
      fail(err.message)
    }
  }

  async function handleWithdraw(vaultId) {
    const ugnotAmt = Math.round(Number(amountInput || 0) * 1_000_000)
    const to = (withdrawTo || activeAddress).trim()
    if (ugnotAmt <= 0) return fail('Enter a positive GNOT amount.')

    if (isDemoMode) {
      const target = vaults.find((v) => v.id === vaultId)
      if (!target) return fail('Vault not found.')
      if (target.owner !== activeAddress) return fail('ACCESS DENIED // Only current owner can withdraw.')
      if (ugnotAmt > target.balance) return fail('INSUFFICIENT BALANCE // Exceeds vault funds.')
      setDemoState((prev) => ({
        ...prev,
        vaults: prev.vaults.map((v) =>
          v.id === vaultId ? { ...v, balance: v.balance - ugnotAmt } : v
        ),
      }))
      setOpenPanel(null)
      return flash(`WITHDRAWAL EXECUTED // -${formatGnot(ugnotAmt)} GNOT → ${actorMeta(to).label}`)
    }

    flash(`BROADCASTING // Withdrawing ${formatGnot(ugnotAmt)} GNOT...`)
    try {
      await callRealm({
        realmPath,
        func: 'Withdraw',
        args: [vaultId, to, ugnotAmt],
        caller: account.address,
      })
      setOpenPanel(null)
      flash('CONFIRMED // Withdrawal settled on-chain.')
      await refreshVaults()
    } catch (err) {
      fail(err.message)
    }
  }

  async function handleAddGuardian(vaultId) {
    const g = newGuardianAddr.trim()
    if (!g) return fail('Enter a valid g1... guardian address.')

    if (isDemoMode) {
      const target = vaults.find((v) => v.id === vaultId)
      if (target.owner !== activeAddress) return fail('ACCESS DENIED // Owner signature required.')
      if (target.activeProposal) return fail('LOCKED // Cannot mutate guardians during active recovery.')
      if (target.guardians.includes(g) || g === target.owner) {
        return fail('DUPLICATE // Address already registered on this vault.')
      }
      setDemoState((prev) => ({
        ...prev,
        vaults: prev.vaults.map((v) =>
          v.id === vaultId ? { ...v, guardians: [...v.guardians, g] } : v
        ),
      }))
      setNewGuardianAddr('')
      return flash(`GUARDIAN ADDED // ${actorMeta(g).label} enrolled on VAULT #${vaultId}`)
    }

    await runLiveAction('AddGuardian', [vaultId, g])
    setNewGuardianAddr('')
  }

  async function handleRemoveGuardian(vaultId, g) {
    if (isDemoMode) {
      const target = vaults.find((v) => v.id === vaultId)
      if (target.owner !== activeAddress) return fail('ACCESS DENIED // Owner signature required.')
      if (target.activeProposal) return fail('LOCKED // Cannot mutate guardians during active recovery.')
      if (target.guardians.length - 1 < target.threshold) {
        return fail('POLICY VIOLATION // Remaining guardians cannot drop below threshold M.')
      }
      setDemoState((prev) => ({
        ...prev,
        vaults: prev.vaults.map((v) =>
          v.id === vaultId
            ? { ...v, guardians: v.guardians.filter((item) => item !== g) }
            : v
        ),
      }))
      return flash(`GUARDIAN REVOKED // ${actorMeta(g).label} removed from VAULT #${vaultId}`)
    }

    await runLiveAction('RemoveGuardian', [vaultId, g])
  }

  async function runLiveAction(func, args) {
    if (!account) return fail('Connect Adena Wallet first.')
    flash(`BROADCASTING // Calling ${func}...`)
    try {
      await callRealm({ realmPath, func, args, caller: account.address })
      flash(`CONFIRMED // ${func} finalized on Onyx.`)
      await refreshVaults(account.address)
    } catch (err) {
      fail(err.message)
    }
  }

  async function handleRecoveryAction(func, vaultId, newOwnerArg) {
    const id = Number(vaultId)
    if (!isDemoMode) {
      const args = func === 'InitiateRecovery' ? [id, newOwnerArg] : [id]
      return runLiveAction(func, args)
    }

    const v = vaults.find((item) => item.id === id)
    if (!v) return fail(`Vault #${id} not found.`)

    if (func === 'InitiateRecovery') {
      if (!v.guardians.includes(activeAddress)) {
        return fail('GUARDIAN REQUIRED // Switch simulator role to a guardian of this vault.')
      }
      if (v.activeProposal) return fail('CONFLICT // Recovery proposal already active.')
      if (!newOwnerArg || newOwnerArg === v.owner) {
        return fail('INVALID TARGET // Proposed owner must differ from current owner.')
      }
      const quorumMet = 1 >= v.threshold
      const proposal = {
        proposedOwner: newOwnerArg,
        initiatedBy: activeAddress,
        initiatedAt: demoState.height,
        quorumMetAt: quorumMet ? demoState.height : 0,
        executeAfter: quorumMet ? demoState.height + v.timelockBlocks : 0,
        approvals: [activeAddress],
      }
      setDemoState((prev) => ({
        ...prev,
        vaults: prev.vaults.map((item) =>
          item.id === id ? { ...item, activeProposal: proposal } : item
        ),
      }))
      setTab('vaults')
      return flash(`RECOVERY INITIATED // VAULT #${id} proposed → ${actorMeta(newOwnerArg).label}`)
    }

    if (func === 'ApproveRecovery') {
      if (!v.guardians.includes(activeAddress)) {
        return fail('GUARDIAN REQUIRED // Switch simulator role to a guardian.')
      }
      if (!v.activeProposal) return fail('No active recovery proposal on this vault.')
      if (v.activeProposal.approvals.includes(activeAddress)) {
        return fail('ALREADY SIGNED // Switch to another guardian to add a signature.')
      }
      const nextApprovals = [...v.activeProposal.approvals, activeAddress]
      const metNow = v.activeProposal.quorumMetAt === 0 && nextApprovals.length >= v.threshold
      const updated = {
        ...v.activeProposal,
        approvals: nextApprovals,
        quorumMetAt: metNow ? demoState.height : v.activeProposal.quorumMetAt,
        executeAfter: metNow ? demoState.height + v.timelockBlocks : v.activeProposal.executeAfter,
      }
      setDemoState((prev) => ({
        ...prev,
        vaults: prev.vaults.map((item) =>
          item.id === id ? { ...item, activeProposal: updated } : item
        ),
      }))
      return flash(`SIGNATURE ADDED // Quorum ${nextApprovals.length}/${v.threshold} on VAULT #${id}`)
    }

    if (func === 'CancelRecovery') {
      if (v.owner !== activeAddress) {
        return fail('OWNER REQUIRED // Switch simulator role to the current Owner to veto.')
      }
      if (!v.activeProposal) return fail('No active recovery to cancel.')
      setDemoState((prev) => ({
        ...prev,
        vaults: prev.vaults.map((item) =>
          item.id === id ? { ...item, activeProposal: null } : item
        ),
      }))
      return flash(`VETO EXECUTED // Owner aborted recovery proposal on VAULT #${id}.`)
    }

    if (func === 'ExecuteRecovery') {
      if (!v.activeProposal) return fail('No active recovery proposal.')
      if (
        !v.guardians.includes(activeAddress) &&
        activeAddress !== v.activeProposal.proposedOwner
      ) {
        return fail('UNAUTHORIZED // Switch to a Guardian or the Proposed New Owner to execute.')
      }
      if (v.activeProposal.quorumMetAt === 0) return fail('QUORUM PENDING // Need more approvals.')
      if (demoState.height < v.activeProposal.executeAfter) {
        return fail(
          `TIMELOCK ACTIVE // ${v.activeProposal.executeAfter - demoState.height} block(s) left. Click "+5 BLK" to advance height.`
        )
      }
      const nextOwner = v.activeProposal.proposedOwner
      setDemoState((prev) => ({
        ...prev,
        vaults: prev.vaults.map((item) =>
          item.id === id
            ? {
                ...item,
                owner: nextOwner,
                activeProposal: null,
                recoveryCount: item.recoveryCount + 1,
              }
            : item
        ),
      }))
      return flash(`KEY TRANSFERRED // VAULT #${id} ownership now belongs to ${actorMeta(nextOwner).label}.`)
    }
  }

  return (
    <>
      <div className="bg-video-wrap" aria-hidden="true">
        <video
          className="bg-video"
          src="/bg-animation.mp4"
          autoPlay
          loop
          muted
          playsInline
        />
        <div className="bg-video-scrim" />
      </div>

      <div className="shell">
      {/* LEFT TACTICAL SIDEBAR */}
      <aside className="rail">
        <div className="rail-top">
          <div className="brand-lockup">
            <img
              src="/kithlock-mark.png"
              alt="KithLock Shield Emblem"
              className="brand-mark-img"
            />
            <div className="brand-text-col">
              <img
                src="/kithlock-wordmark.png"
                alt="KithLock"
                className="brand-wordmark-img"
              />
              <div className="brand-sub">GUARDIAN RECOVERY OS</div>
            </div>
          </div>

          <div className="telemetry-box">
            <div className="tele-row">
              <span>NETWORK</span>
              <span className={isDemoMode ? 'txt-amber' : 'txt-lime'}>
                {isDemoMode ? 'SIM // LOCAL' : 'ONYX-1'}
              </span>
            </div>
            <div className="tele-row">
              <span>BLOCK</span>
              <span className="txt-cyan">#{stats.height}</span>
            </div>
            <div className="tele-row">
              <span>ALERT</span>
              <span className={stats.activeRecoveries > 0 ? 'txt-amber' : 'txt-lime'}>
                {stats.activeRecoveries > 0 ? `${stats.activeRecoveries} ACTIVE` : 'NOMINAL'}
              </span>
            </div>
          </div>

          <nav className="rail-nav" aria-label="Main navigation">
            <button
              type="button"
              className={`nav-item ${tab === 'vaults' ? 'active' : ''}`}
              onClick={() => switchTab('vaults')}
            >
              <span className="nav-idx">01</span>
              <span className="nav-label">VAULTS</span>
              <span className="nav-count">{vaults.length}</span>
            </button>
            <button
              type="button"
              className={`nav-item ${tab === 'create' ? 'active' : ''}`}
              onClick={() => switchTab('create')}
            >
              <span className="nav-idx">02</span>
              <span className="nav-label">DEPLOY VAULT</span>
            </button>
            <button
              type="button"
              className={`nav-item ${tab === 'guardian' ? 'active' : ''}`}
              onClick={() => switchTab('guardian')}
            >
              <span className="nav-idx">03</span>
              <span className="nav-label">GUARDIAN OPS</span>
            </button>
            <button
              type="button"
              className={`nav-item ${tab === 'howto' ? 'active' : ''}`}
              onClick={() => switchTab('howto')}
            >
              <span className="nav-idx">04</span>
              <span className="nav-label">HOW TO USE</span>
            </button>
          </nav>
        </div>

        <div className="rail-bottom">
          <div className="identity-card">
            <div className="id-head">
              <span className={`pulse-dot ${isDemoMode ? 'amber' : 'lime'}`} />
              <span>{isDemoMode ? 'SIMULATED KEY' : 'ADENA WALLET'}</span>
            </div>
            <div className="id-addr">{shortAddr(activeAddress) || 'DISCONNECTED'}</div>
            <div className="id-actions">
              {isDemoMode ? (
                <button className="cyber-btn primary full" onClick={handleConnect}>
                  {hasAdena() ? 'CONNECT ADENA' : 'LINK ADENA WALLET'}
                </button>
              ) : (
                <>
                  <button className="cyber-btn ghost full" onClick={() => refreshVaults()}>
                    SYNC ONYX RPC
                  </button>
                  <button className="cyber-btn subtle full" onClick={() => setIsDemoMode(true)}>
                    SWITCH TO DEMO
                  </button>
                </>
              )}
              <button
                className="cyber-btn subtle full"
                onClick={() => setShowSettings((s) => !s)}
              >
                {showSettings ? 'CLOSE RPC CONFIG' : 'RPC / REALM CONFIG'}
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* MAIN COMMAND VIEWPORT */}
      <main className="viewport">
        {/* TOP HEADER & METRICS */}
        <header className="hero-strip">
          <div>
            <div className="eyebrow">
              PROTOCOL // GNO.LAND M-OF-N CUSTODY
            </div>
            <h1 className="hero-title">
              {tab === 'vaults' && 'Smart Vault Command'}
              {tab === 'create' && 'Deploy Protected Vault'}
              {tab === 'guardian' && 'Guardian Recovery Ops'}
              {tab === 'howto' && 'How KithLock Works'}
            </h1>
          </div>

          <div className="hero-metrics">
            <div className="metric-block">
              <span className="metric-k">TOTAL PROTECTED</span>
              <span className="metric-v">
                {formatGnot(stats.totalBalance)} <small>GNOT</small>
              </span>
            </div>
            <div className="metric-divider" />
            <div className="metric-block">
              <span className="metric-k">OWNED / GUARDED</span>
              <span className="metric-v">
                {stats.ownedCount} <small>/</small> {stats.guardedCount}
              </span>
            </div>
          </div>
        </header>

        {/* COLLAPSIBLE RPC SETTINGS */}
        {showSettings && (
          <section className="cyber-panel settings-box">
            <div className="panel-label">NETWORK CONFIGURATION // ONYX TESTNET</div>
            <div className="grid-2">
              <label className="field">
                <span>RPC ENDPOINT</span>
                <input value={rpcUrl} onChange={(e) => setRpcUrl(e.target.value)} />
              </label>
              <label className="field">
                <span>REALM PATH</span>
                <input value={realmPath} onChange={(e) => setRealmPath(e.target.value)} />
              </label>
            </div>
          </section>
        )}

        {/* INTERACTIVE SIMULATION RIBBON */}
        {isDemoMode && (
          <section className="sim-ribbon">
            <div className="sim-header">
              <div className="sim-title">
                <span className="tag-amber">INTERACTIVE SANDBOX</span>
                <span>Switch identities &amp; advance blocks to test recovery live</span>
              </div>
              <div className="sim-steppers">
                <button className="cyber-btn sm ghost" onClick={() => advanceDemoBlocks(1)}>
                  +1 BLK
                </button>
                <button className="cyber-btn sm cyan-outline" onClick={() => advanceDemoBlocks(5)}>
                  +5 BLK
                </button>
                <button className="cyber-btn sm subtle" onClick={resetDemo}>
                  RESET
                </button>
              </div>
            </div>
            <div className="actor-row">
              {DEMO_ACTORS.map((actor) => (
                <button
                  key={actor.id}
                  className={`actor-chip ${demoActorId === actor.id ? 'active' : ''}`}
                  onClick={() => setDemoActorId(actor.id)}
                >
                  <span className="actor-code">{actor.code}</span>
                  <span>{actor.name}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* SYSTEM LOG / ALERTS */}
        {status && (
          <div className="sys-toast info">
            <span className="toast-prefix">&gt;_</span>
            <span>{status}</span>
          </div>
        )}
        {error && (
          <div className="sys-toast error">
            <span className="toast-prefix">ERR</span>
            <span>{error}</span>
          </div>
        )}

        {/* TAB 01: VAULTS */}
        {tab === 'vaults' && (
          <section className="stack">
            {vaults.length === 0 ? (
              <div className="cyber-panel empty-state">
                <div className="panel-label">NO ACTIVE VAULTS</div>
                <p>No vaults found for this key. Deploy your first protected vault to begin.</p>
                <button className="cyber-btn primary" onClick={() => setTab('create')}>
                  + DEPLOY VAULT
                </button>
              </div>
            ) : (
              vaults.map((v) => {
                const prop = v.activeProposal
                const isOwner = v.owner === activeAddress
                const isGuardian = v.guardians.includes(activeAddress)
                const panelOpen = openPanel?.vaultId === v.id ? openPanel.type : null

                const stateTag = !prop
                  ? { label: 'ARMED // SAFE', cls: 'tag-lime' }
                  : prop.canExecute
                  ? { label: 'UNLOCKED // EXECUTABLE', cls: 'tag-cyan' }
                  : prop.quorumMetAt > 0
                  ? { label: `TIMELOCK // ${prop.remainingBlocks} BLK LEFT`, cls: 'tag-amber' }
                  : {
                      label: `RECOVERY // ${prop.approvals.length}/${v.threshold} SIGNED`,
                      cls: 'tag-amber',
                    }

                return (
                  <article className={`cyber-panel vault-panel ${prop ? 'alert-border' : ''}`} key={v.id}>
                    <div className="corner-tl" />
                    <div className="corner-br" />

                    <div className="vault-top">
                      <div>
                        <div className="tag-row">
                          <span className="mono-id">VAULT #{String(v.id).padStart(2, '0')}</span>
                          <span className={stateTag.cls}>{stateTag.label}</span>
                          {isOwner && <span className="tag-role">ROLE: OWNER</span>}
                          {isGuardian && <span className="tag-role cyan">ROLE: GUARDIAN</span>}
                        </div>
                        <h2 className="vault-title">{v.label}</h2>
                      </div>

                      <div className="vault-bal">
                        <span className="bal-k">LOCKED BALANCE</span>
                        <div className="bal-v">
                          {formatGnot(v.balance)} <span>GNOT</span>
                        </div>
                      </div>
                    </div>

                    <div className="spec-grid">
                      <div className="spec-item">
                        <span>CURRENT OWNER</span>
                        <strong>{actorMeta(v.owner).label}</strong>
                      </div>
                      <div className="spec-item">
                        <span>QUORUM POLICY</span>
                        <strong>
                          {v.threshold} OF {v.guardians.length} SIGNERS
                        </strong>
                      </div>
                      <div className="spec-item">
                        <span>TIMELOCK WINDOW</span>
                        <strong>{v.timelockBlocks} BLOCKS</strong>
                      </div>
                      <div className="spec-item">
                        <span>RECOVERIES</span>
                        <strong>{v.recoveryCount} COMPLETED</strong>
                      </div>
                    </div>

                    {/* QUICK OPERATIONS */}
                    <div className="ops-bar">
                      <button
                        className={`cyber-btn sm ${panelOpen === 'deposit' ? 'primary' : 'ghost'}`}
                        onClick={() =>
                          setOpenPanel(panelOpen === 'deposit' ? null : { vaultId: v.id, type: 'deposit' })
                        }
                      >
                        + DEPOSIT
                      </button>
                      <button
                        className={`cyber-btn sm ${panelOpen === 'withdraw' ? 'primary' : 'ghost'}`}
                        disabled={!isOwner}
                        onClick={() => {
                          setWithdrawTo(activeAddress)
                          setOpenPanel(panelOpen === 'withdraw' ? null : { vaultId: v.id, type: 'withdraw' })
                        }}
                      >
                        ↑ WITHDRAW
                      </button>
                      <button
                        className={`cyber-btn sm ${panelOpen === 'guardians' ? 'primary' : 'ghost'}`}
                        disabled={!isOwner || Boolean(prop)}
                        onClick={() =>
                          setOpenPanel(panelOpen === 'guardians' ? null : { vaultId: v.id, type: 'guardians' })
                        }
                      >
                        EDIT GUARDIANS
                      </button>
                    </div>

                    {panelOpen === 'deposit' && (
                      <div className="sub-drawer">
                        <label className="field">
                          <span>AMOUNT (GNOT)</span>
                          <input
                            type="number"
                            step="0.1"
                            min="0.000001"
                            value={amountInput}
                            onChange={(e) => setAmountInput(e.target.value)}
                          />
                        </label>
                        <button className="cyber-btn sm primary" onClick={() => handleDeposit(v.id)}>
                          CONFIRM DEPOSIT
                        </button>
                      </div>
                    )}

                    {panelOpen === 'withdraw' && (
                      <div className="sub-drawer">
                        <label className="field">
                          <span>RECIPIENT ADDRESS</span>
                          <input value={withdrawTo} onChange={(e) => setWithdrawTo(e.target.value)} />
                        </label>
                        <label className="field">
                          <span>AMOUNT (GNOT)</span>
                          <input
                            type="number"
                            step="0.1"
                            min="0.000001"
                            value={amountInput}
                            onChange={(e) => setAmountInput(e.target.value)}
                          />
                        </label>
                        <button className="cyber-btn sm primary" onClick={() => handleWithdraw(v.id)}>
                          EXECUTE WITHDRAW
                        </button>
                      </div>
                    )}

                    {panelOpen === 'guardians' && (
                      <div className="sub-drawer">
                        <label className="field">
                          <span>NEW GUARDIAN ADDRESS (g1...)</span>
                          <input
                            placeholder="g1..."
                            value={newGuardianAddr}
                            onChange={(e) => setNewGuardianAddr(e.target.value)}
                          />
                        </label>
                        <button className="cyber-btn sm primary" onClick={() => handleAddGuardian(v.id)}>
                          ENROLL GUARDIAN
                        </button>
                      </div>
                    )}

                    {/* GUARDIAN SECURITY NODES */}
                    <div className="nodes-wrap">
                      <div className="section-micro">GUARDIAN MATRIX</div>
                      <div className="nodes-grid">
                        {v.guardians.map((g, idx) => {
                          const signed = prop?.approvals.includes(g)
                          const meta = actorMeta(g)
                          return (
                            <div key={g} className={`node-card ${signed ? 'signed' : ''}`}>
                              <div className="node-top">
                                <span className="node-idx">NODE 0{idx + 1}</span>
                                <span className={`node-state ${signed ? 'signed' : ''}`}>
                                  {signed ? 'SIGNED' : 'STANDBY'}
                                </span>
                              </div>
                              <div className="node-name">{meta.label}</div>
                              <div className="node-addr">{shortAddr(g)}</div>
                              {panelOpen === 'guardians' && (
                                <button
                                  className="node-revoke"
                                  onClick={() => handleRemoveGuardian(v.id, g)}
                                >
                                  REVOKE
                                </button>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </div>

                    {/* ACTIVE RECOVERY CONSOLE */}
                    {prop && (
                      <div className="recovery-console">
                        <div className="rec-head">
                          <div>
                            <div className="rec-title">RECOVERY SEQUENCE ACTIVE</div>
                            <div className="rec-target">
                              TARGET OWNER &rarr; <code>{actorMeta(prop.proposedOwner).label}</code>{' '}
                              <span className="muted-mono">({shortAddr(prop.proposedOwner)})</span>
                            </div>
                          </div>
                          <div className="rec-quorum">
                            <span>QUORUM</span>
                            <strong>
                              {prop.approvals.length}/{v.threshold}
                            </strong>
                          </div>
                        </div>

                        {prop.quorumMetAt > 0 && (
                          <div className="timelock-box">
                            <div className="tl-meta">
                              <span>SECURITY TIMELOCK</span>
                              <span className={prop.canExecute ? 'txt-cyan' : 'txt-amber'}>
                                {prop.canExecute
                                  ? 'WINDOW ELAPSED // READY FOR EXECUTION'
                                  : `${prop.remainingBlocks} BLOCK(S) REMAINING // OWNER VETO ENABLED`}
                              </span>
                            </div>
                            <SegmentedTimelock
                              total={v.timelockBlocks}
                              remaining={prop.remainingBlocks}
                              ready={prop.canExecute}
                            />
                          </div>
                        )}

                        <div className="rec-actions">
                          <button
                            className="cyber-btn sm ghost"
                            onClick={() => handleRecoveryAction('ApproveRecovery', v.id)}
                          >
                            APPROVE (GUARDIAN)
                          </button>
                          <button
                            className="cyber-btn sm danger"
                            onClick={() => handleRecoveryAction('CancelRecovery', v.id)}
                          >
                            ABORT / VETO (OWNER)
                          </button>
                          <button
                            className="cyber-btn sm primary"
                            onClick={() => handleRecoveryAction('ExecuteRecovery', v.id)}
                          >
                            FINALIZE TRANSFER
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                )
              })
            )}
          </section>
        )}

        {/* TAB 02: CREATE VAULT */}
        {tab === 'create' && (
          <form className="cyber-panel form-panel" onSubmit={handleCreateVault}>
            <div className="panel-label">NEW CUSTODY CONTRACT // M-OF-N POLICY</div>
            <p className="lead">
              Register trusted guardians (friends, family, or secondary hardware devices). Guardians
              cannot move your funds — they can only co-sign ownership recovery after a security
              timelock.
            </p>

            <label className="field">
              <span>VAULT DESIGNATION</span>
              <input value={label} onChange={(e) => setLabel(e.target.value)} required />
            </label>

            <label className="field">
              <span>GUARDIAN ADDRESSES (COMMA-SEPARATED g1...)</span>
              <textarea
                rows={3}
                value={guardiansCSV}
                onChange={(e) => setGuardiansCSV(e.target.value)}
                required
              />
              <small className="field-hint">
                Recommended: 3 guardians with threshold 2 (2-of-3) for resilience.
              </small>
            </label>

            <div className="grid-3">
              <label className="field">
                <span>QUORUM THRESHOLD (M)</span>
                <input
                  type="number"
                  min="1"
                  value={threshold}
                  onChange={(e) => setThreshold(Number(e.target.value))}
                  required
                />
              </label>
              <label className="field">
                <span>TIMELOCK DELAY (BLOCKS)</span>
                <input
                  type="number"
                  min="0"
                  value={timelock}
                  onChange={(e) => setTimelock(Number(e.target.value))}
                  required
                />
              </label>
              <label className="field">
                <span>INITIAL DEPOSIT (GNOT)</span>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={initialGnot}
                  onChange={(e) => setInitialGnot(e.target.value)}
                />
              </label>
            </div>

            <div>
              <button className="cyber-btn primary" type="submit">
                {isDemoMode ? 'DEPLOY IN SIMULATOR' : 'DEPLOY ON ONYX TESTNET'}
              </button>
            </div>
          </form>
        )}

        {/* TAB 03: GUARDIAN OPS */}
        {tab === 'guardian' && (
          <section className="cyber-panel form-panel">
            <div className="panel-label">GUARDIAN RECOVERY CONSOLE</div>
            <p className="lead">
              Assisting a vault owner who lost their private key? Enter the Vault ID and their new
              Gno address below to initiate, co-sign, or execute ownership recovery.
            </p>

            <div className="grid-2">
              <label className="field">
                <span>TARGET VAULT ID</span>
                <input
                  type="number"
                  min="1"
                  value={recVaultId}
                  onChange={(e) => setRecVaultId(e.target.value)}
                />
              </label>
              <label className="field">
                <span>NEW OWNER ADDRESS (g1...)</span>
                <input
                  value={recNewOwner}
                  onChange={(e) => setRecNewOwner(e.target.value)}
                  placeholder="g1..."
                />
              </label>
            </div>

            <div className="rec-actions">
              <button
                className="cyber-btn primary"
                onClick={() => handleRecoveryAction('InitiateRecovery', recVaultId, recNewOwner)}
              >
                01 / INITIATE RECOVERY
              </button>
              <button
                className="cyber-btn ghost"
                onClick={() => handleRecoveryAction('ApproveRecovery', recVaultId)}
              >
                02 / CO-SIGN APPROVAL
              </button>
              <button
                className="cyber-btn cyan-outline"
                onClick={() => handleRecoveryAction('ExecuteRecovery', recVaultId)}
              >
                03 / EXECUTE TRANSFER
              </button>
            </div>
          </section>
        )}

        {/* TAB 04: HOW TO USE */}
        {tab === 'howto' && (
          <section className="stack">
            <div className="cyber-panel">
              <div className="panel-label">FIELD MANUAL // ZERO-CONFUSION GUIDE</div>
              <h2 className="vault-title">Forgot-Password Security for Gno.land</h2>
              <p className="lead">
                Lose a seed phrase in standard crypto wallets and your GNOT is gone forever.
                <strong> KithLock</strong> separates spending power from recovery power: only you
                control your funds, while your trusted guardians can rotate your lost key through a
                timelocked quorum.
              </p>
            </div>

            <div className="phase-grid">
              <div className="cyber-panel phase-card">
                <div className="phase-num">PHASE 01</div>
                <h3>Choose Social or Self-Custody Guardians</h3>
                <p>
                  Create a vault in <strong>02 / DEPLOY VAULT</strong> and assign any{' '}
                  <code>g1...</code> addresses as Guardians — either <strong>trusted friends/family</strong>{' '}
                  (Social Recovery), <strong>your own backup wallets</strong> on a phone/hardware
                  device (Self-Recovery), or a hybrid of both.
                </p>
              </div>
              <div className="cyber-panel phase-card">
                <div className="phase-num">PHASE 02</div>
                <h3>Zero Guardian Custody Risk</h3>
                <p>
                  Guardians can <strong>never</strong> withdraw your GNOT. Only the current vault
                  owner can spend funds or update the guardian set.
                </p>
              </div>
              <div className="cyber-panel phase-card">
                <div className="phase-num">PHASE 03</div>
                <h3>Key Lost? Quorum Recovery</h3>
                <p>
                  Generate a fresh wallet, then ask <strong>M guardians</strong> to initiate and
                  approve the transfer in <strong>03 / GUARDIAN OPS</strong>.
                </p>
              </div>
              <div className="cyber-panel phase-card">
                <div className="phase-num">PHASE 04</div>
                <h3>Timelock &amp; Owner Veto</h3>
                <p>
                  After quorum is reached, a mandatory <strong>block timelock</strong> ticks down.
                  If guardians ever collude maliciously, click <strong>ABORT / VETO</strong> to kill
                  the proposal instantly.
                </p>
              </div>
            </div>

            <div className="cyber-panel drill-panel">
              <div className="panel-label">15-SECOND INTERACTIVE DRILL</div>
              <ol className="drill-steps">
                <li>
                  Open <strong>01 / VAULTS</strong> — <strong>Vault #01</strong> already has{' '}
                  <code>2/2</code> guardian signatures and <code>4 blocks</code> left in timelock.
                </li>
                <li>
                  Click <code>+5 BLK</code> in the sandbox bar to watch the segmented timelock unlock.
                </li>
                <li>
                  Select <code>NEW Alice #2</code> in the role bar and click{' '}
                  <strong>FINALIZE TRANSFER</strong> — ownership rotates and <strong>WITHDRAW</strong>{' '}
                  unlocks for the new wallet!
                </li>
                <li>
                  Or hit <code>RESET</code>, stay on <code>OWN Alice</code>, and press{' '}
                  <strong>ABORT / VETO</strong> to block the takeover.
                </li>
              </ol>
              <button type="button" className="cyber-btn primary" onClick={() => switchTab('vaults')}>
                LAUNCH INTERACTIVE VAULTS &rarr;
              </button>
            </div>
          </section>
        )}
      </main>
      </div>
    </>
  )
}
