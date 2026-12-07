# KithLock — Guardian & Social Recovery Smart Vaults on Gno.land

<p align="center">
  <img src="./web/public/kithlock-original.png" alt="KithLock Logo" width="220" />
</p>

**KithLock** brings trustless **"Forgot Password"** security to **Gno.land**. Lock your `ugnot` inside a smart vault protected by an **M-of-N guardian quorum** and a **block-based security timelock** — supporting **Social Recovery** (trusted friends/family), **Self-Custody Multi-Device Recovery** (your own backup wallets on separate devices), or a hybrid of both.

---

## Live Deployment on Gno.land Onyx Testnet (`onyx-1`)

| Component | On-Chain Path | Block Height | TX Hash |
| --- | --- | --- | --- |
| **Pure Recovery Package (`/p/`)** | `gno.land/p/g1c8y2h0yr8t7kau6kvwp6ct6ayc0edh4mcuwtlq/kithlock/recovery` | `1694866` | `KqasNCCeJKG13f3wrAWXvdE8XNyIV634sDyAcKbj66c=` |
| **Smart Vault Realm (`/r/`)** | `gno.land/r/g1c8y2h0yr8t7kau6kvwp6ct6ayc0edh4mcuwtlq/kithlock/vault` | `1694867` | `oIFvqYBChozzOAVskPPrVbYr6Xc3v/2IcgQPqE2X5vQ=` |
| **Live Demo Vault #1 (`1 GNOT` locked)** | `CreateVault("KithLock Genesis Vault", 2-of-3, 10 blocks)` | `1694903` | `Ke+5V84dwD2J00wYlmSqcEcZ05yMjsFsbyTDWxao7k8=` |

- **Live Web App (Vercel):** https://kithlock.vercel.app/
- **Onyx RPC:** `https://rpc.onyx.testnets.gno.land:443`
- **Live `gnoweb` Explorer:** https://onyx.testnets.gno.land/r/g1c8y2h0yr8t7kau6kvwp6ct6ayc0edh4mcuwtlq/kithlock/vault

---

## Architecture

1. **Reusable Pure Library — `gno.land/p/.../kithlock/recovery`**
   - Pure, composable Gno package implementing M-of-N guardian management, recovery proposal creation, duplicate-signature protection, quorum threshold tracking, block timelock countdown, and owner veto (`CancelRecovery`).
   - Any Gno realm can import `*recovery.Policy` to add social/self-custody recovery without rewriting quorum logic.
2. **Stateful Smart Vault Realm — `gno.land/r/.../kithlock/vault`**
   - Manages per-vault `ugnot` custody using `chain/banker` (`BankerTypeRealmSend`), EOA origin guards (`cur.Previous().IsUserCall()`), and checks-effects-interactions withdrawal safety.
   - Exposes `CreateVault`, `Deposit`, `Withdraw`, `AddGuardian`, `RemoveGuardian`, `SetThreshold`, `InitiateRecovery`, `ApproveRecovery`, `CancelRecovery`, `ExecuteRecovery`, JSON RPC helpers (`GetVaultSummaryJSON`, `GetVaultsForAddressJSON`), and native `gnoweb` `Render()`.
3. **Cyber-Security Web Command UI (`web/`)**
   - Built with React + Vite, integrated with **Adena Wallet** and live Onyx `vm/qeval` RPC queries.
   - Includes a built-in **Interactive Sandbox Simulator** (switch between Owner, Guardians, and New Wallet + advance blocks to test timelock & veto in 15 seconds without needing a wallet first) and a **4-Phase How to Use Guide**.

---

## Security Properties
- **Zero Guardian Spending Power:** Guardians can never withdraw `ugnot` — they can only co-sign ownership rotation.
- **Security Timelock + Owner Veto:** After M-of-N approvals are reached, a mandatory block delay ticks down during which the rightful owner can call `CancelRecovery` to abort malicious takeovers.
- **Locked Guardian Set During Recovery:** Guardian additions/removals are frozen while a recovery proposal is active.
- **Direct EOA Call Enforcement:** Deposit & creation functions verify `cur.Previous().IsUserCall()` before reading `unsafe.OriginSend()`.

---

## Running Locally

### 1. Run Gno Unit & Integration Tests (6/6 Passing)
```powershell
cd contracts
gno test -v ./...
```

### 2. Query Live Onyx Deployment via CLI
```powershell
gnokey query vm/qrender -data "gno.land/r/g1c8y2h0yr8t7kau6kvwp6ct6ayc0edh4mcuwtlq/kithlock/vault:" -remote https://rpc.onyx.testnets.gno.land:443
```

### 3. Run the Web UI
```powershell
cd web
npm install
npm run dev
```
