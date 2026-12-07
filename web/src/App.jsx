import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ADENA_CONNECTED_KEY,
  DEFAULT_REALM_PATH,
  DEFAULT_RPC_URL,
  callRealm,
  connectAdena,
  hasAdena,
  isValidGnoAddress,
  queryEval,
  reconnectAdenaSilent,
  subscribeAdenaEvents,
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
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
      title={isAlert ? 'Recovery Sequence Active — Quorum Locked' : 'KithLock Sealed — Guardians Armed'}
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
  const [error, setError] = useState('')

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
      flash(`SESSION RESTORED // ${shortAddr(restored.address)} on Onyx Testnet`)
      await refreshVaults(restored.address)

      subscribeAdenaEvents(async (nextAddr) => {
        if (!active || !nextAddr) return
        if (localStorage.getItem(ADENA_CONNECTED_KEY) !== '1') return
        const addrStr = typeof nextAddr === 'string' ? nextAddr : nextAddr?.address
        if (!addrStr) return
        setAccount((prev) => ({ ...(prev || {}), address: addrStr }))
        setIsDemoMode(false)
        flash(`ACCOUNT SWITCHED // ${shortAddr(addrStr)}`)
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

  function flash(msg) {
    setError('')
    setStatus(msg)
  }

  function fail(msg) {
    setStatus('')
    setError(msg)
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
    setLabel('COLD STORAGE // 03')
    setGuardianInputs([DEMO_ACTORS[1].addr, DEMO_ACTORS[2].addr, DEMO_ACTORS[3].addr])
    setThreshold(2)
    setTimelock(10)
    setInitialGnot('1.5')
    flash('DEMO PRESET // Loaded 3 sandbox guardians (Bob, Carol, Dave).')
  }

  async function handleConnect() {
    flash('HANDSHAKE // Connecting to Adena Wallet (onyx-1)...')
    try {
      const acct = await connectAdena()
      localStorage.setItem(ADENA_CONNECTED_KEY, '1')
      setAccount(acct)
      setIsDemoMode(false)
      clearFormsForLive()
      flash(`SESSION ACTIVE // ${shortAddr(acct.address)} on Onyx Testnet`)
      await refreshVaults(acct.address, { celebrateSeal: true })

      subscribeAdenaEvents(async (nextAddr) => {
        if (localStorage.getItem(ADENA_CONNECTED_KEY) !== '1') return
        const addrStr = typeof nextAddr === 'string' ? nextAddr : nextAddr?.address
        if (!addrStr) return
        setAccount((prev) => ({ ...(prev || {}), address: addrStr }))
        setIsDemoMode(false)
        flash(`ACCOUNT SWITCHED // ${shortAddr(addrStr)}`)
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
    flash('DISCONNECTED // Wallet session cleared.')
  }

  async function refreshVaults(addr = account?.address, opts = {}) {
    if (!addr) return []
    flash('SYNCING // Querying Onyx testnet RPC...')
    try {
      const raw = await queryEval(rpcUrl, realmPath, `GetVaultsForAddressJSON("${addr}")`)
      const parsed = JSON.parse(raw)
      setLiveVaults(parsed)
      setIsDemoMode(false)
      flash(
        parsed.length > 0
          ? `SYNC COMPLETE // Loaded ${parsed.length} live vault(s) for ${shortAddr(addr)}`
          : `CONNECTED // No vaults yet for ${shortAddr(addr)}. Open 02 / DEPLOY VAULT to create one.`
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
      fail(`RPC query failed (${e.message}). Verify RPC URL & Realm Path in Config.`)
      return []
    }
  }

  async function handleLookupVault(e) {
    e.preventDefault()
    const idNum = Number(lookupId)
    if (!Number.isInteger(idNum) || idNum < 1) {
      return fail('Enter a valid Vault ID (e.g. 1).')
    }
    flash(`QUERYING // Fetching Vault #${idNum} from Onyx...`)
    try {
      const raw = await queryEval(rpcUrl, realmPath, `GetVaultSummaryJSON(${idNum})`)
      const found = JSON.parse(raw)
      setLiveVaults((prev) => {
        const exists = prev.some((v) => v.id === found.id)
        return exists ? prev.map((v) => (v.id === found.id ? found : v)) : [found, ...prev]
      })
      flash(`FOUND // Vault #${found.id} ("${found.label}") loaded from Onyx testnet.`)
      setLookupId('')
    } catch (err) {
      fail(`Vault #${idNum} lookup failed (${err.message}).`)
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
      flash(`VAULT DEPLOYED // #0${nextId} (${newVault.label}) armed in simulator.`)
      switchTab('vaults')
      triggerSeal(nextId)
      return
    }

    if (!account) return fail('Connect Adena Wallet first.')
    flash('SIGNING // Confirm CreateVault in Adena Wallet...')
    try {
      const send = ugnotAmt > 0 ? `${ugnotAmt}ugnot` : ''
      await callRealm({
        realmPath,
        func: 'CreateVault',
        args: [vaultLabel, guardians.join(','), threshold, timelock],
        send,
        maxDeposit: '5000000ugnot',
        caller: account.address,
      })
      flash('BROADCASTED // Waiting for Onyx block confirmation...')
      clearFormsForLive()
      await sleep(2500)
      switchTab('vaults')
      await refreshVaults(account.address, { sealNewest: true })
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

    flash(`SIGNING // Depositing ${formatGnot(ugnotAmt)} GNOT...`)
    try {
      await callRealm({
        realmPath,
        func: 'Deposit',
        args: [vaultId],
        send: `${ugnotAmt}ugnot`,
        maxDeposit: '2000000ugnot',
        caller: account.address,
      })
      setOpenPanel(null)
      flash('CONFIRMED // Syncing updated balance...')
      await sleep(2500)
      await refreshVaults()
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
        return fail('ACCESS DENIED // Only current owner can withdraw.')
      }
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

    flash(`SIGNING // Withdrawing ${formatGnot(ugnotAmt)} GNOT...`)
    try {
      await callRealm({
        realmPath,
        func: 'Withdraw',
        args: [vaultId, to, ugnotAmt],
        maxDeposit: '2000000ugnot',
        caller: account.address,
      })
      setOpenPanel(null)
      flash('CONFIRMED // Syncing updated balance...')
      await sleep(2500)
      await refreshVaults()
    } catch (err) {
      fail(err.message)
    }
  }

  async function handleAddGuardian(vaultId) {
    const g = newGuardianAddr.trim()
    if (!isValidGnoAddress(g)) return fail('Enter a valid 40-char g1... guardian address.')

    if (isDemoMode) {
      const target = vaults.find((v) => v.id === vaultId)
      if (target.owner !== activeAddress) return fail('ACCESS DENIED // Owner signature required.')
      if (target.activeProposal) {
        return fail('LOCKED // Cannot mutate guardians during active recovery.')
      }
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
      triggerSeal(vaultId)
      return flash(`GUARDIAN ADDED // ${actorMeta(g).label} enrolled on VAULT #${vaultId}`)
    }

    await runLiveAction('AddGuardian', [vaultId, g], { sealVaultId: vaultId })
    setNewGuardianAddr('')
  }

  async function handleRemoveGuardian(vaultId, g) {
    if (isDemoMode) {
      const target = vaults.find((v) => v.id === vaultId)
      if (target.owner !== activeAddress) return fail('ACCESS DENIED // Owner signature required.')
      if (target.activeProposal) {
        return fail('LOCKED // Cannot mutate guardians during active recovery.')
      }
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
      triggerSeal(vaultId)
      return flash(`GUARDIAN REVOKED // ${actorMeta(g).label} removed from VAULT #${vaultId}`)
    }

    await runLiveAction('RemoveGuardian', [vaultId, g], { sealVaultId: vaultId })
  }

  async function runLiveAction(func, args, opts = {}) {
    if (!account) return fail('Connect Adena Wallet first.')
    flash(`SIGNING // Confirm ${func} in Adena Wallet...`)
    try {
      await callRealm({
        realmPath,
        func,
        args,
        maxDeposit: '3000000ugnot',
        caller: account.address,
      })
      flash(`CONFIRMED // ${func} broadcast! Syncing Onyx state...`)
      await sleep(2500)
      await refreshVaults(account.address)
      if (opts.sealVaultId) triggerSeal(opts.sealVaultId)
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
      return fail('Enter a valid 40-char g1... address for the New Owner.')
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
        return fail('GUARDIAN REQUIRED // Switch simulator role to a guardian of this vault.')
      }
      if (v.activeProposal) return fail('CONFLICT // Recovery proposal already active.')
      if (newOwnerArg.trim() === v.owner) {
        return fail('INVALID TARGET // Proposed owner must differ from current owner.')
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
      triggerSeal(id)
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
      return flash(
        `KEY TRANSFERRED // VAULT #${id} ownership now belongs to ${actorMeta(nextOwner).label}.`
      )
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
              {mobileMenuOpen ? '✕' : '⚙'}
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
                    flash('EXITED DEMO // Switched back to Live Onyx Testnet mode.')
                  } else {
                    setIsDemoMode(true)
                    flash('DEMO SANDBOX ACTIVE // Using simulated Alice/Bob/Carol wallets (not real funds).')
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
                  {isDemoMode ? 'SIM // LOCAL' : 'ONYX-1'}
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
                      flash('EXITED DEMO // Switched back to Live Onyx Testnet mode.')
                    } else {
                      setIsDemoMode(true)
                      flash('DEMO SANDBOX ACTIVE // Using simulated Alice/Bob/Carol wallets (not real funds).')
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
                !isDemoMode && !account ? (
                  <div className="cyber-panel empty-state">
                    <div className="panel-label">LIVE ONYX-1 // READY TO CONNECT</div>
                    <h2 className="vault-title" style={{ marginBottom: 10 }}>
                      Connect Your Adena Wallet
                    </h2>
                    <p className="lead" style={{ margin: '0 auto 22px' }}>
                      No vaults are shown yet because you haven&apos;t connected a wallet. Connect{' '}
                      <strong>Adena Wallet</strong> to create your own vault with your own backup
                      wallets or trusted friends — or try the interactive Demo Sandbox first.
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
                          flash('DEMO SANDBOX ACTIVE // Sample vaults loaded for testing only.')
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
                      You haven&apos;t created a KithLock vault with this wallet yet (and aren&apos;t
                      listed as a guardian on any vault yet). Create your first vault with your own
                      backup wallets or trusted friends!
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
                            {prop ? '✓ QUORUM SIGNATURE SEALED' : '✓ GUARDIAN QUORUM SEALED'}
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
                                    {isCopied ? 'COPIED!' : 'COPY'}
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

                        const approveLabel =
                          isGuardian && hasSigned ? '✓ ALREADY SIGNED' : 'APPROVE (GUARDIAN)'
                        const approveClass =
                          isGuardian && hasSigned
                            ? 'cyber-btn sm verified-disabled'
                            : canGuardianApprove
                            ? 'cyber-btn sm approve-highlight'
                            : 'cyber-btn sm subtle'

                        const vetoClass = isOwner
                          ? 'cyber-btn sm danger-emphasis'
                          : 'cyber-btn sm danger'

                        const finalizeLabel = !quorumMet
                          ? `🔒 QUORUM (${prop.approvals.length}/${v.threshold})`
                          : prop.remainingBlocks > 0
                          ? `🔒 LOCKED (${prop.remainingBlocks} BLK LEFT)`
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
                                      ? 'WINDOW ELAPSED // READY FOR EXECUTION'
                                      : `${prop.remainingBlocks} BLOCK(S) REMAINING // OWNER VETO ENABLED`}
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
                                  isGuardian && hasSigned
                                    ? 'You already signed this recovery proposal'
                                    : !isGuardian
                                    ? 'Switch to an unsigned Guardian to approve'
                                    : 'Sign recovery approval as Guardian'
                                }
                                onClick={() => handleRecoveryAction('ApproveRecovery', v.id)}
                              >
                                {approveLabel}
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
                                {finalizeLabel}
                              </button>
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
                  NEW CUSTODY CONTRACT // M-OF-N POLICY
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
                Enter your own backup wallet addresses (Self-Recovery) or trusted friends/family
                addresses (Social Recovery). Never paste addresses you don&apos;t know or control!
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
          {tab === 'guardian' && (
            <section className="cyber-panel form-panel">
              <div className="panel-label">GUARDIAN RECOVERY CONSOLE</div>
              <p className="lead">
                Assisting a vault owner (or using your own backup guardian wallet) to recover a lost
                key? Enter the Vault ID and the brand-new Gno address below.
              </p>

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
                  control your funds, while your trusted guardians can rotate your lost key through
                  a timelocked quorum.
                </p>
              </div>

              <div className="phase-grid">
                <div className="cyber-panel phase-card">
                  <div className="phase-num">PHASE 01</div>
                  <h3>Choose Social or Self-Custody Guardians</h3>
                  <p>
                    Create a vault in <strong>02 / DEPLOY VAULT</strong> and assign any{' '}
                    <code>g1...</code> addresses as Guardians — either{' '}
                    <strong>trusted friends/family</strong> (Social Recovery),{' '}
                    <strong>your own backup wallets</strong> on a phone/hardware device
                    (Self-Recovery), or a hybrid of both.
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
                    Generate a fresh wallet, then ask <strong>M guardians</strong> (or use your own
                    backup guardian wallets) to initiate and approve the transfer in{' '}
                    <strong>03 / GUARDIAN OPS</strong>.
                  </p>
                </div>
                <div className="cyber-panel phase-card">
                  <div className="phase-num">PHASE 04</div>
                  <h3>Timelock &amp; Owner Veto</h3>
                  <p>
                    After quorum is reached, a mandatory <strong>block timelock</strong> ticks down.
                    If guardians ever collude maliciously, click <strong>ABORT / VETO</strong> to
                    kill the proposal instantly.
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
                    Click <code>+5 BLK</code> in the sandbox bar to watch the segmented timelock
                    unlock.
                  </li>
                  <li>
                    Select <code>NEW Alice #2</code> in the role bar and click{' '}
                    <strong>FINALIZE TRANSFER</strong> — ownership rotates and{' '}
                    <strong>WITHDRAW</strong> unlocks for the new wallet!
                  </li>
                  <li>
                    Or hit <code>RESET</code>, stay on <code>OWN Alice</code>, and press{' '}
                    <strong>ABORT / VETO</strong> to block the takeover.
                  </li>
                </ol>
                <button
                  type="button"
                  className="cyber-btn primary"
                  onClick={() => switchTab('vaults')}
                >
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
