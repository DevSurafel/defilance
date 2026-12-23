# DeFiLance

**A decentralized freelance and social media account marketplace with on-chain USDC escrow on Polygon.**

[![CI](https://github.com/DevSurafel/DECENTRALIZED-MARKETPLACE/actions/workflows/ci.yml/badge.svg)](https://github.com/DevSurafel/DECENTRALIZED-MARKETPLACE/actions/workflows/ci.yml)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-5-646CFF?logo=vite&logoColor=white)
![Solidity](https://img.shields.io/badge/Solidity-0.8.20-363636?logo=solidity)
![Hardhat](https://img.shields.io/badge/Hardhat-2-FFF100?logo=hardhat&logoColor=black)
![Polygon](https://img.shields.io/badge/Polygon-Amoy%20testnet-8247E5?logo=polygon&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Edge%20Functions-3FCF8E?logo=supabase&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**Live demo (Polygon Amoy testnet):** https://de-fi-lance-beta.vercel.app

---

## Overview

DeFiLance connects clients and freelancers and keeps the money in a smart contract instead of a company bank account. A client funds a job in USDC, the funds are locked in the `DeFiLanceEscrow` contract, and they are released only when the client approves the work, when the review window expires, or when an arbitrator resolves a dispute.

The same escrow also powers a **social media account marketplace**: sellers list Telegram channels/groups and other accounts, buyers pay into escrow, and for Telegram the platform can verify and transfer channel ownership automatically before paying the seller.

The frontend was scaffolded with [Lovable](https://lovable.dev) (React + Vite + shadcn/ui) and then extended with the smart contracts, Supabase edge functions, wallet flows and Telegram automation.

## Features

**Freelance marketplace**
- Post jobs, browse the marketplace, place and accept bids
- Real-time chat between client and freelancer (Supabase Realtime)
- Work submission with IPFS upload (Pinata) and optional Git commit hash
- Revision requests with a per-job revision limit
- Ratings, reviews and public profiles, plus platform reviews

**On-chain escrow (Polygon, USDC)**
- Funds locked per job in `DeFiLanceEscrow` (OpenZeppelin `ReentrancyGuard`, `Ownable`, `SafeERC20`)
- Optional freelancer stake (5%) that can be slashed in a dispute
- 30-day submission window, 7-day review window and permissionless auto-release
- Client can reclaim funds if no work is submitted in time
- Disputes with an arbitration deposit (2%), percentage-based rulings and reputation strikes
- Configurable platform fee (2% default, capped at 10% on-chain)
- MetaMask and WalletConnect (QR code) funding

**Social media marketplace**
- List, search, favorite and buy social media accounts
- Seller credential hand-over and buyer verification panels
- Automated Telegram channel ownership check and transfer through an escrow account, followed by on-chain payment release

**Platform**
- Telegram bot: account linking and notifications for bids, messages, payments and disputes
- Admin login and arbitrator dashboard for resolving disputes
- Row Level Security on every Supabase table

## How it works

```mermaid
sequenceDiagram
    participant C as Client
    participant UI as React app
    participant E as DeFiLanceEscrow (Polygon)
    participant F as Freelancer
    participant S as Supabase edge functions

    C->>UI: Accept bid, fund job
    UI->>E: approve USDC + fundJob()
    F->>UI: Upload deliverable
    UI->>S: ipfs-upload (Pinata)
    UI->>E: submitWork(ipfsHash, commit)
    alt Client approves
        C->>UI: Approve
        UI->>S: release-payment (client or admin only)
        S->>E: releaseAfterTransferToAddress()
        E-->>F: amount - fee (+ stake)
    else Client asks for changes
        UI->>E: requestRevision() / submitRevision()
    else Dispute
        UI->>E: raiseDispute() (2% deposit)
        Note over E: Arbitrator calls resolveDispute(split)
    else Client silent for 7 days
        F->>E: autoReleasePayment()
    end
```

```mermaid
flowchart LR
    subgraph Browser
      A[React + Vite + shadcn/ui] -->|ethers.js| W[MetaMask / WalletConnect]
    end
    A -->|supabase-js| DB[(Supabase Postgres + RLS)]
    A -->|invoke| EF[Supabase edge functions]
    W --> SC[DeFiLanceEscrow on Polygon Amoy]
    EF -->|arbitrator wallet| SC
    EF --> TG[Telegram Bot API]
    EF --> IPFS[Pinata / IPFS]
    EF -->|X-API-Secret| TS[Telegram transfer service<br/>services/telegram-transfer]
```

## Tech stack

| Layer | Tools |
|---|---|
| Frontend | React 18, TypeScript, Vite 5, Tailwind CSS, shadcn/ui (Radix), TanStack Query, React Router |
| Web3 | Solidity 0.8.20, Hardhat 2, OpenZeppelin Contracts 5, ethers v6, WalletConnect |
| Backend | Supabase (Postgres, Auth, Realtime, Deno edge functions) |
| Integrations | Telegram Bot API, GramJS (transfer service), Pinata IPFS |
| Hosting | Vercel (frontend), Supabase, Render (transfer service) |

## Getting started

### Prerequisites
- Node.js 18+ and npm
- MetaMask with Polygon Amoy test MATIC and test USDC
- A Supabase project (for your own backend)

### Install and run

```bash
git clone https://github.com/DevSurafel/DECENTRALIZED-MARKETPLACE.git
cd DECENTRALIZED-MARKETPLACE
npm install
cp .env.example .env   # fill in the values you need
npm run dev            # http://localhost:8080
```

### Environment variables

All variables are documented in [`.env.example`](.env.example).

| Variable | Where | Purpose |
|---|---|---|
| `VITE_ESCROW_CONTRACT_ADDRESS` | frontend | Escrow contract (falls back to the demo deployment) |
| `VITE_USDC_CONTRACT_ADDRESS` | frontend | Payment token (falls back to Circle test USDC on Amoy) |
| `DEPLOYER_PRIVATE_KEY`, `AMOY_RPC_URL` | Hardhat | Deploying contracts |
| `PLATFORM_WALLET`, `ARBITRATOR_WALLET`, `CONTRACT_ADDRESS` | Hardhat scripts | Constructor argument and admin scripts |
| `WALLET_PRIVATE_KEY`, `RPC_URL`, `CONTRACT_ADDRESS` | Supabase secrets | Arbitrator wallet used by `release-payment` / `telegram-auto-transfer` |
| `TELEGRAM_BOT_TOKEN` | Supabase secrets | Notifications and account linking |
| `TRANSFER_SERVICE_URL`, `TRANSFER_SERVICE_SECRET`, `APP_URL` | Supabase secrets | Telegram ownership transfer |
| `PINATA_API_KEY`, `PINATA_SECRET_KEY` | Supabase secrets | IPFS uploads |

> Anything prefixed with `VITE_` is bundled into the public JavaScript. Keep private keys and service secrets in Supabase secrets (`supabase secrets set NAME=value`), never in `VITE_*` variables.

### Smart contracts

```bash
npm run compile                 # npx hardhat compile
npm run test:contracts          # npx hardhat test
npm run deploy:amoy             # deploys DeFiLanceEscrow to Polygon Amoy
```

`scripts/` also contains `set-arbitrator.cjs`, `update-platform-settings.cjs` and `deploy-payment-gateway.cjs`; all of them read addresses from `.env`.

### Supabase

```bash
supabase link --project-ref <your-project-ref>
supabase db push                                  # apply supabase/migrations
supabase secrets set WALLET_PRIVATE_KEY=... RPC_URL=... CONTRACT_ADDRESS=...
supabase functions deploy release-payment telegram-auto-transfer send-telegram-notification ipfs-upload
```

To make a user an admin, run `SELECT public.assign_admin_role('user@example.com');` in the Supabase SQL editor.

### Telegram transfer service (optional)

`services/telegram-transfer` is a small Express + GramJS service that logs in as the escrow Telegram account, checks channel ownership and transfers it to the buyer. Deploy it separately (for example on Render) with the variables in `services/telegram-transfer/.env.example`, and set the same secret as `TRANSFER_SERVICE_SECRET` in Supabase.

## Usage

1. Sign up, link your wallet and (optionally) your Telegram account on the profile page.
2. **Client:** post a job, review bids, accept one, then fund the escrow with MetaMask or the WalletConnect QR code.
3. **Freelancer:** submit the work (uploaded to IPFS); the client approves, requests a revision or opens a dispute.
4. **Arbitrator/admin:** sign in at `/admin` and resolve disputes from `/arbitrator`.
5. **Social media sale:** the seller lists an account at `/social-media`; after the buyer funds escrow, the seller hands over credentials or transfers Telegram ownership to the escrow account, and payment is released after verification.

## Project structure

```
.
├── contracts/
│   ├── Escrow.sol               # DeFiLanceEscrow
│   ├── PaymentGateway.sol       # one-transaction funding helper
│   └── test/MockUSDC.sol        # test token
├── scripts/                     # Hardhat deploy/admin scripts (.cjs)
├── test/Escrow.test.cjs         # Hardhat test suite
├── src/
│   ├── components/              # feature components + shadcn/ui
│   ├── hooks/                   # useEscrow, useJobs, useBids, useDisputes, ...
│   ├── pages/                   # routes (Marketplace, JobDetails, Escrow, ...)
│   ├── integrations/supabase/   # client and generated types
│   └── config.ts                # public contract addresses
├── supabase/
│   ├── functions/               # Deno edge functions
│   └── migrations/              # Postgres schema + RLS
├── services/telegram-transfer/  # GramJS ownership transfer service
├── docs/                        # deployment notes and project Gantt chart
└── .github/workflows/ci.yml     # build + contract tests
```

The `mongodb-*` and `fetch-social-media-data` edge functions are experimental and are not called by the current frontend.

## Tests

```bash
npm run test:contracts
```

16 Hardhat tests cover funding and stakes, approval and fee split, access control, revisions and limits, auto-release, reclaim after the deadline, arbitrator release, dispute rulings (including a regression test for a fee underflow) and the `PaymentGateway` owner check. GitHub Actions runs the frontend build and the contract tests on every push.

## Recent improvements

- **Security:** `release-payment` now requires the job's client or an admin (it was callable by anyone); `telegram-auto-transfer` only accepts the job's seller; the public `/assign-admin` page and the open `assign_admin_role` RPC were locked down; the transfer service secret no longer ships to the browser; committed `.env` secrets were removed from the tree.
- **Contracts:** `SafeERC20` transfers, proportional platform fee in `resolveDispute` (fixes a revert on small freelancer shares), non-payable `raiseDispute`, owner-only `PaymentGateway.recoverTokens`.
- **Bug fixes:** deploy script passed the USDC address as the platform wallet; `JobFunded` ABI in `release-payment` did not match the contract; Telegram auto-transfer rejected every request because the wallet address was never sent.
- **Tooling:** Hardhat test suite, CI workflow, env-driven scripts, `.env.example`, cleaned repository layout.

## Roadmap

- Let `PaymentGateway` fund jobs on behalf of the real client (today the gateway contract becomes the on-chain client)
- Mainnet deployment with an audited contract
- Frontend unit tests and code splitting for the large bundle
- Multi-arbitrator voting for disputes

## Security notes

The contracts have not been professionally audited and the live demo runs on the Amoy testnet. Do not use them with real funds without a review.

## Acknowledgements

- UI scaffolded with [Lovable](https://lovable.dev) and [shadcn/ui](https://ui.shadcn.com)
- [OpenZeppelin Contracts](https://openzeppelin.com/contracts) for `ReentrancyGuard`, `Ownable` and `SafeERC20`
- [GramJS](https://gram.js.org) for the Telegram transfer service

## License

[MIT](LICENSE)

## Author

**Surafel Diriba**
- GitHub: [@DevSurafel](https://github.com/DevSurafel)
- Portfolio: [devsurafel.github.io](https://devsurafel.github.io)
