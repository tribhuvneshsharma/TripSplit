# TripSplit — Collaborative Multi-Stop Group Trip Planner & Smart Settlement

**TripSplit** eliminates spreadsheet chaos when planning multi-city group trips and splitting shared expenses. Plan dynamic multi-stop itineraries, invite friends via code or QR link, log shared or partial expenses with mid-trip joiners and early leavers, and settle balances with mathematically minimal transfers — backed by real-time PostgreSQL sync and an exact integer minor-unit ledger.

> Built for the **GDG IIT Patna × Hack2Skill PromptWars Hackathon** · **Live App**: [https://tripsplit-coral.vercel.app](https://tripsplit-coral.vercel.app) · [Direct Demo (`RAJDEMO`)](https://tripsplit-coral.vercel.app/t/RAJDEMO) · [GitHub Repository](https://github.com/tribhuvneshsharma/TripSplit)

---

## Chosen Vertical & Persona

- **Challenge Vertical**: **Collaborative Group Travel & Smart Expense Settlement** (*TripSplit* problem statement).
- **Target Persona**: Group travelers and organizers coordinating multi-city trips where collaborators join mid-trip, depart early, book shared fixed costs upfront, switch transport modes per leg, and need instant, zero-friction financial settlement without spreadsheet drift or chat clutter.

---

## How the Solution Works

1. **Plan & Collaborate in Real Time**: A Trip Admin creates a trip (`/`) or shares an invite link/QR (`/t/<CODE>`). Collaborators join dynamically with recorded arrival dates/timestamps and edit shared multi-stop routes backed by Supabase Realtime (`postgres_changes` + Presence) and optimistic locking (`expectedVersion`).
2. **Track Shared, Fixed & Foreign-Currency Expenses**: Members log expenses with category tags, upfront fixed-cost flags, equal or exact custom splits, and 8-currency FX conversion. A deterministic context-aware engine checks membership active windows (`joined_date`, `joined_at`, `left_date`, `left_at`) before saving splits in integer minor units.
3. **Settle with Minimal Transfers & AI Stop Tips**: At any point (`Point in trip` live scrubber) or upon closing the trip (`status = 'closed'`), TripSplit aggregates net balances, eliminates circular debts (`A → B → C → A`), visualizes insights, and exports CSV/Print/Chat summaries—while the optional Gemini AI Stop Concierge supplies non-financial destination recommendations per stop.

---

## Visual Walkthrough

| Landing & Pre-Filled Demo Card | Overview, Running Balances & Live Sync |
| :---: | :---: |
| ![Landing Page](docs/screenshots/landing.png) | ![Workspace Overview](docs/screenshots/overview.png) |

| Interactive Leaflet Map & AI Stop Concierge | Expense Ledger & Temporal Eligibility |
| :---: | :---: |
| ![Route and Map](docs/screenshots/route-map.png) | ![Shared Expenses](docs/screenshots/expenses.png) |

### Minimized Settlement Plan & Analytics
![Settlement and Analytics](docs/screenshots/settlement.png)

---

## Quick Demo Scenario

Open the app and click **Launch Live Demo (Rajasthan Trip)** (or enter code **`RAJDEMO`**) to explore the pre-filled **Rajasthan Heritage Loop** scenario:

- **Route**: `Delhi (Train) → Jaipur (Cab) → Ajmer* (Cab) → Pushkar (Bus) → Udaipur` (`*Ajmer` inserted mid-trip between Jaipur and Pushkar)
- **Travelers**:
  - **Aman** (`Admin`) — active Days 1–6
  - **Riya** (`Member`) — active Days 1–6
  - **Karan** (`Member`) — active Days 1–6
  - **Neha** (`Member`, joined **Day 4 / 2026-12-08**) — automatically excluded from Day 1–3 Jaipur/Ajmer expenses unless an Admin explicitly overrides
- **Expenses & Financial Rules Demonstrated**:
  1. `Jaipur Heritage Hotel Booking` — `₹9,000` locked upfront (`is_upfront_fixed = true`) across the original 3 bookers
  2. `Jaipur Rooftop Dinner` — `₹2,400` paid by Riya (3 people)
  3. `Ajmer Stopover Chai & Kachori` — `₹900` paid by Karan (3 people)
  4. `Pushkar Scooter Rental (4 Riders)` — `₹1,200` paid by Karan (includes Neha from Day 4 onward)
  5. `Udaipur Lake Pichola Boat & Palace Tickets` — `₹3,200` paid by Neha using **Exact Split** (`₹900 / ₹900 / ₹700 / ₹700`)
  6. `Bapu Bazaar Handicrafts` — `₹1,800` paid by Riya (partial split: Riya & Neha only)
- **Result**: Total spend **`₹18,500.00`** compresses from **11 direct IOUs** into just **3 minimal settlement payments** (`₹0.00` rounding loss).

Want to test destructive edits freely without colliding with the shared `RAJDEMO` trip? Click **New Rajasthan Sandbox** on the home page to clone a fresh isolated workspace with its own unique invite code.

---

## Key Features (Implemented & Live)

### 1. Dynamic Multi-Stop Route Planner & Interactive Map
- **Insert Anywhere**: Add stops at the start, end, or directly between any two existing cities via the position selector.
- **Per-Leg Travel Modes**: Choose **Cab**, **Bus**, **Train**, **Flight**, **Bike**, or **Walk** independently for every leg, rendered with distinct leg colors on the **Leaflet** OpenStreetMap canvas.
- **Instant & Accessible Reordering**: Drag-and-drop via handle or keyboard-accessible **Move Up / Move Down** controls automatically recompute stop order indices and optimistic route versions.
- **Distance & Travel Time Estimates**: Built-in coordinate directory for 40+ Indian and global hubs plus server-side OpenStreetMap **Nominatim** geocoding (`geocodePlaceServer`) and Haversine distance/duration estimation.
- **Optional Gemini AI Stop Concierge**: Per-stop *Places to Visit*, *Must-Try Local Food*, *Best Time to Visit*, and *Travel Time Note* via `@google/genai` (`interactions.create` with resilient model cascade `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite` → `gemini-4-hydrogen` and strict JSON schema + Zod validation). Strictly scoped to travel guidance — **never touches financial arithmetic** — and falls back gracefully to curated local guides when `GEMINI_API_KEY` is omitted or quota-limited.

### 2. Real-Time Collaboration & Optimistic Concurrency Control
- **Supabase Realtime Sync**: Subscribes to `postgres_changes` across trips, members, stops, expenses, splits, settlements, and the activity log, paired with Realtime Presence (`1 online`, `2 online`, etc.).
- **No Silent Race-Condition Clobbering**: Route reorders and trip edits pass `expectedVersion`; stale writes receive `409 Conflict` (`VERSION_CONFLICT`) so collaborators refresh before overwriting someone else's change.
- **Soft-Delete Replication**: Stops and expenses use `deleted_at` (and splits use `is_active`) so Supabase filtered `UPDATE` subscriptions broadcast deletions cleanly to all connected clients without losing audit history.

### 3. Role Permissions, Invite Links & QR Onboarding
- **Shareable Links & Codes**: Case-insensitive join codes (`/t/RAJDEMO` or `/t/rajdemo`), one-click link copy, and downloadable SVG **QR Code** (`qrcode`) inside the Invite dialog.
- **Role-Based Guardrails**: Only a **Trip Admin** can assign/revoke Admin roles, lock/reopen the trip, mark members' departure dates, delete others' stops/expenses, or override temporal expense eligibility. Multiple simultaneous Admins are allowed, and demoting the *last* remaining Admin is blocked at the database RPC layer.

### 4. Exact Integer Minor-Unit Financial Ledger & Multi-Currency Support
- **Zero Floating-Point Drift**: Every monetary amount is stored and computed in integer minor units (e.g., paisa / cents for 2-decimal currencies, yen for JPY). Remaining minor units during equal division are distributed deterministically `+1` per index order (`sum(shares) === total_minor`) so the group balance always sums identically to `0`.
- **Upfront / Fixed-Cost Locks**: Expenses flagged `is_upfront_fixed = true` (like pre-booked hotel rooms) stay locked to their original cohort even when mid-trip joiners enter the trip.
- **Multi-Currency Conversion**: Record receipts in `INR`, `USD`, `EUR`, `GBP`, `JPY`, `SGD`, `AED`, or `THB` with deterministic conversion into the trip base currency (`convertMinorDeterministic`) and preserved original currency metadata.

### 5. Analytics, Settlement Optimization & Reports
- **Interactive Analytics (`Settlement & Analytics`)**:
  - Category spend donut chart (`Stay`, `Food`, `Transport`, `Activities`, `Shopping`, `Other`)
  - Day-by-day spend bar chart with mid-trip member join/leave milestones
  - Running net balances filterable **As of Date** (`Point in trip` selector on Overview)
  - *Who Paid vs. Who Actually Consumed* comparison bars & responsive container-query ledger table
  - Visual comparison of *Direct Expense-by-Expense IOUs* vs. *Simplified Transfers*
- **Mark Settled, Share Summary, Lock Trip & Export**: Admin can settle individual transfers, copy a formatted **Chat Settlement Summary** to clipboard in one click, close & freeze the trip ledger (`status = 'closed'`), export full currency-accurate ledger + settlement tables as **CSV**, or print clean reports (`window.print()`).

---

## Extra Features Built & Deployed

Beyond the Section 4 core specification, every feature below is live on the deployed URL and explicitly verified:

1. **Real-Time Multi-User Collaboration & Presence**: Live PostgreSQL `postgres_changes` sync across tabs/devices (`Live Sync · N online` Presence indicator) plus an Activity Log feed.
2. **Interactive Leaflet Route Map & Auto-Geocoding**: Color-coded multi-stop polylines per travel mode over OpenStreetMap tiles, backed by server-side Nominatim geocoding and Haversine distance/travel-time badges.
3. **Gemini AI Stop Concierge**: Per-stop *Places to Visit*, *Must-Try Local Food*, *Best Time to Visit*, and *Travel Time Tips* via `@google/genai` (resilient cascade `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite` → `gemini-4-hydrogen`) with curated city fallbacks—strictly isolated from financial math.
4. **Optimistic Concurrency Protection**: Route edits carry `expectedVersion` (`409 VERSION_CONFLICT` on stale concurrent saves) and soft deletes preserve Realtime replication & audit trails.
5. **Multi-Currency Expense Entry & Deterministic FX Conversion**: Log bills in 8 currencies (`INR`, `USD`, `EUR`, `GBP`, `JPY`, `SGD`, `AED`, `THB`) with exact base-currency conversion and original amount preserved.
6. **Point-in-Time Running Balance Scrubber**: Inspect who owed whom as of any individual day (`Point in trip: Day 1 .. Day N`) on Overview.
7. **QR Code Invite & SVG Download**: Instant phone-scannable SVG QR invite modal with one-click copy and downloadable `.svg` QR file.
8. **Direct vs. Simplified Debt Visualizer & One-Click Chat Summary Copy**: Visually compares unsimplified expense-by-expense IOUs against minimal zero-sum transfers, lets Admins mark transfers settled, and copies a clean chat-ready settlement summary.
9. **One-Click Demo Sandbox Cloning + CSV / Print Reports + Theme Toggle**: Evaluators can clone a private **New Rajasthan Sandbox** from the landing page without colliding with `RAJDEMO`, export reports to CSV/print, and switch Light/Dark themes.

---

## Core Algorithms, Approach & Logic

### Late Joiners & Early Leavers (`evaluateMemberEligibility`)
Calendar dates (`YYYY-MM-DD`) are compared in location-agnostic UTC day keys rather than local timezone shifts. For same-day joins or exits (e.g. Neha joins on Day 4 morning and participates in Day 4 scooter rental), millisecond timestamp comparison (`expenseAt` vs. `joinedAt` / `leftAt`) breaks ties accurately:
1. A member is eligible for an expense at `expenseDate` / `expenseAt` if `expenseDate >= joinedDate` (and `expenseAt >= joinedAt` when timestamps share the same day) AND (`leftDate == null` or `expenseDate <= leftDate`, with `expenseAt <= leftAt` on the exit day).
2. Expenses marked `is_upfront_fixed = true` restrict new members by default.
3. Assigning an expense to an ineligible member returns `403 ADMIN_OVERRIDE_REQUIRED` unless `adminOverride = true` is authorized by a **Trip Admin** and logged to `trip_activity`.

### Integer Minor-Unit Division & Exact Splits
`computeEqualSplits(totalMinor, memberIds)`:
```
baseShare = floor(totalMinor / n)
remainder = totalMinor - baseShare * n
share[i]  = baseShare + (i < remainder ? 1 : 0)
```
Guarantees `sum(share) === totalMinor` for arbitrary totals such as `₹100.00 / 3` (`33.34 + 33.33 + 33.33 = 100.00`).

### Circular Debt Elimination & Minimum Transfers (`simplifyDebts`)
Given raw expense-level IOUs (e.g., `A owes B ₹500`, `B owes C ₹500`, `C owes A ₹500`):
1. Compute net balance `net[m] = paid[m] - consumed[m] - settledOutgoing[m] + settledIncoming[m]` for each member (filtering `net[m] !== 0`). Circular cycles cancel identically to `0`.
2. **Phase 1 — Opposite Pair Match**: Immediately match exact offsetting pairs (`u + v === 0`), yielding 1 transfer per pair.
3. **Phase 2 — Exact Zero-Sum Subset Partition (Bitmask DP)**: When remaining non-zero members `k <= 12`, dynamic programming finds the maximum number of disjoint zero-sum subsets, producing the strictly minimal `k - maxSubsets` transfers.
4. **Phase 3 — Greedy Fallback**: For groups with more than 12 simultaneously unsettled members, match the largest creditor with the largest debtor iteratively (`O(k log k)`), bounded by `<= k - 1` transfers.

### Edge Cases Covered & Tested
| # | Edge Case | How TripSplit Handles It |
| :--- | :--- | :--- |
| 1 | **Late joiner must not pay prior expenses** | `joined_date` / `joined_at` blocks selection on earlier days unless an Admin activates Override (`ADMIN_OVERRIDE_REQUIRED` in DB + UI). |
| 2 | **Early leaver must not pay subsequent expenses** | Setting `left_date` / `left_at` marks the member inactive for later dates while preserving historical ledger accuracy. |
| 3 | **Circular debts & redundant chains (`A→B→C→A`)** | Netting + exact opposite-pair matching + zero-sum subset DP reduces multi-way IOUs to minimum transfers. |
| 4 | **Uneven splits / floating-point drift (`₹100 / 3`)** | Pure integer minor-unit arithmetic (`parseMajorToMinor`) distributes remainders so net balance sum is always `0`. |
| 5 | **Shared / upfront fixed-cost bookings** | `is_upfront_fixed = true` isolates pre-booked items from later joiners unless explicitly edited by Admin. |
| 6 | **Simultaneous route editing conflicts** | Optimistic `expectedVersion` lock (`reorder_trip_stops` RPC) prevents overwriting another user's changes silently. |
| 7 | **Non-admin unauthorized privileged actions** | Server-side PostgreSQL RPCs enforce `Only a Trip Admin` before mutating roles, overrides, deletions, or trip close/reopen. |
| 8 | **Closed trip mutation attempts** | Closing a trip sets `status = 'closed'`; subsequent stop/expense edits return `409 TRIP_CLOSED` until an Admin reopens it. |
| 9 | **Live balance vs. end-of-trip settlement** | Users see live running net balances (plus date-slice filter) while final settlement & payment tracking unlock cleanly on Settlement view / Trip Close. |

---

## Assumptions Made

- **Lightweight Passwordless Collaboration Model**: Trips are scoped by randomly generated unique alphanumeric join codes (`crypto.randomInt`) and member profiles persisted locally (`localStorage`) so collaborators and hackathon evaluators can test multi-user workflows immediately without creating OAuth accounts; privileged operations (`admin` role changes, temporal overrides, trip close/reopen, deleting others' records) remain enforced server-side inside PostgreSQL `SECURITY DEFINER` RPCs.
- **Deterministic FX Reference Rates**: Multi-currency expense recording pre-fills editable reference exchange rates (`currency.ts`), locking the exact rate chosen at entry time on the expense record (`fx_rate`, `original_amount_minor`) so retrospective settlement calculations never fluctuate after a trip ends.
- **Location-Agnostic Date & UTC Timestamp Normalization**: Calendar travel/expense dates (`YYYY-MM-DD`) are compared independently of browser timezones (`date-utils.ts`), while same-day join/exit ties and audit timestamps render deterministically in UTC (`HH:MM UTC`) so collaborators across timezones see consistent eligibility and zero hydration skew.
- **Single-Currency Trip Ledger**: All group net balances, analytics, and simplified transfers for a given trip reconcile in the trip's chosen `base_currency` integer minor units (`0` net ledger balance invariant).
- **Strict Separation Between AI Concierge & Ledger Math**: External Gemini calls (`ai-guide.ts`) only generate read-only place/food/travel tips with strict per-model timeouts (`9s`) and curated offline fallbacks—financial splitting and debt simplification execute strictly in tested deterministic TypeScript & PostgreSQL code.

---

## Tech Stack & Project Structure

- **Framework**: Next.js 15 (`App Router`, React 19, TypeScript strict mode)
- **Styling & UI**: Tailwind CSS v4 + custom accessible HTML patterns (`<dialog closedby="any">`, `:user-invalid` with `AriaFormSync`, `@container`-responsive ledger table, single-row underline tabs)
- **Database & Realtime**: Supabase (PostgreSQL + atomic `SECURITY DEFINER` RPCs + Realtime Broadcast/Presence + Row Level Security)
- **Mapping & Geocoding**: Leaflet + OpenStreetMap tiles + Nominatim server geocoding
- **Optional AI**: `@google/genai` (`interactions.create` with `gemini-3.5-flash-lite` / `gemini-3.1-flash-lite` / `gemini-4-hydrogen`)
- **Validation & Testing**: `zod`, `vitest`, `playwright-core`

```text
E:\tripsplit/
├── supabase/migrations/0001_initial_schema.sql   # Tables, FK indexes, RLS, triggers, Realtime, 11 RPCs
├── src/
│   ├── app/
│   │   ├── page.tsx                              # Landing page (Server Component)
│   │   ├── t/[code]/page.tsx                     # Collaborative Trip Workspace SSR loader
│   │   ├── icon.svg                              # App SVG favicon
│   │   └── api/                                  # 13 REST endpoints (health, trips, stops, expenses, members, settlements, ai-guide)
│   ├── components/                               # Landing, TripWorkspaceClient, RoutePlannerTab, RouteMap, ExpensesTab, ExpenseModal, MembersTab, InviteModal, AnalyticsCharts, ModalDialog, ThemeToggle
│   └── lib/
│       ├── supabase/                             # SSR & Browser Supabase clients
│       └── tripsplit/                            # Deterministic engine (currency, split-engine, settlement, geo, ai-guide, trip-service, __tests__)
└── docs/screenshots/                             # Verified UI screenshots
```

---

## Local Setup & Environment Variables

### Prerequisites
- Node.js `>= 20` and npm
- A Supabase project with [`supabase/migrations/0001_initial_schema.sql`](supabase/migrations/0001_initial_schema.sql) applied
- *(Optional)* A free-tier Google Gemini API key from Google AI Studio (`GEMINI_API_KEY`) for live AI stop recommendations

### Installation

```bash
git clone https://github.com/tribhuvneshsharma/TripSplit.git
cd TripSplit
npm install
cp .env.example .env.local
```

Configure `.env.local`:

| Variable | Required | Purpose |
| :--- | :---: | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Your Supabase project URL (`https://<ref>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | Supabase publishable / anon client key |
| `GEMINI_API_KEY` | No | Optional server-side Google Gemini key for AI stop/food/travel guides (never needed for billing or settlement math) |

### Run & Verify

```bash
npm test              # Runs deterministic financial, split & settlement unit tests (Vitest)
npx tsc --noEmit      # TypeScript strict verification
npm run build         # Production Next.js build
npm run dev           # Start development server at http://localhost:3000
```

---

## Deployment on Vercel

1. Import this repository into Vercel (or deploy via Vercel CLI / MCP).
2. Add environment variables `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and optionally `GEMINI_API_KEY`.
3. Ensure Vercel Deployment Protection is public for evaluators on Production if sharing for demo judging.
4. Build command: `next build` · Output directory: default `.next`.

---

## Open-Source Libraries & AI Services Used

Per hackathon transparency guidelines, all external libraries, APIs, and services used by TripSplit are declared below:

- **Application Dependencies**: `next` (`15.x`), `react` / `react-dom` (`19.x`), `@supabase/supabase-js` (`2.x`), `leaflet` (`1.9.x`), `lucide-react`, `qrcode`, `zod`, `@google/genai` (`3.x`), `tailwindcss` (`4.x`)
- **Dev & Test Tooling**: `typescript`, `vitest`, `playwright-core`, `modern-web-guidance`
- **Maps & Geocoding**: OpenStreetMap tiles & Nominatim Geocoding API
- **Database & Realtime Infrastructure**: Supabase PostgreSQL & Realtime Channels
- **AI Guidance**: Google Gemini API (`gemini-3.5-flash-lite` / `gemini-3.1-flash-lite` / `gemini-4-hydrogen`, optional via `GEMINI_API_KEY`, server-side only for non-financial stop recommendations)
