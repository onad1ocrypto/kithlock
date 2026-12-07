import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ADENA_CONNECTED_KEY,
  DEFAULT_REALM_PATH,
  DEFAULT_RPC_URL,
  callRealm,
  connectAdena,
  extractTxHash,
  getGnoScanTxUrl,
  getGnoWebVaultUrl,
  hasAdena,
  isValidGnoAddress,
  queryEval,
  reconnectAdenaSilent,
  subscribeAdenaEvents,
} from './adena.js'

const TX_HISTORY_KEY = 'kithlock_tx_history_v1'

function loadStoredHistory() {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(TX_HISTORY_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function createInitialDemoHistory() {
  return [
    {
      id: 'demo-2',
      vaultId: 1,
      type: 'DEPOSIT',
      amountUgnot: 2_500_000,
      actor: 'g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5',
      target: 'Vault #01',
      height: 1024,
      timestamp: 'Block #1024',
      txHash: '',
      simulated: true,
    },
    {
      id: 'demo-1',
      vaultId: 2,
      type: 'DEPOSIT',
      amountUgnot: 750_000,
      actor: 'g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5',
      target: 'Vault #02',
      height: 1018,
      timestamp: 'Block #1018',
      txHash: '',
      simulated: true,
    },
  ]
}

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
        label: 'Core Treasury #01',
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
        label: 'Operational Reserve #02',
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function shortRealmPath(path) {
  if (!path) return ''
  return path.replace(/(g1[0-9a-z]{2})[0-9a-z]+([0-9a-z]{4})/g, '$1...$2')
}

function LockIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4" y="11" width="16" height="10" rx="1.5" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  )
}

function SettingsIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c0 .66.39 1.26 1 1.51.17.07.35.11.53.11H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  )
}

function CloseIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M18 6L6 18M6 6l12 12" />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 6L9 17l-5-5" />
    </svg>
  )
}

function ExternalLinkIcon() {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </svg>
  )
}

