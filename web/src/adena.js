// Adena Wallet & Gno.land Onyx Testnet RPC helper for KithLock

export const DEFAULT_RPC_URL = 'https://rpc.onyx.testnets.gno.land:443'
export const DEFAULT_CHAIN_ID = 'onyx-1'
export const DEFAULT_REALM_PATH =
  'gno.land/r/g1c8y2h0yr8t7kau6kvwp6ct6ayc0edh4mcuwtlq/kithlock/v1/vault'

export function getGnoScanTxUrl(txHash, chainId = DEFAULT_CHAIN_ID) {
  if (!txHash) return ''
  return `https://gnoscan.io/transactions/details?txhash=${encodeURIComponent(txHash)}&chainId=${encodeURIComponent(chainId)}`
}

export function getGnoWebVaultUrl(realmPath, vaultId) {
  const clean = (realmPath || DEFAULT_REALM_PATH).replace(/^gno\.land\//, '')
  return `https://onyx.testnets.gno.land/${clean}:vault/${vaultId}`
}

export function extractTxHash(resData) {
  if (!resData) return ''
  if (typeof resData === 'string') return resData
  return resData.hash || resData.txHash || resData.tx_hash || ''
}

export function isValidGnoAddress(addr) {
  return /^g1[0-9a-z]{38}$/.test((addr || '').trim())
}

export const ADENA_CONNECTED_KEY = 'kithlock_adena_connected'

export function hasAdena() {
  return typeof window !== 'undefined' && Boolean(window.adena)
}

async function waitForAdena(timeoutMs = 800) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (hasAdena()) return true
    await new Promise((r) => setTimeout(r, 80))
  }
  return hasAdena()
}

export async function reconnectAdenaSilent() {
  if (typeof window === 'undefined') return null
  if (localStorage.getItem(ADENA_CONNECTED_KEY) !== '1') return null

  const ready = await waitForAdena(800)
  if (!ready) return null

  try {
    const acct = await window.adena.GetAccount()
    if (acct?.status === 'success' && acct?.data?.address) {
      return acct.data
    }
  } catch {
    // Wallet may be locked or permission revoked; fail silently on auto-restore
  }
  return null
}

let accountChangeHandler = null
let adenaListenerBound = false

export function subscribeAdenaEvents(onAccountChanged) {
  accountChangeHandler = typeof onAccountChanged === 'function' ? onAccountChanged : null
  if (!hasAdena() || typeof window.adena.On !== 'function') return () => {}
  if (!adenaListenerBound) {
    try {
      window.adena.On('changedAccount', (newAddr) => {
        if (accountChangeHandler) {
          accountChangeHandler(newAddr)
        }
      })
      adenaListenerBound = true
    } catch {
      // Ignore if wallet version doesn't expose event listener
    }
  }
  return () => {
    accountChangeHandler = null
  }
}

export async function connectAdena() {
  if (!hasAdena()) {
    throw new Error('Adena Wallet extension not found. Install Adena to sign transactions on Onyx.')
  }
  await window.adena.AddEstablish('KithLock')

  // Prompt switch to onyx-1 if Adena supports SwitchNetwork
  try {
    if (typeof window.adena.GetNetwork === 'function') {
      const net = await window.adena.GetNetwork()
      const currentChain = net?.data?.chainId
      if (currentChain && currentChain !== DEFAULT_CHAIN_ID && typeof window.adena.SwitchNetwork === 'function') {
        await window.adena.SwitchNetwork(DEFAULT_CHAIN_ID)
      }
    }
  } catch {
    // User can still switch manually inside Adena if custom network isn't registered yet
  }

  const acct = await window.adena.GetAccount()
  if (acct.status !== 'success' || !acct.data?.address) {
    throw new Error(acct.message || 'Failed to read Adena account')
  }
  return acct.data
}

export async function callRealm({
  realmPath,
  func,
  args = [],
  send = '',
  maxDeposit = '5000000ugnot',
  caller,
}) {
  if (!hasAdena()) {
    throw new Error('Adena Wallet is required to broadcast transactions.')
  }
  const msg = {
    type: '/vm.m_call',
    value: {
      caller,
      send,
      max_deposit: maxDeposit,
      pkg_path: realmPath,
      func,
      args: args.map(String),
    },
  }
  const res = await window.adena.DoContract({
    messages: [msg],
    gasFee: 1000000,
    gasWanted: 15000000,
    memo: `KithLock: ${func}`,
  })
  if (res.status !== 'success') {
    throw new Error(res.message || res.data?.message || `Transaction ${func} failed`)
  }
  return res.data
}

// Query a read-only Gno realm expression via ABCI vm/qeval (UTF-8 safe)
export async function queryEval(rpcUrl, realmPath, expr) {
  const payload = `${realmPath}.${expr}`
  const hexData = Array.from(new TextEncoder().encode(payload))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')

  const url = `${rpcUrl.replace(/\/$/, '')}/abci_query?path=%22vm/qeval%22&data=0x${hexData}`
  const resp = await fetch(url)
  if (!resp.ok) {
    throw new Error(`RPC HTTP ${resp.status}`)
  }
  const json = await resp.json()
  const base = json?.result?.response?.ResponseBase
  if (!base?.Data) {
    const errLog = base?.Error?.value || json?.result?.response?.Log || 'Empty RPC response'
    throw new Error(errLog)
  }
  const bytes = Uint8Array.from(atob(base.Data), (c) => c.charCodeAt(0))
  const raw = new TextDecoder().decode(bytes)

  // Extract first quoted string value returned by vm/qeval: ("..." string)
  const match = raw.match(/^\("((?:[^"\\]|\\.)*)"\s+string\)/s)
  if (match) {
    return JSON.parse(`"${match[1]}"`)
  }
  return raw
}
