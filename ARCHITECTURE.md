# LIQUID — Channel Balance & Liquidity Dashboard

*A monitoring dashboard for Lightning Network node operators.*
Built by Frank · React + Vite frontend · Node/Express + serverless backend

---

## Introduction

I built a dashboard that takes a Lightning node's raw channel data and turns it
into a picture an operator can read in seconds: **how much can I send, how much
can I receive, and which of my channels are broken or lopsided?**

The whole thing is designed to **run in two modes from the same code** — against
a real Lightning node, or against built-in fake data so anyone can open the live
demo without owning a node.

---

## The Problem

**First, the one concept everything rests on.**

A Lightning **channel** is like a **shared bar tab of a fixed size** between you
and one other person (a "peer"). Say the tab is $100. That total never changes —
we call it the **capacity**. But the money slides back and forth across it:

- Money on **your** side = **local balance** = **outbound** = what you can *send*.
- Money on the **peer's** side = **remote balance** = **inbound** = what you can *receive*.

And `outbound + inbound = capacity`, always. If all the money slides to your
side, you can send but you literally **cannot receive** a single sat. If it all
slides to their side, you can receive but can't send.

**The pain point.** A node operator has many of these tabs open at once. The
node software (LND) will hand you the state, but only as a **wall of raw JSON** —
long numbers, cryptographic keys, no colors, no ranking. To answer a simple
question like *"which channels are stuck and need attention?"* you're mentally
doing arithmetic on twenty rows of numbers.

**Who feels it:** someone running their own Lightning node who needs to keep it
healthy — but the existing full-featured tools (RTL, ThunderHub) do *everything*,
which makes the one job of "read my liquidity at a glance" harder, not easier.

> The before state: squinting at JSON, doing subtraction in your head, guessing
> which channel is the problem.

---

## The Goal

Turn raw channel data into an at-a-glance health picture. Success = an operator
opens the dashboard and **within seconds** can answer three questions:

1. **Node-wide:** across everything, how much can I send vs. receive, and how
   many channels are actually live?
2. **Per-channel:** which channels are lopsided or offline? (The worst float to
   the top automatically.)
3. **Deep-dive:** click any channel to see its true sendable amount, fees, and
   identity — and act on it (rebalance / edit fee / close).

**Deliberately *not* a goal (v1):** being a wallet. No sending real payments, no
on-chain deposits, no multi-node fleet management. This is the **monitoring +
liquidity slice**, done well, and nothing else.

---

## Architecture Overview (plain language first)

Three layers, and one switch that makes the whole thing special.

1. **The frontend** (what you see): a single-page app in the browser. It never
   talks to the Lightning node directly — it only ever asks a simple, friendly
   API for already-cleaned-up data.
2. **The backend** (the translator + bodyguard): a small server that sits
   between the browser and the node. It holds the node's secret credentials
   (which must **never** reach the browser), calls the node, and reshapes the
   messy response into the tidy fields the UI wants.
3. **The data source** (a swappable back plate): the backend reads from **one of
   two places** depending on one setting —

   - `mock` → built-in synthetic channels (the default; no node needed).
   - `lnd` → a real Lightning node over its REST API.

   Crucially, **both produce the exact same shape of data**, so the frontend
   can't tell them apart. This is the trick that lets the same code power a
   public demo *and* a real node.

**Analogy:** think of the backend as a translator standing between a tourist
(the browser) and an official who only speaks in dense legalese (the node). The
tourist always gets clean, plain answers. And we can swap the "official" for a
rehearsal stand-in (mock data) without the tourist ever noticing.

### (a) Overall component layout

```mermaid
flowchart TD
    subgraph Browser["🖥️ Browser — React SPA (dashboard.jsx)"]
        UI["Views: Overview · Channels · Activity\nLiquidityBar · ChannelDetail\nOptimistic actions (rebalance / fee / close)"]
    end

    subgraph Backend["🔀 Backend — same 4 endpoints, two deploy shapes"]
        EXP["Express server (server/index.js)\nlocal dev + self-host"]
        VER["Vercel serverless functions (api/*.js)\npublic demo deploy"]
    end

    subgraph Source["🔁 Data source — chosen by DATA_SOURCE env var"]
        MOCK["mock.js\nsynthetic channels"]
        LND["lnd.js\nHTTPS + macaroon + TLS"]
    end

    NODE["⚡ Real LND node\n(REST API)"]

    UI -->|"GET /api/channels\n/api/balance\n/api/config\n/api/node/:pubkey"| EXP
    UI --> VER
    EXP --> MOCK
    EXP -->|"DATA_SOURCE=lnd"| LND
    VER --> MOCK
    LND --> NODE
```

*Caption: the browser only ever calls four `/api/*` endpoints; behind them, the
backend serves either synthetic data or a real Lightning node, and the frontend
never knows which.*

