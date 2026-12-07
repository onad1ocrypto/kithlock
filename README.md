# KithLock — Guardian & Social Recovery Smart Vaults on Gno.land

<p align="center">
  <img src="./web/public/kithlock-original.png" alt="KithLock Logo" width="200" />
</p>

<p align="center">
  <strong>Non-custodial "Forgot Password" key recovery for Gno.land.</strong><br/>
  Protect <code>ugnot</code> in on-chain smart vaults backed by an M-of-N guardian quorum, deterministic block timelock, and instant owner veto.
</p>

<p align="center">
  <a href="https://kithlock.vercel.app/">Live Web App</a> ·
  <a href="https://onyx.testnets.gno.land/r/g1c8y2h0yr8t7kau6kvwp6ct6ayc0edh4mcuwtlq/kithlock/v1/vault">Live Onyx Realm (gnoweb)</a> ·
  <a href="#running-locally">Run Tests Locally</a>
</p>

---

## Live Deployment on Gno.land Onyx Testnet (`onyx-1`)

| Component | On-Chain Path | Block Height | TX Hash |
| --- | --- | --- | --- |
| **Pure Recovery Library (`/p/`)** | `gno.land/p/g1c8y2h0yr8t7kau6kvwp6ct6ayc0edh4mcuwtlq/kithlock/recovery` | `1694866` | `KqasNCCeJKG13f3wrAWXvdE8XNyIV634sDyAcKbj66c=` |
| **Smart Vault Realm (`/r/`)** | `gno.land/r/g1c8y2h0yr8t7kau6kvwp6ct6ayc0edh4mcuwtlq/kithlock/v1/vault` | `1695489` | `U7OWVQzt7+z5e55KbaOu9kTzYK0VByG+BK/YLwwVbec=` |

- **Live Web App (Vercel):** https://kithlock.vercel.app/
- **Onyx RPC Endpoint:** `https://rpc.onyx.testnets.gno.land:443`
- **Live `gnoweb` Explorer:** https://onyx.testnets.gno.land/r/g1c8y2h0yr8t7kau6kvwp6ct6ayc0edh4mcuwtlq/kithlock/v1/vault

---

## Interface Preview

### 1. Live Onyx-1 Command & Wallet Connection
Clean onboarding connected directly to Gno.land Onyx Testnet (`onyx-1`) with public Vault ID lookup and a 1-click Interactive Sandbox for wallet-free testing.

![KithLock Live Onyx Landing](./docs/screenshots/01-live-onyx-landing.png)

### 2. Smart Vault Command, Holographic Orbit Seal & Recovery Timelock
Contextual recovery controls (`ABORT / VETO` emphasized for the owner, `LOCKED` timelock state until block height elapses), Guardian Matrix with status indicators and copyable addresses, and a reactive Holographic Orbit Seal (cyan for `ACTIVE • SAFE`, amber for `RECOVERY ACTIVE`).

![KithLock Vault Command and Recovery Timelock](./docs/screenshots/02-vault-command-recovery.png)

### 3. Guardian Recovery Ops & Auto-Discovered Guarded Vaults
Guardians never need to memorize Vault IDs — connecting a guardian wallet automatically queries on-chain guarded vaults via `GetVaultsForAddressJSON`.

![KithLock Guardian Recovery Ops](./docs/screenshots/03-guardian-ops.png)

### 4. Mobile Responsive Layout & Activity History Ledger
Compact sticky mobile header, 4-tab command strip, persistent Vault Activity History with GnoScan TX & GnoWeb proof links, and zero horizontal overflow on 390px viewports.

<p align="center">
  <img src="./docs/screenshots/04-mobile-responsive.png" alt="KithLock Mobile Responsive View" width="320" />
</p>

---

## Why KithLock?

Standard externally owned accounts (EOAs) rely on a single seed phrase: lose it once and funds are gone permanently. **KithLock** decouples **spending authority** from **recovery authority**:

- **Social Recovery:** Assign trusted friends, family, or teammates as your M-of-N guardians.
- **Self-Custody Multi-Device Recovery:** Assign your own backup wallets on separate devices (mobile, secondary laptop, hardware wallet) as guardians.
- **Hybrid Setups:** Combine personal backup keys with trusted contacts.

---

## Architecture

1. **Reusable Pure Library — `gno.land/p/.../kithlock/recovery`**
   - Pure, composable Gno package implementing M-of-N guardian management, recovery proposal lifecycle, duplicate-approval prevention, quorum threshold tracking, block-height timelock countdown, and owner cancellation (`CancelRecovery`).
   - Any Gno.land realm can `import` this package and embed `*recovery.Policy` to add guardian recovery without rewriting quorum logic.

2. **Stateful Smart Vault Realm — `gno.land/r/.../kithlock/v1/vault`**
   - Manages per-vault `ugnot` custody via `chain/banker` (`BankerTypeRealmSend`), EOA origin guards (`cur.Previous().IsUserCall()`), and checks-effects-interactions withdrawal protection.
   - Exported crossing functions: `CreateVault`, `Deposit`, `Withdraw`, `AddGuardian`, `RemoveGuardian`, `SetThreshold`, `InitiateRecovery`, `ApproveRecovery`, `CancelRecovery`, `ExecuteRecovery`.
   - Read-only RPC & web helpers: `GetVaultCount`, `GetVaultSummaryJSON`, `GetVaultsForAddressJSON`, plus native `gnoweb` `Render()`.

3. **Web Command Interface (`web/`)**
   - React + Vite frontend with **Adena Wallet** integration (session auto-reconnect across page refresh, automatic account-switch sync, Onyx `max_deposit` support).
   - Persistent per-vault **Activity History** linking directly to **GnoScan** (`onyx-1`) transaction details and **GnoWeb** live vault state.
   - Built-in **Interactive Sandbox** allowing judges and users to switch roles (Owner, Guardians, New Wallet) and step block height to test full recovery and owner veto flows in 15 seconds.

---

## Security Invariants

- **Zero Guardian Spending Power:** Guardians cannot call `Withdraw`; they can only co-sign ownership rotation.
- **Timelock + Instant Owner Veto:** Once M-of-N approvals are met, a mandatory block delay ticks down during which the rightful owner can execute `CancelRecovery` to abort malicious proposals.
- **Frozen Guardian Set During Recovery:** `AddGuardian`, `RemoveGuardian`, and `SetThreshold` are locked whenever a recovery proposal is active.
- **Strict EOA Origin Checks:** `CreateVault` and `Deposit` enforce `cur.Previous().IsUserCall()` before inspecting `unsafe.OriginSend()`.

---

## Running Locally

### 1. Run Gno Unit & Integration Tests (6/6 Passing)
```powershell
cd contracts
gno test -v ./...
```

### 2. Query Live Onyx Deployment via CLI
```powershell
gnokey query vm/qrender -data "gno.land/r/g1c8y2h0yr8t7kau6kvwp6ct6ayc0edh4mcuwtlq/kithlock/v1/vault:" -remote https://rpc.onyx.testnets.gno.land:443
```

### 3. Run the Web UI Locally
```powershell
cd web
npm install
npm run dev
```

---

## License
Released under the [MIT License](./LICENSE).