function KithLockOrbitSeal({ vaultId, isAlert = false, size = 'sm', popIn = false }) {
  const pathId = `seal-path-${vaultId}-${size}`
  const ringStroke = isAlert ? 'rgba(245, 158, 11, 0.45)' : 'rgba(20, 241, 217, 0.35)'
  const textFill = isAlert ? '#f59e0b' : '#14f1d9'
  const ringText = isAlert
    ? '• RECOVERY ACTIVE • QUORUM LOCK'
    : '• KITHLOCK SEALED • GUARDIAN OK'

  return (
    <div
      className={`orbit-seal orbit-seal-${size} ${isAlert ? 'is-alert' : ''} ${
        popIn ? 'seal-pop-in' : ''
      }`}
      title={isAlert ? 'Recovery active: quorum locked' : 'KithLock sealed: guardians configured'}
    >
      {/* Layer 1: Outer Rotating Text Ring */}
      <svg className="orbit-svg" viewBox="0 0 120 120" aria-hidden="true">
        <defs>
          <path
            id={pathId}
            d="M 60, 60 m -46, 0 a 46,46 0 1,1 92,0 a 46,46 0 1,1 -92,0"
          />
        </defs>
        <circle cx="60" cy="60" r="56" fill="none" stroke={ringStroke} strokeWidth="1.2" />
        <text fill={textFill} fontSize="8.2" fontWeight="700" letterSpacing="2.2">
          <textPath href={`#${pathId}`}>{ringText}</textPath>
        </text>
      </svg>

      {/* Layer 2: Counter-Rotating Dashed Ring */}
      <div className="orbit-dashed-ring" aria-hidden="true" />

      {/* Layer 3: Glowing Core + Logo */}
      <div className="orbit-core">
        <img
          src="/kithlock-mark.png"
          alt="KithLock Guardian Seal"
          className="orbit-core-logo"
        />
      </div>
    </div>
  )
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  const [account, setAccount] = useState(null)
  const [isDemoMode, setIsDemoMode] = useState(false)
  const [demoState, setDemoState] = useState(createInitialDemoState)
  const [demoActorId, setDemoActorId] = useState('owner')
  const [liveVaults, setLiveVaults] = useState([])

  const [tab, setTab] = useState('vaults')
  const [status, setStatus] = useState('')
  const [statusTxHash, setStatusTxHash] = useState('')
  const [error, setError] = useState('')

  // Transaction activity history (persisted in localStorage for Live Onyx, in-memory for Demo)
  const [liveHistory, setLiveHistory] = useState(loadStoredHistory)
  const [demoHistory, setDemoHistory] = useState(createInitialDemoHistory)

  // Inline vault action panel state
  const [openPanel, setOpenPanel] = useState(null)
  const [amountInput, setAmountInput] = useState('0.5')
  const [withdrawTo, setWithdrawTo] = useState('')
  const [newGuardianAddr, setNewGuardianAddr] = useState('')

  // Create vault form — ALWAYS starts empty so users NEVER accidentally bind unknown addresses!
  const [label, setLabel] = useState('')
  const [guardianInputs, setGuardianInputs] = useState(['', ''])
  const [threshold, setThreshold] = useState(1)
  const [timelock, setTimelock] = useState(10)
  const [initialGnot, setInitialGnot] = useState('0.5')

  // Guardian portal form — starts empty
  const [recVaultId, setRecVaultId] = useState('')
  const [recNewOwner, setRecNewOwner] = useState('')

  // Live vault lookup by ID
  const [lookupId, setLookupId] = useState('')

  // Copy-to-clipboard transient feedback key (e.g. "1:g1...")
  const [copiedKey, setCopiedKey] = useState('')

  // Holographic Orbit Seal slam-down & corner pop-in state
  const [sealedVaultId, setSealedVaultId] = useState(null)
  const [poppedVaultId, setPoppedVaultId] = useState(null)
  const sealTimerRef = useRef(null)
  const popTimerRef = useRef(null)

  useEffect(() => {
    return () => {
      if (sealTimerRef.current) clearTimeout(sealTimerRef.current)
      if (popTimerRef.current) clearTimeout(popTimerRef.current)
    }
  }, [])

  // Auto-restore Adena session on page refresh & sync when account changes in Adena
  useEffect(() => {
    let active = true
    ;(async () => {
      const restored = await reconnectAdenaSilent()
      if (!active || !restored?.address) return
      setAccount(restored)
      setIsDemoMode(false)
      flash(`Session restored for ${shortAddr(restored.address)} on onyx-1.`)
      await refreshVaults(restored.address)

      subscribeAdenaEvents(async (nextAddr) => {
        if (!active || !nextAddr) return
        if (localStorage.getItem(ADENA_CONNECTED_KEY) !== '1') return
        const addrStr = typeof nextAddr === 'string' ? nextAddr : nextAddr?.address
        if (!addrStr) return
        setAccount((prev) => ({ ...(prev || {}), address: addrStr }))
        setIsDemoMode(false)
        flash(`Active account switched to ${shortAddr(addrStr)}.`)
        await refreshVaults(addrStr)
      })
    })()

    return () => {
      active = false
    }
  }, [])

  function triggerSeal(vaultId) {
    if (!vaultId) return
    if (sealTimerRef.current) clearTimeout(sealTimerRef.current)
    if (popTimerRef.current) clearTimeout(popTimerRef.current)
    setPoppedVaultId(null)
    setSealedVaultId(vaultId)
    sealTimerRef.current = setTimeout(() => {
      setSealedVaultId(null)
      setPoppedVaultId(vaultId)
      popTimerRef.current = setTimeout(() => {
        setPoppedVaultId(null)
      }, 520)
    }, 1850)
  }

  const activeAddress = isDemoMode
    ? DEMO_ACTORS.find((a) => a.id === demoActorId)?.addr || DEMO_ACTORS[0].addr
    : account?.address || ''

  function actorMeta(addr) {
    if (isDemoMode) {
      const found = DEMO_ACTORS.find((a) => a.addr === addr)
      if (found) return { label: found.name, code: found.code }
    }
    if (addr && addr === activeAddress) {
      return { label: `${shortAddr(addr)} (You)`, code: 'YOU' }
    }
    return { label: shortAddr(addr), code: 'KEY' }
  }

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
    const height = vaults[0]?.currentHeight || (isDemoMode ? demoState.height : 0)
    return { totalBalance, ownedCount, guardedCount, activeRecoveries, height }
  }, [vaults, activeAddress, isDemoMode, demoState.height])

  function switchTab(nextTab) {
    setTab(nextTab)
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }

  function flash(msg, txHash = '') {
    setError('')
    setStatus(msg)
    setStatusTxHash(txHash || '')
  }

  function fail(msg) {
    setStatus('')
    setStatusTxHash('')
    setError(msg)
  }

  function recordActivity(entry) {
    const nowTime = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    const item = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      realmPath,
      timestamp: entry.timestamp || nowTime,
      ...entry,
    }
    if (entry.simulated) {
      setDemoHistory((prev) => [item, ...prev].slice(0, 40))
    } else {
      setLiveHistory((prev) => {
        const next = [item, ...prev].slice(0, 60)
        try {
          localStorage.setItem(TX_HISTORY_KEY, JSON.stringify(next))
        } catch {
          // Ignore storage quota errors
        }
        return next
      })
    }
  }

  async function handleCopyAddress(key, addr) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(addr)
      } else {
        const ta = document.createElement('textarea')
        ta.value = addr
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
      }
      setCopiedKey(key)
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? '' : prev))
      }, 1600)
    } catch {
      fail('Could not copy address to clipboard.')
    }
  }

  function clearFormsForLive() {
    setLabel('')
    setGuardianInputs(['', ''])
    setThreshold(1)
    setTimelock(10)
    setInitialGnot('0.5')
    setRecVaultId('')
    setRecNewOwner('')
    setOpenPanel(null)
  }

  function updateGuardianInput(index, value) {
    setGuardianInputs((prev) => prev.map((item, i) => (i === index ? value : item)))
  }

  function addGuardianRow() {
    setGuardianInputs((prev) => [...prev, ''])
  }

  function removeGuardianRow(index) {
    setGuardianInputs((prev) => {
      if (prev.length <= 1) return prev
      const next = prev.filter((_, i) => i !== index)
      if (threshold > next.length) setThreshold(next.length)
      return next
    })
  }

  function fillDemoGuardians() {
    setLabel('Cold Storage #03')
    setGuardianInputs([DEMO_ACTORS[1].addr, DEMO_ACTORS[2].addr, DEMO_ACTORS[3].addr])
    setThreshold(2)
    setTimelock(10)
    setInitialGnot('1.5')
    flash('Loaded 3 sandbox guardian addresses (Bob, Carol, Dave).')
  }

  async function handleConnect() {
    flash('Connecting to Adena Wallet on onyx-1...')
    try {
      const acct = await connectAdena()
      localStorage.setItem(ADENA_CONNECTED_KEY, '1')
      setAccount(acct)
      setIsDemoMode(false)
      clearFormsForLive()
      flash(`Connected ${shortAddr(acct.address)} on onyx-1.`)
      await refreshVaults(acct.address, { celebrateSeal: true })

      subscribeAdenaEvents(async (nextAddr) => {
        if (localStorage.getItem(ADENA_CONNECTED_KEY) !== '1') return
        const addrStr = typeof nextAddr === 'string' ? nextAddr : nextAddr?.address
        if (!addrStr) return
        setAccount((prev) => ({ ...(prev || {}), address: addrStr }))
        setIsDemoMode(false)
        flash(`Active account switched to ${shortAddr(addrStr)}.`)
        await refreshVaults(addrStr)
      })
    } catch (e) {
      fail(e.message)
    }
  }

  function handleDisconnect() {
    localStorage.removeItem(ADENA_CONNECTED_KEY)
    setAccount(null)
    setLiveVaults([])
    setOpenPanel(null)
    flash('Wallet session disconnected.')
  }

  async function refreshVaults(addr = account?.address, opts = {}) {
    if (!addr) return []
    flash('Querying Onyx testnet RPC...')
    try {
      const raw = await queryEval(rpcUrl, realmPath, `GetVaultsForAddressJSON("${addr}")`)
      const parsed = JSON.parse(raw)
      setLiveVaults(parsed)
      setIsDemoMode(false)
      flash(
        parsed.length > 0
          ? `Synced ${parsed.length} vault(s) for ${shortAddr(addr)}.`
          : `Connected ${shortAddr(addr)}. No vaults registered yet.`
      )
      if (opts.celebrateSeal) {
        const guarded = parsed.find((v) => v.guardians && v.guardians.length > 0)
        if (guarded) triggerSeal(guarded.id)
      } else if (opts.sealNewest && parsed.length > 0) {
        const newest = parsed[parsed.length - 1]
        if (newest?.guardians?.length > 0) triggerSeal(newest.id)
      }
      return parsed
    } catch (e) {
      fail(`RPC query failed (${e.message}). Verify RPC endpoint and realm path in settings.`)
      return []
    }
  }

  async function handleLookupVault(e) {
    e.preventDefault()
    const idNum = Number(lookupId)
    if (!Number.isInteger(idNum) || idNum < 1) {
      return fail('Enter a valid Vault ID (e.g. 1).')
    }
    flash(`Fetching Vault #${idNum} from onyx-1...`)
    try {
      const raw = await queryEval(rpcUrl, realmPath, `GetVaultSummaryJSON(${idNum})`)
      const found = JSON.parse(raw)
      setLiveVaults((prev) => {
        const exists = prev.some((v) => v.id === found.id)
        return exists ? prev.map((v) => (v.id === found.id ? found : v)) : [found, ...prev]
      })
      flash(`Loaded Vault #${found.id} (${found.label}) from onyx-1.`)
      setLookupId('')
    } catch (err) {
      fail(`Vault #${idNum} lookup failed (${err.message}).`)
    }
  }

  function advanceDemoBlocks(n) {
    setDemoState((prev) => ({ ...prev, height: prev.height + n }))
    flash(`Simulated +${n} block(s). Current height: #${demoState.height + n}.`)
  }

  function resetDemo() {
    setDemoState(createInitialDemoState())
    setDemoHistory(createInitialDemoHistory())
    setDemoActorId('owner')
    setOpenPanel(null)
    flash('Simulator reset to baseline state at block #1042.')
  }

  async function handleCreateVault(e) {
    e.preventDefault()
    const guardians = guardianInputs.map((s) => s.trim()).filter(Boolean)
    const ugnotAmt = Math.round(Number(initialGnot || 0) * 1_000_000)

    if (guardians.length === 0) {
      return fail('Add at least 1 guardian address (your backup wallet or a trusted friend).')
    }
    for (let i = 0; i < guardians.length; i++) {
      if (!isValidGnoAddress(guardians[i])) {
        return fail(
          `Guardian #${i + 1} is not a valid Gno address (must start with g1 and be 40 chars).`
        )
      }
      if (guardians[i] === activeAddress) {
        return fail(
          `Guardian #${i + 1} cannot be your own primary Owner address. Use a separate backup wallet or trusted friend.`
        )
      }
    }
    const unique = new Set(guardians)
    if (unique.size !== guardians.length) {
      return fail('Duplicate guardian addresses detected. Every guardian must be unique.')
    }
    if (threshold < 1 || threshold > guardians.length) {
      return fail(`Quorum Threshold (M) must be between 1 and ${guardians.length}.`)
    }

    const vaultLabel = label.trim() || 'My KithLock Vault'

    if (isDemoMode) {
      const nextId = demoState.vaults.length + 1
      const newVault = {
        id: nextId,
        label: vaultLabel,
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
      recordActivity({
        vaultId: nextId,
        type: 'CREATED',
        amountUgnot: Math.max(0, ugnotAmt),
        actor: activeAddress,
        target: newVault.label,
        height: demoState.height,
        timestamp: `Block #${demoState.height}`,
        txHash: '',
        simulated: true,
      })
      flash(`Deployed Vault #${String(nextId).padStart(2, '0')} (${newVault.label}) in simulator.`)
      switchTab('vaults')
      triggerSeal(nextId)
      return
    }

    if (!account) return fail('Connect Adena Wallet first.')
    flash('Awaiting CreateVault signature in Adena Wallet...')
    try {
      const send = ugnotAmt > 0 ? `${ugnotAmt}ugnot` : ''
      const txRes = await callRealm({
        realmPath,
        func: 'CreateVault',
        args: [vaultLabel, guardians.join(','), threshold, timelock],
        send,
        maxDeposit: '5000000ugnot',
        caller: account.address,
      })
      const txHash = extractTxHash(txRes)
      flash('Transaction broadcast. Waiting for onyx-1 block confirmation...', txHash)
      clearFormsForLive()
      await sleep(2500)
      switchTab('vaults')
      const synced = await refreshVaults(account.address, { sealNewest: true })
      const newestId = synced?.length > 0 ? synced[synced.length - 1].id : 0
      if (newestId) {
        recordActivity({
          vaultId: newestId,
          type: 'CREATED',
          amountUgnot: Math.max(0, ugnotAmt),
          actor: account.address,
          target: vaultLabel,
          txHash,
          simulated: false,
        })
      }
      if (txHash) {
        flash(`Vault #${newestId || ''} deployed on onyx-1.`, txHash)
      }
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
      recordActivity({
        vaultId,
        type: 'DEPOSIT',
        amountUgnot: ugnotAmt,
        actor: activeAddress,
        target: `Vault #${String(vaultId).padStart(2, '0')}`,
        height: demoState.height,
        timestamp: `Block #${demoState.height}`,
        txHash: '',
        simulated: true,
      })
      setOpenPanel(null)
      return flash(`Deposited ${formatGnot(ugnotAmt)} GNOT into Vault #${vaultId}.`)
    }

    flash(`Awaiting Deposit signature for ${formatGnot(ugnotAmt)} GNOT...`)
    try {
      const txRes = await callRealm({
        realmPath,
        func: 'Deposit',
        args: [vaultId],
        send: `${ugnotAmt}ugnot`,
        maxDeposit: '2000000ugnot',
        caller: account.address,
      })
      const txHash = extractTxHash(txRes)
      recordActivity({
        vaultId,
        type: 'DEPOSIT',
        amountUgnot: ugnotAmt,
        actor: account.address,
        target: `Vault #${String(vaultId).padStart(2, '0')}`,
        txHash,
        simulated: false,
      })
      setOpenPanel(null)
      flash(`Deposit of ${formatGnot(ugnotAmt)} GNOT confirmed on onyx-1.`, txHash)
      await sleep(2500)
      await refreshVaults()
      if (txHash) {
        flash(`Deposit of ${formatGnot(ugnotAmt)} GNOT confirmed on onyx-1.`, txHash)
      }
    } catch (err) {
      fail(err.message)
    }
  }

  async function handleWithdraw(vaultId) {
    const ugnotAmt = Math.round(Number(amountInput || 0) * 1_000_000)
    const to = (withdrawTo || activeAddress).trim()
    if (ugnotAmt <= 0) return fail('Enter a positive GNOT amount.')
    if (!isValidGnoAddress(to)) return fail('Recipient must be a valid g1... address.')

    if (isDemoMode) {
      const target = vaults.find((v) => v.id === vaultId)
      if (!target) return fail('Vault not found.')
      if (target.owner !== activeAddress) {
        return fail('Unauthorized: only the current vault owner can withdraw.')
      }
      if (ugnotAmt > target.balance) return fail('Insufficient vault balance.')
      setDemoState((prev) => ({
        ...prev,
        vaults: prev.vaults.map((v) =>
          v.id === vaultId ? { ...v, balance: v.balance - ugnotAmt } : v
        ),
      }))
      recordActivity({
        vaultId,
        type: 'WITHDRAW',
        amountUgnot: ugnotAmt,
        actor: activeAddress,
        target: to,
        height: demoState.height,
        timestamp: `Block #${demoState.height}`,
        txHash: '',
        simulated: true,
      })
      setOpenPanel(null)
      return flash(`Withdrew ${formatGnot(ugnotAmt)} GNOT to ${actorMeta(to).label}.`)
    }

    flash(`Awaiting Withdraw signature for ${formatGnot(ugnotAmt)} GNOT...`)
    try {
      const txRes = await callRealm({
        realmPath,
        func: 'Withdraw',
        args: [vaultId, to, ugnotAmt],
        maxDeposit: '2000000ugnot',
        caller: account.address,
      })
      const txHash = extractTxHash(txRes)
      recordActivity({
        vaultId,
        type: 'WITHDRAW',
        amountUgnot: ugnotAmt,
        actor: account.address,
        target: to,
        txHash,
        simulated: false,
      })
      setOpenPanel(null)
      flash(`Withdrawal of ${formatGnot(ugnotAmt)} GNOT broadcast on onyx-1.`, txHash)
      await sleep(2500)
      await refreshVaults()
      if (txHash) {
        flash(`Withdrawal of ${formatGnot(ugnotAmt)} GNOT confirmed on onyx-1.`, txHash)
      }
    } catch (err) {
      fail(err.message)
    }
  }

  async function handleAddGuardian(vaultId) {
    const g = newGuardianAddr.trim()
    if (!isValidGnoAddress(g)) return fail('Enter a valid 40-char g1... guardian address.')

    if (isDemoMode) {
      const target = vaults.find((v) => v.id === vaultId)
      if (target.owner !== activeAddress) return fail('Unauthorized: owner signature required.')
      if (target.activeProposal) {
        return fail('Guardian set is locked while a recovery proposal is active.')
      }
      if (target.guardians.includes(g) || g === target.owner) {
        return fail('Address is already registered on this vault.')
      }
      setDemoState((prev) => ({
        ...prev,
        vaults: prev.vaults.map((v) =>
          v.id === vaultId ? { ...v, guardians: [...v.guardians, g] } : v
        ),
      }))
      setNewGuardianAddr('')
      triggerSeal(vaultId)
      return flash(`Enrolled guardian ${actorMeta(g).label} on Vault #${vaultId}.`)
    }

    await runLiveAction('AddGuardian', [vaultId, g], { sealVaultId: vaultId })
    setNewGuardianAddr('')
  }

  async function handleRemoveGuardian(vaultId, g) {
    if (isDemoMode) {
      const target = vaults.find((v) => v.id === vaultId)
      if (target.owner !== activeAddress) return fail('Unauthorized: owner signature required.')
      if (target.activeProposal) {
        return fail('Guardian set is locked while a recovery proposal is active.')
      }
      if (target.guardians.length - 1 < target.threshold) {
        return fail('Policy violation: remaining guardians cannot drop below threshold M.')
      }
      setDemoState((prev) => ({
        ...prev,
        vaults: prev.vaults.map((v) =>
          v.id === vaultId
            ? { ...v, guardians: v.guardians.filter((item) => item !== g) }
            : v
        ),
      }))
      triggerSeal(vaultId)
      return flash(`Revoked guardian ${actorMeta(g).label} from Vault #${vaultId}.`)
    }

    await runLiveAction('RemoveGuardian', [vaultId, g], { sealVaultId: vaultId })
  }

  async function runLiveAction(func, args, opts = {}) {
    if (!account) return fail('Connect Adena Wallet first.')
    flash(`Awaiting ${func} signature in Adena Wallet...`)
    try {
      const txRes = await callRealm({
        realmPath,
        func,
        args,
        maxDeposit: '3000000ugnot',
        caller: account.address,
      })
      const txHash = extractTxHash(txRes)
      const vaultIdArg = Number(args[0])
      if (Number.isInteger(vaultIdArg) && vaultIdArg > 0) {
        const typeMap = {
          AddGuardian: 'GUARDIAN ADDED',
          RemoveGuardian: 'GUARDIAN REVOKED',
          InitiateRecovery: 'RECOVERY PROPOSED',
          ApproveRecovery: 'QUORUM APPROVED',
          CancelRecovery: 'OWNER VETO',
          ExecuteRecovery: 'OWNERSHIP ROTATED',
        }
        recordActivity({
          vaultId: vaultIdArg,
          type: typeMap[func] || func.toUpperCase(),
          amountUgnot: 0,
          actor: account.address,
          target: args[1] ? String(args[1]) : `Vault #${String(vaultIdArg).padStart(2, '0')}`,
          txHash,
          simulated: false,
        })
      }
      flash(`${func} broadcast. Syncing onyx-1 state...`, txHash)
      await sleep(2500)
      await refreshVaults(account.address)
      if (opts.sealVaultId) triggerSeal(opts.sealVaultId)
      if (txHash) {
        flash(`${func} confirmed on onyx-1.`, txHash)
      }
    } catch (err) {
      fail(err.message)
    }
  }

  async function handleRecoveryAction(func, vaultId, newOwnerArg) {
    const id = Number(vaultId)
    if (!Number.isInteger(id) || id < 1) {
      return fail('Enter a valid Vault ID (e.g. 1).')
    }
    if (func === 'InitiateRecovery' && !isValidGnoAddress(newOwnerArg)) {
      return fail('Enter a valid 40-char g1... address for the new owner.')
    }

    if (!isDemoMode) {
      const args = func === 'InitiateRecovery' ? [id, newOwnerArg.trim()] : [id]
      return runLiveAction(
        func,
        args,
        func === 'ApproveRecovery' ? { sealVaultId: id } : {}
      )
    }

    const v = vaults.find((item) => item.id === id)
    if (!v) return fail(`Vault #${id} not found.`)

    if (func === 'InitiateRecovery') {
      if (!v.guardians.includes(activeAddress)) {
        return fail('Guardian signature required. Select a guardian role in the simulator.')
      }
      if (v.activeProposal) return fail('A recovery proposal is already active on this vault.')
      if (newOwnerArg.trim() === v.owner) {
        return fail('Proposed owner must differ from the current vault owner.')
      }
      const quorumMet = 1 >= v.threshold
      const proposal = {
        proposedOwner: newOwnerArg.trim(),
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
      switchTab('vaults')
      return flash(`Recovery proposed on Vault #${id} toward ${actorMeta(newOwnerArg).label}.`)
    }

    if (func === 'ApproveRecovery') {
      if (!v.guardians.includes(activeAddress)) {
        return fail('Guardian signature required. Select a guardian role in the simulator.')
      }
      if (!v.activeProposal) return fail('No active recovery proposal on this vault.')
      if (v.activeProposal.approvals.includes(activeAddress)) {
        return fail('This guardian has already signed. Select another guardian.')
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
      triggerSeal(id)
      return flash(`Signature recorded (${nextApprovals.length}/${v.threshold}) on Vault #${id}.`)
    }

    if (func === 'CancelRecovery') {
      if (v.owner !== activeAddress) {
        return fail('Owner signature required. Select the active owner role to veto.')
      }
      if (!v.activeProposal) return fail('No active recovery proposal to cancel.')
      setDemoState((prev) => ({
        ...prev,
        vaults: prev.vaults.map((item) =>
          item.id === id ? { ...item, activeProposal: null } : item
        ),
      }))
      return flash(`Owner veto executed. Recovery proposal on Vault #${id} cancelled.`)
    }

    if (func === 'ExecuteRecovery') {
      if (!v.activeProposal) return fail('No active recovery proposal.')
      if (
        !v.guardians.includes(activeAddress) &&
        activeAddress !== v.activeProposal.proposedOwner
      ) {
        return fail('Only a guardian or the proposed new owner can execute ownership transfer.')
      }
      if (v.activeProposal.quorumMetAt === 0) return fail('Guardian approval quorum not met.')
      if (demoState.height < v.activeProposal.executeAfter) {
        return fail(
          `Timelock active: ${v.activeProposal.executeAfter - demoState.height} block(s) remaining. Advance blocks with +5 BLK.`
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
      return flash(`Ownership of Vault #${id} transferred to ${actorMeta(nextOwner).label}.`)
    }
  }

  const hasActiveAlert = stats.activeRecoveries > 0

  return (
    <>
      <div
        className={`bg-video-wrap ${hasActiveAlert ? 'state-alert' : 'state-safe'}`}
        aria-hidden="true"
      >
        <video
          className="bg-video"
          src="/bg-animation.mp4"
          autoPlay
          loop
          muted
          playsInline
          preload="metadata"
        />
        <div className={`bg-video-scrim ${hasActiveAlert ? 'state-alert' : 'state-safe'}`} />
      </div>

      {/* MOBILE COMPACT STICKY HEADER & TAB BAR (< 1024px) */}
      <div className="mobile-chrome">
        <header className="mobile-topbar">
          <div className="mobile-brand">
            <img src="/kithlock-mark.png" alt="KithLock" className="mobile-mark-img" />
            <img src="/kithlock-wordmark.png" alt="KithLock" className="mobile-wordmark-img" />
          </div>

          <div className="mobile-top-right">
            <div className="mobile-tele-pill" title="Chain block & alert status">
              <span className="txt-cyan">{stats.height > 0 ? `#${stats.height}` : 'ONYX'}</span>
              <span className="m-sep">/</span>
              <span className={hasActiveAlert ? 'txt-amber' : 'txt-lime'}>
                {hasActiveAlert ? `${stats.activeRecoveries} ALERT` : 'SAFE'}
              </span>
            </div>

            {!account ? (
              <button
                type="button"
                className="cyber-btn xs primary"
                onClick={handleConnect}
              >
                LINK ADENA
              </button>
            ) : (
              <button
                type="button"
                className="cyber-btn xs ghost"
                onClick={() => refreshVaults()}
              >
                {shortAddr(account.address).slice(0, 6)}..
              </button>
            )}

            <button
              type="button"
              className={`cyber-btn xs ${mobileMenuOpen ? 'cyan-outline' : 'subtle'}`}
              onClick={() => setMobileMenuOpen((o) => !o)}
              aria-label="Toggle Wallet and RPC Menu"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <CloseIcon /> : <SettingsIcon />}
            </button>
          </div>
        </header>

        {/* MOBILE HORIZONTAL SCROLLABLE TAB BAR */}
        <nav className="mobile-tabs" aria-label="Mobile navigation">
          <button
            type="button"
            className={`m-tab ${tab === 'vaults' ? 'active' : ''}`}
            onClick={() => {
              switchTab('vaults')
              setMobileMenuOpen(false)
            }}
          >
            <span>01 VAULTS</span>
            <span className="m-tab-count">{vaults.length}</span>
          </button>
          <button
            type="button"
            className={`m-tab ${tab === 'create' ? 'active' : ''}`}
            onClick={() => {
              switchTab('create')
              setMobileMenuOpen(false)
            }}
          >
            <span>02 DEPLOY</span>
          </button>
          <button
            type="button"
            className={`m-tab ${tab === 'guardian' ? 'active' : ''}`}
            onClick={() => {
              switchTab('guardian')
              setMobileMenuOpen(false)
            }}
          >
            <span>03 GUARDIAN</span>
          </button>
          <button
            type="button"
            className={`m-tab ${tab === 'howto' ? 'active' : ''}`}
            onClick={() => {
              switchTab('howto')
              setMobileMenuOpen(false)
            }}
          >
            <span>04 GUIDE</span>
          </button>
        </nav>

        {/* MOBILE EXPANDABLE WALLET & RPC DRAWER */}
        {mobileMenuOpen && (
          <div className="mobile-drawer">
            <div className="mobile-drawer-row">
              <div className="id-head">
                <span className={`pulse-dot ${isDemoMode ? 'amber' : account ? 'lime' : 'amber'}`} />
                <span>
                  {isDemoMode
                    ? 'DEMO SANDBOX KEY'
                    : account
                    ? 'ADENA CONNECTED'
                    : 'WALLET NOT LINKED'}
                </span>
              </div>
              <span className="mobile-drawer-addr">{shortAddr(activeAddress) || 'NOT CONNECTED'}</span>
            </div>
            <div className="mobile-drawer-actions">
              {!account ? (
                <button
                  type="button"
                  className="cyber-btn sm primary"
                  onClick={() => {
                    handleConnect()
                    setMobileMenuOpen(false)
                  }}
                >
                  {hasAdena() ? 'CONNECT ADENA' : 'LINK ADENA WALLET'}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="cyber-btn sm ghost"
                    onClick={() => {
                      refreshVaults()
                      setMobileMenuOpen(false)
                    }}
                  >
                    SYNC ONYX RPC
                  </button>
                  <button
                    type="button"
                    className="cyber-btn sm danger"
                    onClick={() => {
                      handleDisconnect()
                      setMobileMenuOpen(false)
                    }}
                  >
                    DISCONNECT
                  </button>
                </>
              )}
              <button
                type="button"
                className="cyber-btn sm cyan-outline"
                onClick={() => {
                  if (isDemoMode) {
                    setIsDemoMode(false)
                    flash('Switched to live onyx-1 mode.')
                  } else {
                    setIsDemoMode(true)
                    flash('Local simulator enabled with sample accounts.')
                    const firstGuarded = demoState.vaults.find((v) => v.guardians.length > 0)
                    if (firstGuarded) triggerSeal(firstGuarded.id)
                  }
                  setMobileMenuOpen(false)
                }}
              >
                {isDemoMode ? 'EXIT DEMO (LIVE)' : 'TRY DEMO SANDBOX'}
              </button>
              <button
                type="button"
                className="cyber-btn sm subtle"
                onClick={() => {
                  setShowSettings((s) => !s)
                  setMobileMenuOpen(false)
                }}
              >
                {showSettings ? 'HIDE RPC CONFIG' : 'RPC / REALM CONFIG'}
              </button>
            </div>
          </div>
        )}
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
                  {isDemoMode ? 'sim-local' : 'onyx-1'}
                </span>
              </div>
              <div className="tele-row">
                <span>BLOCK</span>
                <span className="txt-cyan">{stats.height > 0 ? `#${stats.height}` : 'LIVE'}</span>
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
                <span className={`pulse-dot ${isDemoMode ? 'amber' : account ? 'lime' : 'amber'}`} />
                <span>
                  {isDemoMode
                    ? 'DEMO SANDBOX KEY'
                    : account
                    ? 'ADENA CONNECTED'
                    : 'WALLET NOT LINKED'}
                </span>
              </div>
              <div className="id-addr">{shortAddr(activeAddress) || 'NOT CONNECTED'}</div>
              <div className="id-actions">
                {!account ? (
                  <button type="button" className="cyber-btn primary full" onClick={handleConnect}>
                    {hasAdena() ? 'CONNECT ADENA' : 'LINK ADENA WALLET'}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="cyber-btn ghost full"
                      onClick={() => refreshVaults()}
                    >
                      SYNC ONYX RPC
                    </button>
                    <button
                      type="button"
                      className="cyber-btn danger full"
                      onClick={handleDisconnect}
                    >
                      DISCONNECT WALLET
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="cyber-btn subtle full"
                  onClick={() => {
                    if (isDemoMode) {
                      setIsDemoMode(false)
                      flash('Switched to live onyx-1 mode.')
                    } else {
                      setIsDemoMode(true)
                      flash('Local simulator enabled with sample accounts.')
                      const firstGuarded = demoState.vaults.find((v) => v.guardians.length > 0)
                      if (firstGuarded) triggerSeal(firstGuarded.id)
                    }
                  }}
                >
                  {isDemoMode ? 'EXIT DEMO (LIVE MODE)' : 'TRY DEMO SANDBOX'}
                </button>
                <button
                  type="button"
                  className="cyber-btn subtle full"
                  onClick={() => setShowSettings((s) => !s)}
                >
                  {showSettings ? 'CLOSE RPC CONFIG' : 'RPC / REALM CONFIG'}
                </button>
              </div>
            </div>

            <div className="rail-provenance" title={`Chain: ${isDemoMode ? 'sim-local' : 'onyx-1'} | Realm: ${realmPath}`}>
              <div className="prov-row">
                <span>CHAIN</span>
                <span>{isDemoMode ? 'sim-local' : 'onyx-1'}</span>
              </div>
              <div className="prov-path">{shortRealmPath(realmPath)}</div>
            </div>
          </div>
        </aside>

        {/* MAIN COMMAND VIEWPORT */}
        <main className="viewport">
          {/* TOP HEADER & METRICS */}
          <header className="hero-strip">
            <div>
              <div className="eyebrow">
                {isDemoMode
                  ? 'SANDBOX MODE // INTERACTIVE PREVIEW'
                  : 'LIVE ONYX-1 // GNO.LAND M-OF-N CUSTODY'}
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
              <div className="panel-label">NETWORK CONFIGURATION · ONYX TESTNET</div>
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
                  <button
                    type="button"
                    className="cyber-btn sm ghost"
                    onClick={() => advanceDemoBlocks(1)}
                  >
                    +1 BLK
                  </button>
                  <button
                    type="button"
                    className="cyber-btn sm cyan-outline"
                    onClick={() => advanceDemoBlocks(5)}
                  >
                    +5 BLK
                  </button>
                  <button type="button" className="cyber-btn sm subtle" onClick={resetDemo}>
                    RESET
                  </button>
                </div>
              </div>
              <div className="actor-row">
                {DEMO_ACTORS.map((actor) => (
                  <button
                    type="button"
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

          {/* LIVE ONYX VAULT LOOKUP BAR */}
          {!isDemoMode && tab === 'vaults' && (
            <form className="cyber-panel lookup-bar" onSubmit={handleLookupVault}>
              <div className="lookup-text">
                <span className="tag-lime">LIVE ONYX-1</span>
                <span>Inspect any public vault on Onyx by ID (e.g. Vault #1)</span>
              </div>
              <div className="lookup-controls">
                <input
                  type="number"
                  min="1"
                  placeholder="Vault ID (e.g. 1)"
                  value={lookupId}
                  onChange={(e) => setLookupId(e.target.value)}
                />
                <button type="submit" className="cyber-btn sm cyan-outline">
                  LOOKUP VAULT
                </button>
              </div>
            </form>
          )}

          {/* SYSTEM LOG / ALERTS */}
          {status && (
            <div className="sys-toast info">
              <span className="toast-dot info" aria-hidden="true" />
              <span className="toast-msg">{status}</span>
              {statusTxHash && (
                <a
                  href={getGnoScanTxUrl(statusTxHash)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="toast-tx-link"
                >
                  <span>GNOSCAN</span>
                  <ExternalLinkIcon />
                </a>
              )}
            </div>
          )}
          {error && (
            <div className="sys-toast error">
              <span className="toast-dot error" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {/* TAB 01: VAULTS */}
          {tab === 'vaults' && (
            <section className="stack">
              {vaults.length === 0 ? (
                !isDemoMode && !account ? (
                  <div className="cyber-panel empty-state">
                    <div className="panel-label">ONYX-1 TESTNET · WALLET CONNECTION</div>
                    <h2 className="vault-title" style={{ marginBottom: 10 }}>
                      Connect Your Adena Wallet
                    </h2>
                    <p className="lead" style={{ margin: '0 auto 22px' }}>
                      Connect <strong>Adena Wallet</strong> to deploy and manage M-of-N recovery
                      vaults on Gno.land Onyx Testnet, or launch the local simulator to test
                      quorum approvals and timelock mechanics.
                    </p>
                    <div className="rec-actions" style={{ justifyContent: 'center' }}>
                      <button type="button" className="cyber-btn primary" onClick={handleConnect}>
                        LINK ADENA WALLET (LIVE ONYX)
                      </button>
                      <button
                        type="button"
                        className="cyber-btn cyan-outline"
                        onClick={() => {
                          setIsDemoMode(true)
                          flash('Local simulator enabled with sample vaults.')
                          const firstGuarded = demoState.vaults.find((v) => v.guardians.length > 0)
                          if (firstGuarded) triggerSeal(firstGuarded.id)
                        }}
                      >
                        TRY INTERACTIVE DEMO
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="cyber-panel empty-state">
                    <div className="panel-label">NO VAULTS FOR {shortAddr(activeAddress)}</div>
                    <p className="lead" style={{ margin: '0 auto 18px' }}>
                      No vaults are registered for this address as owner or guardian. Deploy a
                      vault with backup wallets or trusted contacts to begin.
                    </p>
                    <button
                      type="button"
                      className="cyber-btn primary"
                      onClick={() => switchTab('create')}
                    >
                      + DEPLOY YOUR FIRST VAULT
                    </button>
                  </div>
                )
              ) : (
                vaults.map((v) => {
                  const prop = v.activeProposal
                  const isOwner = v.owner === activeAddress
                  const isGuardian = v.guardians.includes(activeAddress)
                  const panelOpen = openPanel?.vaultId === v.id ? openPanel.type : null

                  const stateTag = !prop
                    ? { label: 'ACTIVE • SAFE', cls: 'tag-lime' }
                    : prop.canExecute
                    ? { label: 'READY • UNLOCKED', cls: 'tag-cyan' }
                    : prop.quorumMetAt > 0
                    ? { label: `TIMELOCK: ${prop.remainingBlocks} BLK`, cls: 'tag-amber' }
                    : {
                        label: `RECOVERY: ${prop.approvals.length}/${v.threshold}`,
                        cls: 'tag-amber',
                      }

                  return (
                    <article
                      className={`cyber-panel vault-panel ${prop ? 'alert-border' : ''}`}
                      key={v.id}
                    >
                      <div className="corner-tl" />
                      <div className="corner-br" />

                      {/* STAMP SLAM-DOWN & SHOCKWAVE OVERLAY */}
                      {sealedVaultId === v.id && v.guardians.length > 0 && (
                        <div className="seal-overlay" aria-live="polite">
                          <div className="seal-stage">
                            <div
                              className={`seal-shockwave ${prop ? 'is-alert' : ''}`}
                              aria-hidden="true"
                            />
                            <div className="seal-slam-wrap">
                              <KithLockOrbitSeal
                                vaultId={v.id}
                                isAlert={Boolean(prop)}
                                size="lg"
                              />
                            </div>
                          </div>
                          <div className={`seal-overlay-badge ${prop ? 'is-alert' : ''}`}>
                            <CheckIcon />
                            <span>
                              {prop ? 'QUORUM SIGNATURE SEALED' : 'GUARDIAN QUORUM SEALED'}
                            </span>
                          </div>
                        </div>
                      )}

                      <div className="vault-top">
                        <div>
                          <div className="tag-row">
                            <span className="mono-id">VAULT #{String(v.id).padStart(2, '0')}</span>
                            <span className={stateTag.cls}>{stateTag.label}</span>
                            {isOwner && <span className="tag-role">ROLE: OWNER</span>}
                            {isGuardian && <span className="tag-role cyan">ROLE: GUARDIAN</span>}
                            {!isDemoMode && (
                              <a
                                href={getGnoWebVaultUrl(realmPath, v.id)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="vault-explorer-pill"
                                title="Verify vault state directly on GnoWeb Onyx"
                              >
                                <span>GNOWEB</span>
                                <ExternalLinkIcon />
                              </a>
                            )}
                          </div>
                          <h2 className="vault-title">{v.label}</h2>
                        </div>

                        <div className="vault-top-right">
                          {v.guardians.length > 0 && (
                            <KithLockOrbitSeal
                              vaultId={v.id}
                              isAlert={Boolean(prop)}
                              size="sm"
                              popIn={poppedVaultId === v.id}
                            />
                          )}
                          <div className="vault-bal">
                            <span className="bal-k">LOCKED BALANCE</span>
                            <div className="bal-v">
                              {formatGnot(v.balance)} <span>GNOT</span>
                            </div>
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
                          type="button"
                          className={`cyber-btn sm ${panelOpen === 'deposit' ? 'primary' : 'ghost'}`}
                          onClick={() =>
                            setOpenPanel(
                              panelOpen === 'deposit' ? null : { vaultId: v.id, type: 'deposit' }
                            )
                          }
                        >
                          + DEPOSIT
                        </button>
                        <button
                          type="button"
                          className={`cyber-btn sm ${panelOpen === 'withdraw' ? 'primary' : 'ghost'}`}
                          disabled={!isOwner}
                          onClick={() => {
                            setWithdrawTo(activeAddress)
                            setOpenPanel(
                              panelOpen === 'withdraw' ? null : { vaultId: v.id, type: 'withdraw' }
                            )
                          }}
                        >
                          ↑ WITHDRAW
                        </button>
                        <button
                          type="button"
                          className={`cyber-btn sm ${panelOpen === 'guardians' ? 'primary' : 'ghost'}`}
                          disabled={!isOwner || Boolean(prop)}
                          onClick={() =>
                            setOpenPanel(
                              panelOpen === 'guardians'
                                ? null
                                : { vaultId: v.id, type: 'guardians' }
                            )
                          }
                        >
                          EDIT GUARDIANS
                        </button>
                        {isGuardian && !prop && (
                          <button
                            type="button"
                            className="cyber-btn sm amber-outline"
                            onClick={() => {
                              setRecVaultId(String(v.id))
                              switchTab('guardian')
                              flash(
                                `Selected Vault #${String(v.id).padStart(2, '0')} (${v.label}) for recovery. Enter the new owner address.`
                              )
                            }}
                          >
                            INITIATE RECOVERY
                          </button>
                        )}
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
                          <button
                            type="button"
                            className="cyber-btn sm primary"
                            onClick={() => handleDeposit(v.id)}
                          >
                            CONFIRM DEPOSIT
                          </button>
                        </div>
                      )}

                      {panelOpen === 'withdraw' && (
                        <div className="sub-drawer">
                          <label className="field">
                            <span>RECIPIENT ADDRESS</span>
                            <input
                              value={withdrawTo}
                              onChange={(e) => setWithdrawTo(e.target.value)}
                            />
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
                          <button
                            type="button"
                            className="cyber-btn sm primary"
                            onClick={() => handleWithdraw(v.id)}
                          >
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
                          <button
                            type="button"
                            className="cyber-btn sm primary"
                            onClick={() => handleAddGuardian(v.id)}
                          >
                            ENROLL GUARDIAN
                          </button>
                        </div>
                      )}

                      {/* GUARDIAN SECURITY NODES */}
                      <div className="nodes-wrap">
                        <div className="section-micro">TRUSTED GUARDIANS</div>
                        <div className="nodes-grid">
                          {v.guardians.map((g, idx) => {
                            const signed = Boolean(prop?.approvals.includes(g))
                            const isSelfGuardian = g === activeAddress
                            const meta = actorMeta(g)
                            const hasDistinctLabel = meta.label !== shortAddr(g)
                            const copyId = `${v.id}:${g}`
                            const isCopied = copiedKey === copyId
                            return (
                              <div
                                key={g}
                                className={`node-card ${signed ? 'signed' : ''} ${
                                  isSelfGuardian ? 'is-you' : ''
                                }`}
                              >
                                <div className="node-top">
                                  <div className="node-top-left">
                                    <span className="node-idx">GUARDIAN 0{idx + 1}</span>
                                    {isSelfGuardian && <span className="you-badge">YOU</span>}
                                  </div>
                                  <span className={`node-state ${signed ? 'signed' : ''}`}>
                                    <span
                                      className={`g-status-dot ${signed ? 'signed' : 'standby'}`}
                                    />
                                    {signed ? 'SIGNED' : 'STANDBY'}
                                  </span>
                                </div>
                                {hasDistinctLabel && (
                                  <div className="node-name" title={g}>
                                    {meta.label}
                                  </div>
                                )}
                                <div className="node-addr-row">
                                  <span className="node-addr" title={g}>
                                    {shortAddr(g)}
                                  </span>
                                  <button
                                    type="button"
                                    className={`copy-btn ${isCopied ? 'copied' : ''}`}
                                    onClick={() => handleCopyAddress(copyId, g)}
                                    title="Copy full g1... address"
                                  >
                                    {isCopied ? 'COPIED' : 'COPY'}
                                  </button>
                                </div>
                                {panelOpen === 'guardians' && (
                                  <button
                                    type="button"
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
                      {prop && (() => {
                        const hasSigned = prop.approvals.includes(activeAddress)
                        const canGuardianApprove = isGuardian && !hasSigned
                        const quorumMet = prop.quorumMetAt > 0
                        const isUnlocked = Boolean(prop.canExecute)

                        const isSignedGuardian = isGuardian && hasSigned
                        const approveClass = isSignedGuardian
                          ? 'cyber-btn sm verified-disabled'
                          : canGuardianApprove
                          ? 'cyber-btn sm approve-highlight'
                          : 'cyber-btn sm subtle'

                        const vetoClass = isOwner
                          ? 'cyber-btn sm danger-emphasis'
                          : 'cyber-btn sm danger'

                        const finalizeLabel = !quorumMet
                          ? `QUORUM (${prop.approvals.length}/${v.threshold})`
                          : prop.remainingBlocks > 0
                          ? `LOCKED (${prop.remainingBlocks} BLK LEFT)`
                          : 'FINALIZE TRANSFER'
                        const finalizeClass = isUnlocked
                          ? 'cyber-btn sm primary ready-glow'
                          : 'cyber-btn sm locked-btn'

                        return (
                          <div className="recovery-console">
                            <div className="rec-head">
                              <div>
                                <div className="rec-title">RECOVERY SEQUENCE ACTIVE</div>
                                <div className="rec-target">
                                  TARGET OWNER &rarr;{' '}
                                  <code>{actorMeta(prop.proposedOwner).label}</code>{' '}
                                  <span className="muted-mono">
                                    ({shortAddr(prop.proposedOwner)})
                                  </span>
                                </div>
                              </div>
                              <div className="rec-quorum">
                                <span>QUORUM</span>
                                <strong>
                                  {prop.approvals.length}/{v.threshold}
                                </strong>
                              </div>
                            </div>

                            {quorumMet && (
                              <div className="timelock-box">
                                <div className="tl-meta">
                                  <span>SECURITY TIMELOCK</span>
                                  <span className={isUnlocked ? 'txt-cyan' : 'txt-amber'}>
                                    {isUnlocked
                                      ? 'Timelock elapsed · Ready for execution'
                                      : `${prop.remainingBlocks} block(s) remaining · Owner veto enabled`}
                                  </span>
                                </div>
                                <SegmentedTimelock
                                  total={v.timelockBlocks}
                                  remaining={prop.remainingBlocks}
                                  ready={isUnlocked}
                                />
                              </div>
                            )}

                            <div className="rec-actions">
                              <button
                                type="button"
                                className={approveClass}
                                disabled={!canGuardianApprove}
                                title={
                                  isSignedGuardian
                                    ? 'You already signed this recovery proposal'
                                    : !isGuardian
                                    ? 'Switch to an unsigned Guardian to approve'
                                    : 'Sign recovery approval as Guardian'
                                }
                                onClick={() => handleRecoveryAction('ApproveRecovery', v.id)}
                              >
                                {isSignedGuardian && <CheckIcon />}
                                <span>
                                  {isSignedGuardian ? 'ALREADY SIGNED' : 'APPROVE (GUARDIAN)'}
                                </span>
                              </button>
                              <button
                                type="button"
                                className={vetoClass}
                                disabled={!isOwner}
                                title={
                                  isOwner
                                    ? 'Cancel and abort this recovery immediately'
                                    : 'Only the current Vault Owner can veto'
                                }
                                onClick={() => handleRecoveryAction('CancelRecovery', v.id)}
                              >
                                ABORT / VETO (OWNER)
                              </button>
                              <button
                                type="button"
                                className={finalizeClass}
                                disabled={!isUnlocked}
                                title={
                                  !quorumMet
                                    ? 'Waiting for guardian quorum'
                                    : !isUnlocked
                                    ? `Timelock active: ${prop.remainingBlocks} block(s) remaining`
                                    : 'Execute ownership transfer'
                                }
                                onClick={() => handleRecoveryAction('ExecuteRecovery', v.id)}
                              >
                                {!isUnlocked && <LockIcon />}
                                <span>{finalizeLabel}</span>
                              </button>
                            </div>
                          </div>
                        )
                      })()}

                      {/* VAULT ACTIVITY HISTORY & EXPLORER PROOF */}
                      {(() => {
                        const sourceHistory = isDemoMode
                          ? demoHistory
                          : liveHistory.filter(
                              (h) => !h.realmPath || h.realmPath === realmPath
                            )
                        const vaultEvents = sourceHistory
                          .filter((h) => Number(h.vaultId) === Number(v.id))
                          .slice(0, 6)

                        if (vaultEvents.length === 0) return null

                        return (
                          <div className="activity-wrap">
                            <div className="activity-head">
                              <span className="section-micro" style={{ marginBottom: 0 }}>
                                ACTIVITY HISTORY
                              </span>
                              {!isDemoMode && (
                                <a
                                  href={getGnoWebVaultUrl(realmPath, v.id)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="activity-ext-link"
                                >
                                  <span>VERIFY ON GNOWEB</span>
                                  <ExternalLinkIcon />
                                </a>
                              )}
                            </div>

                            <div className="activity-list">
                              {vaultEvents.map((ev) => {
                                const isWithdraw = ev.type === 'WITHDRAW'
                                const isDeposit = ev.type === 'DEPOSIT' || ev.type === 'CREATED'
                                const targetDisplay = isValidGnoAddress(ev.target)
                                  ? actorMeta(ev.target).label
                                  : ev.target
                                return (
                                  <div className="activity-row" key={ev.id}>
                                    <div className="act-left">
                                      <span
                                        className={`act-type ${
                                          isWithdraw
                                            ? 'out'
                                            : isDeposit
                                            ? 'in'
                                            : 'neutral'
                                        }`}
                                      >
                                        {ev.type}
                                      </span>
                                      {ev.amountUgnot > 0 && (
                                        <span
                                          className={`act-amount ${isWithdraw ? 'out' : 'in'}`}
                                        >
                                          {isWithdraw ? '-' : '+'}
                                          {formatGnot(ev.amountUgnot)} GNOT
                                        </span>
                                      )}
                                      {targetDisplay && (
                                        <span className="act-target">
                                          &rarr; {targetDisplay}
                                        </span>
                                      )}
                                    </div>

                                    <div className="act-right">
                                      <span className="act-time">{ev.timestamp}</span>
                                      {ev.txHash ? (
                                        <a
                                          href={getGnoScanTxUrl(ev.txHash)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="act-tx-btn"
                                          title={`View TX ${ev.txHash} on GnoScan (onyx-1)`}
                                        >
                                          <span>TX {ev.txHash.slice(0, 6)}..</span>
                                          <ExternalLinkIcon />
                                        </a>
                                      ) : ev.simulated ? (
                                        <span className="act-sim-tag">SIM-LOCAL</span>
                                      ) : (
                                        <a
                                          href={getGnoWebVaultUrl(realmPath, v.id)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="act-tx-btn"
                                        >
                                          <span>EXPLORER</span>
                                          <ExternalLinkIcon />
                                        </a>
                                      )}
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          </div>
                        )
                      })()}
                    </article>
                  )
                })
              )}
            </section>
          )}

          {/* TAB 02: CREATE VAULT */}
          {tab === 'create' && (
            <form className="cyber-panel form-panel" onSubmit={handleCreateVault}>
              <div className="panel-head-row">
                <div className="panel-label" style={{ marginBottom: 0 }}>
                  DEPLOY VAULT · M-OF-N POLICY
                </div>
                {isDemoMode && (
                  <button
                    type="button"
                    className="cyber-btn sm cyan-outline"
                    onClick={fillDemoGuardians}
                  >
                    FILL SANDBOX DEMO ADDRESSES
                  </button>
                )}
              </div>

              <p className="lead">
                Assign separate backup wallet addresses (self-custody recovery) or trusted contacts
                (social recovery). Verify every guardian address before signing.
              </p>

              <label className="field">
                <span>VAULT NAME</span>
                <input
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. Personal Savings Vault"
                  required
                />
              </label>

              <div className="field">
                <div className="panel-head-row">
                  <span>GUARDIAN ADDRESSES ({guardianInputs.length})</span>
                  <button
                    type="button"
                    className="cyber-btn sm ghost"
                    onClick={addGuardianRow}
                  >
                    + ADD GUARDIAN
                  </button>
                </div>

                <div className="guardian-input-list">
                  {guardianInputs.map((val, idx) => {
                    const trimmed = val.trim()
                    const isSelf = trimmed !== '' && trimmed === activeAddress
                    const badFormat = trimmed !== '' && !isValidGnoAddress(trimmed)
                    return (
                      <div key={idx} className="guardian-input-row">
                        <span className="g-row-idx">G-0{idx + 1}</span>
                        <input
                          value={val}
                          onChange={(e) => updateGuardianInput(idx, e.target.value)}
                          placeholder="Paste trusted g1... address (your backup wallet or friend)"
                          className={isSelf || badFormat ? 'input-err' : ''}
                          required
                        />
                        {guardianInputs.length > 1 && (
                          <button
                            type="button"
                            className="cyber-btn sm danger"
                            onClick={() => removeGuardianRow(idx)}
                            title="Remove guardian"
                          >
                            &times;
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
                <small className="field-hint">
                  Your connected Owner address
                  {activeAddress ? (
                    <>
                      {' '}(<code>{shortAddr(activeAddress)}</code>)
                    </>
                  ) : null}{' '}
                  cannot be used as a guardian. Use separate backup wallets or trusted people.
                </small>
              </div>

              <div className="grid-3">
                <label className="field">
                  <span>QUORUM THRESHOLD (M)</span>
                  <input
                    type="number"
                    min="1"
                    max={Math.max(1, guardianInputs.length)}
                    value={threshold}
                    onChange={(e) => setThreshold(Number(e.target.value))}
                    required
                  />
                  <small className="field-hint">
                    Min approvals required (1 to {guardianInputs.length}).
                  </small>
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
                  <small className="field-hint">Safety delay before transfer executes.</small>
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
                  <small className="field-hint">Optional GNOT to lock inside vault.</small>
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
          {tab === 'guardian' && (() => {
            const guardedVaults = vaults.filter((v) => v.guardians.includes(activeAddress))
            return (
              <section className="cyber-panel form-panel">
                <div className="panel-label">GUARDIAN RECOVERY CONSOLE</div>
                <p className="lead">
                  Initiate, co-sign, or execute ownership rotation for a vault where your wallet is
                  a registered guardian. Guarded vaults are discovered automatically by your
                  connected address.
                </p>

                {guardedVaults.length > 0 && (
                  <div className="guarded-picker">
                    <span className="section-micro" style={{ marginBottom: 0 }}>
                      YOUR GUARDED VAULTS (CLICK TO SELECT)
                    </span>
                    <div className="actor-row">
                      {guardedVaults.map((gv) => (
                        <button
                          type="button"
                          key={gv.id}
                          className={`actor-chip ${String(gv.id) === String(recVaultId) ? 'active' : ''}`}
                          onClick={() => setRecVaultId(String(gv.id))}
                        >
                          <span className="actor-code">#{String(gv.id).padStart(2, '0')}</span>
                          <span>{gv.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid-2">
                  <label className="field">
                    <span>TARGET VAULT ID</span>
                    <input
                      type="number"
                      min="1"
                      placeholder="e.g. 1"
                      value={recVaultId}
                      onChange={(e) => setRecVaultId(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>NEW OWNER ADDRESS (g1...)</span>
                    <input
                      value={recNewOwner}
                      onChange={(e) => setRecNewOwner(e.target.value)}
                      placeholder="Paste the new wallet address g1..."
                    />
                  </label>
                </div>

                <div className="rec-actions">
                  <button
                    type="button"
                    className="cyber-btn primary"
                    onClick={() => handleRecoveryAction('InitiateRecovery', recVaultId, recNewOwner)}
                  >
                    01 / INITIATE RECOVERY
                  </button>
                  <button
                    type="button"
                    className="cyber-btn ghost"
                    onClick={() => handleRecoveryAction('ApproveRecovery', recVaultId)}
                  >
                    02 / CO-SIGN APPROVAL
                  </button>
                  <button
                    type="button"
                    className="cyber-btn cyan-outline"
                    onClick={() => handleRecoveryAction('ExecuteRecovery', recVaultId)}
                  >
                    03 / EXECUTE TRANSFER
                  </button>
                </div>
              </section>
            )
          })()}

          {/* TAB 04: HOW TO USE */}
          {tab === 'howto' && (
            <section className="stack">
              <div className="cyber-panel">
                <div className="panel-label">PROTOCOL SPECIFICATION</div>
                <h2 className="vault-title">Key Recovery Architecture on Gno.land</h2>
                <p className="lead">
                  Standard externally owned accounts rely on a single private key.{' '}
                  <strong>KithLock</strong> decouples spending authority from recovery authority:
                  only the active owner can transfer locked GNOT, while a configured M-of-N
                  guardian quorum can rotate ownership after a mandatory block timelock.
                </p>
              </div>

              <div className="phase-grid">
                <div className="cyber-panel phase-card">
                  <div className="phase-num">PHASE 01</div>
                  <h3>Configure Social or Self-Custody Guardians</h3>
                  <p>
                    Deploy a vault in <strong>02 DEPLOY VAULT</strong> and register{' '}
                    <code>g1...</code> guardian addresses. Guardians may be separate devices you
                    control (self-recovery), trusted contacts (social recovery), or a hybrid set.
                  </p>
                </div>
                <div className="cyber-panel phase-card">
                  <div className="phase-num">PHASE 02</div>
                  <h3>Non-Custodial Spending Control</h3>
                  <p>
                    Guardians hold zero withdrawal authority over locked GNOT. Only the current
                    vault owner can execute withdrawals or update the guardian set.
                  </p>
                </div>
                <div className="cyber-panel phase-card">
                  <div className="phase-num">PHASE 03</div>
                  <h3>Quorum Ownership Rotation</h3>
                  <p>
                    If the primary key is lost, generate a new Gno address and collect{' '}
                    <strong>M guardian</strong> approvals in <strong>03 GUARDIAN OPS</strong> to
                    propose ownership rotation.
                  </p>
                </div>
                <div className="cyber-panel phase-card">
                  <div className="phase-num">PHASE 04</div>
                  <h3>Deterministic Timelock &amp; Owner Veto</h3>
                  <p>
                    Once quorum is reached, a deterministic block timelock enforces a waiting
                    window. If an unauthorized proposal is submitted, the current owner can cancel
                    it via <strong>ABORT / VETO</strong> prior to execution.
                  </p>
                </div>
              </div>

              <div className="cyber-panel drill-panel">
                <div className="panel-label">QUICKSTART SIMULATION</div>
                <ol className="drill-steps">
                  <li>
                    Open <strong>01 VAULTS</strong> in Demo Sandbox mode.{' '}
                    <strong>Vault #01</strong> begins with <code>2/2</code> guardian signatures and{' '}
                    <code>4 blocks</code> remaining on its timelock.
                  </li>
                  <li>
                    Use <code>+5 BLK</code> in the simulator bar to advance chain height past the
                    timelock threshold.
                  </li>
                  <li>
                    Select <code>NEW Alice #2</code> and execute <strong>FINALIZE TRANSFER</strong>.
                    Ownership rotates to the new address and <strong>WITHDRAW</strong> unlocks.
                  </li>
                  <li>
                    To verify owner defense, click <code>RESET</code>, remain on{' '}
                    <code>OWN Alice</code>, and invoke <strong>ABORT / VETO</strong> to cancel the
                    proposal immediately.
                  </li>
                </ol>
                <button
                  type="button"
                  className="cyber-btn primary"
                  onClick={() => switchTab('vaults')}
                >
                  OPEN VAULT COMMAND &rarr;
                </button>
              </div>
            </section>
          )}
        </main>
      </div>
    </>
  )
}