### (b) Request lifecycle — loading the dashboard

```mermaid
sequenceDiagram
    participant U as User
    participant R as React app
    participant B as Backend (/api)
    participant D as Data source

    U->>R: opens dashboard
    R->>B: GET /api/config
    B-->>R: { demo: true/false }
    R->>B: GET /api/channels
    Note over B,D: if DATA_SOURCE=lnd →<br/>call node, resolve peer aliases,<br/>reshape raw JSON to 8 clean fields
    D-->>B: channel data
    B-->>R: [ {peer, capacity, local, remote, active, ...} ]
    R->>R: compute ratio, balance score, health label,<br/>sort worst-balanced first
    R-->>U: render bars, stat cards, "needs attention" list
```

*Caption: every load is the same conversation — ask config, ask channels, then
the browser does the "is this healthy?" math and paints the picture.*

### (c) An action: the Rebalance flow (demo mode)

```mermaid
sequenceDiagram
    participant U as User
    participant D as ChannelDetail
    participant P as planRebalance()
    participant S as App state

    U->>D: clicks "Rebalance" on a drained channel
    D->>P: find best source channel + amount + fee
    P-->>D: plan { source, target, amount, fee }
    D->>S: apply — move liquidity source → target
    S-->>U: both liquidity bars slide live, Activity logs the event
    Note over S: state lives in the browser;<br/>a refresh resets to the pristine picture
```

*Caption: in the demo, "rebalance" is simulated locally so the audience can watch
the bars rebalance in real time without moving real money.*

---

## Tech Stack & Why

For each choice: why I picked it, the real alternative I weighed, what I gave up,
and what it buys the project.

### 1. React + Vite (the frontend)

- **Why:** the dashboard is one screen whose numbers, bars, and health labels all
  update the moment data or an action changes. React's job *is* "keep the screen
  in sync with the data," which is exactly this. Vite is the tool that runs it in
  dev and bundles it for production — it starts near-instantly.
- **Alternative considered:** plain HTML + vanilla JavaScript (no framework).
- **The tradeoff:** vanilla JS would've meant zero dependencies, but I'd be
  hand-writing "when this number changes, go find that bar and repaint it" for
  every element — brittle and slow to build solo. I gave up a slightly smaller,
  dependency-free bundle in exchange for **derived values (ratio, balance score,
  health) recomputing automatically** whenever channels change.
- **Also considered Next.js / Create React App** — both bring routing, SSR, and
  config I don't need for a single-page internal tool. Vite gave me React with
  almost no ceremony. What I gave up: built-in server-side rendering (irrelevant
  for a logged-in dashboard).

### 2. Inline styles + one CSS-variable theme (no CSS framework)

- **Why:** the entire UI is a single, self-contained `dashboard.jsx`. Styling
  lives right next to the markup as a small style object (`S`) plus a handful of
  CSS variables for the color palette (signal-green = outbound, red = inbound).
- **Alternative considered:** Tailwind CSS, or a component library (MUI, Chakra).
- **The tradeoff:** Tailwind is great at scale, but it adds a build step, a config
  file, and a class vocabulary to learn — overkill for one screen. A component
  library would've handed me pre-made buttons but fought me on the one thing that
  matters here: a **custom liquidity bar** with disciplined, meaning-bearing color.
  I gave up "reusable design system" for **total control of the signature visual
  and a zero-config setup**.

### 3. Node.js + Express (the backend proxy)

- **Why two reasons.** First, **security:** a Lightning node is unlocked by a
  secret file called a *macaroon* (think: a bearer token that can move money). If
  the browser held it, anyone opening dev-tools could drain the node. A backend
  keeps the macaroon server-side where the browser never sees it. Second,
  **shape:** the node's raw responses need cleaning up before the UI can use them.
- **Alternative considered:** Python + FastAPI (I know both).
- **The tradeoff:** FastAPI gives you typed request validation and auto docs for
  free. But my frontend is already JavaScript, so a Node backend means **one
  language across the whole stack** — shared mental model, and I can literally
  `import` the same `mock.js` into both the Express server *and* the serverless
  functions. I gave up FastAPI's built-in schema validation (which I don't need
  for four read-mostly endpoints) to get that one-language simplicity.
- **Also considered: no backend, call the node from the browser.** Rejected on
  the security point above — the browser cannot safely hold the macaroon, full stop.

### 4. Talking to LND over REST with raw `https` (not a client library)

- **Why:** LND (the Lightning node software) exposes both a REST and a gRPC
  interface. My `lnd.js` is ~60 lines: attach the macaroon as a header, trust the
  node's TLS certificate, GET the endpoint, parse JSON. That's the whole client.
