# Cadence

> **Local-First PWA To-Do List & Time Tracker** — plan your day, run parallel Stopwatch/Pomodoro timers, protect your posture with Union-Time Stretch Breaks, and sync seamlessly across devices with Supabase.

![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Dexie.js](https://img.shields.io/badge/Dexie.js-IndexedDB-10B981)
![Supabase](https://img.shields.io/badge/Supabase-Auth_%26_Realtime-3ECF8E?logo=supabase&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-Offline--First-6366F1)

---

## Highlights

- **Local-First & Offline-Ready (PWA):** Every read and write goes directly through IndexedDB (`Dexie.js`) with zero UI latency. Installable on desktop and mobile with Cache-First App Shell (`vite-plugin-pwa` + Workbox).
- **Smart Quick Add & Voice Input:** Type naturally in Vietnamese or English (e.g. `30 phút leetcode lúc 20:00 #Study !high`) to extract duration, scheduled time/deadline, priority, and tags — or dictate via Web Speech API (`VI` / `EN`).
- **Drift-Free Parallel Timers & Focus Mode:** Run multiple Stopwatch or Pomodoro timers simultaneously. Time is computed from timestamps (`Date.now() - started_at`), never blind `setInterval` ticks. Pomodoro breaks are isolated from work logs, and Overtime mode lets you keep tracking past target duration without re-triggering auto-complete.
- **Logical Day Cutoff & Smart Carry-Over:** Customize when your workday rolls over (e.g. `04:00`). Sessions crossing the cutoff automatically split across logical dates. Unfinished non-recurring tasks from the previous day can be carried over with clean `00:00` clocks while preserving `previous_logged_sec`.
- **Union-Time Stretch Break Reminder:** Tracks continuous active sitting time at **1x union speed** (even when running parallel timers). Prompts a guided break with your personal stretch checklist, auto-pausing active tasks and resuming the exact same set when you return.
- **History, Analytics & Backup:** Review past days, inspect planned-vs-actual time, streaks, 24h peak productivity hours, and tag breakdown (`Recharts`). Export CSV (UTF-8 BOM) or JSON backups with **Merge** and **Replace** restore modes.
- **Guest Mode → Cloud Sync:** Start immediately as `local_guest` with zero sign-up. Sign in with Google (OAuth PKCE) or Email/Password at any time to merge local data into your Supabase account with LWW conflict resolution, debounced outbox flushing, and live Supabase Realtime updates.

---

## Architecture

```
UI Views (React 19 + Tailwind v4)
   │  dexie-react-hooks (live reactive queries)
   ▼
Data Layer (src/db/) ──► IndexedDB (6 synced tables + 3 local-only runtime tables)
   │                          │
   │ pure logic               │ sync_outbox (debounced flush + 15s fallback)
   ▼                          ▼
Pure Engines (src/engines/)   Sync Layer (src/sync/ + AuthSyncContext)
   • smartParser                 • Supabase Auth (OAuth PKCE / Email)
   • timerEngine                 • Pull → Smart Guest Merge → Seed → Flush
   • stretchEngine               • Supabase Realtime (postgres_changes)
   • dayLifecycleEngine
   • alertEngine / analyticsEngine / backupEngine
```

### Data Model

| Scope | Tables | Sync Strategy |
| :--- | :--- | :--- |
| **Synced (IndexedDB + Supabase RLS)** | `user_settings`, `tags`, `recurring_rules`, `tasks` | Last-Write-Wins (LWW) by UTC `updated_at` |
| **Synced (IndexedDB + Supabase RLS)** | `time_sessions`, `stretch_logs` | Append-only / UUID merge |
| **Local-Only (IndexedDB only)** | `sync_outbox`, `stretch_runtime_state`, `pomo_runtime_state` | Never synced to Cloud |

---

## Tech Stack

- **Frontend:** React 19, TypeScript (`strict: true`), Vite 8, Tailwind CSS v4
- **Local Storage:** Dexie.js + `dexie-react-hooks`
- **Cloud & Auth:** `@supabase/supabase-js` (Auth PKCE, Postgres + RLS, Realtime)
- **UI & Utilities:** `lucide-react`, `@dnd-kit/core` + `@dnd-kit/sortable`, `recharts`, `date-fns`, Web Audio API, Web Speech API
- **PWA & Testing:** `vite-plugin-pwa` (Workbox), Vitest + `fake-indexeddb`

---

## Getting Started

### 1. Clone & Install

```bash
git clone https://github.com/BachCanh/Cadence.git
cd Cadence
npm install
```

### 2. Configure Environment (Optional for Guest Mode)

Cadence runs 100% locally in **Guest Mode** with no backend required. To enable Cloud Sync & Google Sign-In, copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

```env
VITE_SUPABASE_URL=https://your-project-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
```

### 3. Apply Supabase Schema

Run [`supabase/migrations/0001_initial_schema.sql`](supabase/migrations/0001_initial_schema.sql) in your Supabase **SQL Editor** to create the 6 tables, partial unique index for recurring tasks, Row Level Security (`auth.uid() = user_id`), and `supabase_realtime` publication.

Then apply migrations 0002 and 0003 in order. For an existing database, follow [the Dashboard upgrade guide](docs/SUPABASE_UPGRADE.md), including the read-only legacy preflight and constraint validation scripts; do not rerun 0001.

In Supabase **Authentication → URL Configuration**, add your local and production origins (e.g. `http://localhost:5173`, `https://your-app.vercel.app`) to **Redirect URLs**.

### 4. Run Locally

```bash
npm run dev
```

---

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Vite development server |
| `npm run typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm test` | Run Vitest unit test suite (engines, Dexie layer, sync & guest merge) |
| `npm run test:e2e` | Build production, run Playwright regressions, and stop the owned preview automatically |
| `npm run build` | Build production bundle + generate PWA service worker & manifest |
| `npm run preview` | Preview production build locally |

Install Chromium once with `npx playwright install chromium`. See [e2e/README.md](e2e/README.md) for focused runs and ignored output paths.

---

## Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| `N` | Focus Smart Quick Add |
| `/` | Focus Task Search |
| `↑` / `↓` | Move task selection in Today view |
| `Space` | Start / Pause timer on selected task |
| `F` | Open Focus Mode for selected task |
| `Esc` | Close Focus Mode / Drawer / Modal |

---

## Deployment (Vercel)

[`vercel.json`](vercel.json) is pre-configured for SPA routing while excluding PWA and static assets (`/sw.js`, `/workbox-*.js`, `/registerSW.js`, `/manifest.webmanifest`, `/favicon.svg`, `/pwa-*.png`, `/assets/*`) with `Cache-Control: no-cache` headers for service worker updates.

1. Import the repository into Vercel.
2. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel Environment Variables.
3. Deploy — Vercel automatically builds with `npm run build` and serves `dist/`.

---

## Project Structure

```text
├── public/                     # Favicon & PWA icons (192x192, 512x512)
├── supabase/migrations/        # PostgreSQL schema, RLS policies & Realtime setup
├── supabase/manual/            # Dashboard legacy preflight & constraint validation
├── e2e/                        # Playwright runner, scenarios and diagnostics tools
├── src/
│   ├── components/             # AppShell, ActiveTimersBar, ToastStack, UI primitives
│   ├── contexts/               # AuthSyncContext (OAuth PKCE, outbox worker, Realtime)
│   ├── db/                     # Dexie schema, seed defaults, typed repositories
│   ├── engines/                # Pure TypeScript domain engines + Vitest unit tests
│   ├── features/               # Today, Focus, History, Analytics, Stretch, Settings
│   ├── hooks/                  # Bootstrap, runtime ticker, theme, shortcuts, voice
│   ├── sync/                   # Supabase client, authService, guestMerge, syncEngine
│   ├── types/                  # Shared data models (Schema v1.1)
│   └── utils/                  # Logical date, formatting, Web Audio, notifications
├── vercel.json                 # SPA rewrites & PWA cache headers
└── vite.config.ts              # Vite + Tailwind v4 + VitePWA + Vitest config
```
