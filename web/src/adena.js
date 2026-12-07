// Lightweight Adena Wallet & Gno RPC helper for KithLock

export const DEFAULT_RPC_URL = 'https://rpc.onyx.testnets.gno.land:443'
export const DEFAULT_REALM_PATH = 'gno.land/r/g1c8y2h0yr8t7kau6kvwp6ct6ayc0edh4mcuwtlq/kithlock/vault'

export function hasAdena() {
  return typeof window !== 'undefined' && Boolean(window.adena)
}

export async function connectAdena() {
  if (!hasAdena()) {
    throw new Error('Adena Wallet extension not found. Install Adena to sign transactions.')
  }
  await window.adena.AddEstablish('KithLock')
  const acct = await window.adena.GetAccount()
  if (acct.status !== 'success' || !acct.data?.address) {
    throw new Error(acct.message || 'Failed to read Adena account')
  }
  return acct.data
}

export async function callRealm({ realmPath, func, args = [], send = '', caller }) {
  if (!hasAdena()) {
    throw new Error('Adena Wallet is required to broadcast transactions.')
  }
  const msg = {
    type: '/vm.m_call',
    value: {
      caller,
      send,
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
    throw new Error(res.message || `Transaction ${func} failed`)
  }
  return res.data
}

// Query a read-only Gno realm expression via ABCI vm/qeval
export async function queryEval(rpcUrl, realmPath, expr) {
  const payload = `${realmPath}.${expr}`
  const hexData = Array.from(new TextEncoder().encode(payload))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')

  const url = `${rpcUrl.replace(/\/$/, '')}/abci_query?path=%22vm/qeval%22&data=0x${hexData}`
  const resp = await fetch(url)
  if (!resp.ok) {
    throw new Error(`RPC error: ${resp.status}`)
  }
  const json = await resp.json()
  const b64 = json?.result?.response?.ResponseBase?.Data
  if (!b64) {
    const errLog = json?.result?.response?.ResponseBase?.Error?.value || 'Empty response'
    throw new Error(errLog)
  }
  const raw = atob(b64)
  // Extract first quoted string value returned by vm/qeval: ("..." string)
  const match = raw.match(/^\("((?:[^"\\]|\\.)*)"\s+string\)/s)
  if (match) {
    return JSON.parse(`"${match[1]}"`)
  }
  return raw
}