- **Alternative considered:** gRPC, or a full library like `ln-service`.
- **The tradeoff:** gRPC is faster and strongly typed but needs `.proto` schema
  files and a code-gen step — heavy for four read calls. A library like
  `ln-service` would wrap everything but adds a big dependency and hides what's
  actually happening on the wire (bad when the *point* is to learn the node API).
  I gave up gRPC's speed and a library's convenience for a **transparent,
  dependency-light client I fully understand and can debug by eye**.

### 5. A `mock` / `lnd` data-source switch (the demo architecture)

- **Why:** a Lightning node is genuinely hard to stand up for a demo — you need
  Bitcoin, funded channels, and credentials. But I still need *anyone* to be able
  to open a live link and see the real product. So one env var, `DATA_SOURCE`,
  flips the backend between built-in synthetic channels and a real node — and the
  synthetic data is deliberately shaped **identically** to real node output.
- **Alternative considered:** requiring a live node (e.g. a Polar regtest) to see
  anything, or maintaining a separate throwaway "demo build."
- **The tradeoff:** the mock data isn't live — fees and aliases are simplified,
  and actions are simulated in the browser (a refresh resets them). But I gave up
  "everything is 100% live" to get something worth much more for a class demo:
  **a zero-setup, always-working public link** that exercises the real UI, real
  endpoints, and every channel state (drained, balanced, offline) on purpose.

### 6. Vercel (serverless) for the public demo; Express for self-hosting

- **Why:** the demo has no real node behind it, so it needs no always-on server —
  just static files plus a few tiny functions that return the mock data. Vercel
  builds the Vite site and serves `api/*.js` as on-demand serverless functions,
  free and hands-off.
- **Alternative considered:** running the Express server 24/7 on a host like
  Railway or a VPS.
- **The tradeoff:** serverless functions are stateless and cold-start, so they're
  a poor fit for a *real* node connection that wants a warm, persistent process —
  which is exactly why the **Express server still exists** for the self-hosted,
  connect-your-own-node path. I kept both: **Vercel for the frictionless demo,
  Express for real use.** Same four endpoints, so the frontend is untouched
  either way.

---

## How the Pieces Fit

Trace it back to the original problem: *"raw JSON → a picture I can act on."*

- **React + Vite** owns the "picture" — it takes clean channel data and renders
  the **liquidity bar** (green outbound / red inbound with a 50/50 center tick),
  the stat cards, and the auto-ranked "needs attention" list. It also does the
  math the operator was doing in their head (ratio, balance score, health label).
- **The Express/serverless backend** is the **translator + bodyguard**: it holds
  the node's secret macaroon safely, calls the node, and reshapes twenty fields
  of raw LND JSON down to the **8 clean fields** the UI expects.
- **The `mock` / `lnd` switch** is what makes it *demonstrable*: the same UI and
  the same endpoints serve either a real node or lifelike synthetic data, so the
  project is both a real tool **and** a link you can click right now.

Put together: the node speaks legalese, the backend translates it (and guards the
keys), and React paints it green-and-red so imbalance is impossible to miss. The
switch means none of that depends on you first owning a Lightning node.

```mermaid
flowchart LR
    A["😖 Wall of raw\nLND JSON"] --> B["🔀 Backend\ntranslate + guard keys"]
    B --> C["🎨 React\ncompute health + paint bars"]
    C --> D["😌 'This channel is\ndrained — rebalance it'\nin seconds"]
```

*Caption: the pipeline in one line — messy node data in, an actionable liquidity
picture out.*

---

## Honest limitations & what's next

Pre-answering "so what's missing?":

- **Live fees & peer aliases** are simplified in the current data-mapping (marked
  as Phase 2 in the code — pull live fee policy from the channel graph).
- **Actions are optimistic in demo mode** — rebalance/close/edit-fee update the
  browser only and reset on refresh; wiring them to real node calls
  (`updatechanpolicy`, circular rebalance, `closechannel`) is the next phase.
- **Single node, read-focused** by design — multi-node fleets are explicitly out
  of scope for v1.

None of these change the architecture — they slot into the exact same
frontend ↔ backend ↔ data-source shape already in place. That's the payoff of
the design: the demo and the real thing are the same product wearing different
back plates.

---

### One-slide recap

| Layer       | Tech                       | The one reason                                           |
| ----------- | -------------------------- | -------------------------------------------------------- |
| Frontend    | React + Vite               | keep bars/labels in sync with data automatically         |
| Styling     | Inline + CSS vars          | full control of the signature liquidity bar, zero config |
| Backend     | Node + Express             | hold the macaroon safely + one language end-to-end       |
| Node client | LND REST via`https`      | transparent, dependency-light, learnable                 |
| Data        | `mock` ⇄ `lnd` switch | a live demo with**no node required**               |
| Deploy      | Vercel + Express           | frictionless demo*and* a real self-host path           |
