# Product Requirements Document
## Channel Balance & Liquidity Dashboard

**Status:** Frontend complete (mock data) · Node integration pending
**Last updated:** 2026-06-29
**Owner:** Frank

---

## 1. What this is

A dashboard for a Lightning Network node operator to see, at a glance, the
state of every payment channel — how much they can send, how much they can
receive, and which channels are out of balance and need attention.

### The one idea it's built on

A Lightning channel is a **shared tab of fixed size** between you and one peer.
The total never changes (that's **capacity**), but the money slides between
two sides:

- Money on **your** side = **local balance** = **outbound** = what you can *send*.
- Money on the **peer's** side = **remote balance** = **inbound** = what you can *receive*.

`outbound + inbound = capacity`, always. Every number, bar, and health label
in the product is just a way of reading which side the money is sitting on.

---

## 2. Who it's for

A node operator running their own Lightning node who needs to answer:

- Can I still send? Can I still receive?
- Which channels are lopsided (all on one side)?
- Where do I need more inbound vs. outbound capacity?
- What are my channels' fees and are they active?

This is the **monitoring + liquidity** slice of node management — not a full
wallet. (Tools like RTL and ThunderHub do everything; this does the channel
view well.)

---

## 3. Goals & non-goals

### Goals
- Parse a node's `listchannels` and `channelbalance` responses correctly.
- Visualize each channel's local/remote split so imbalance is obvious instantly.
- Surface channels that need attention (drained inbound, drained outbound, offline).
- Show per-channel detail on demand (pubkey, reserve, fees, true sendable amount).

### Non-goals (for v1)
- On-chain wallet features (deposits, withdrawals, addresses).
- Sending/receiving Lightning payments, invoices, BOLT11/12.
- Multi-node management.
- Being a custodial service of any kind.

---

## 4. Core concepts & data

### Fields pulled per channel (from `listchannels`)
| Field | Meaning | Used for |
|---|---|---|
| `remote_pubkey` | Peer's node public key | Identity, alias lookup |
| `chan_id` | Short channel ID | Row label, detail |
| `capacity` | Total table size (sats) | Bar scale, totals |
| `local_balance` | Your side / outbound (sats) | Send capacity, green bar |
| `remote_balance` | Peer's side / inbound (sats) | Receive capacity, red bar |
| `active` | Channel online & usable | Health, dimming |
| `fee_rate` (ppm) + `base_fee` | Your routing fee policy | Fee column, detail |
| `local_reserve_sat` | Locked, unspendable safety deposit | "Actually sendable" math |
| `private` | Announced to network or not | Detail / future filter |

### Fields pulled node-wide (from `channelbalance`)
- Aggregate local (outbound) and remote (inbound) balance.
- *Note:* can also be summed from per-channel data; `channelbalance` is a
  convenience/cross-check.

### Derived values (computed in the UI, not pulled)
- **Ratio** = local / remote (e.g. `4.85 : 1` = heavily outbound).
- **Balance score** = `1 - |localShare - 0.5| * 2` (1.0 = perfect 50/50).
- **Health label** = Balanced / Leaning / Drained inbound / Drained outbound / Inactive.
- **Actually sendable** = `local_balance - local_reserve_sat`.

### Accuracy notes
- **Peer alias** is *not* in `listchannels` — it stores only the pubkey.
  Resolve via `getnodeinfo(pubkey)` and cache.
- **Live fee policy** lives in `getchaninfo` / the channel graph; the fee
  fields in `listchannels` can be stale. Pull from `getchaninfo` for accuracy.

---

## 5. Screens

### 5.1 Overview
**Job:** node-wide health in one glance.

- Four stat cards: Total capacity · Outbound (local) · Inbound (remote) · Active channels.
- Node-wide split bar: aggregate green/red with % on each side and the 50/50 ideal.
- "Needs attention" list: auto-surfaced lopsided + offline channels, each with
  a mini bar and a green/red % readout.

### 5.2 Channels
**Job:** compare all channels side by side to find the imbalanced ones.

- Sortable table (by imbalance, capacity, or peer).
- Each row: peer + short ID · liquidity bar · outbound/inbound sats + ratio ·
  capacity · fee (ppm) · health tag.
- The list is the **comparison view** — only scannable info lives here.

### 5.3 Channel detail (click a row)
**Job:** deep-dive on one channel; home for single-channel actions.

- Header: peer, health tag, the bar with % split + ratio.
- **Balances:** capacity, local, remote, reserve, actually-sendable.
- **Fees:** fee rate (ppm), base fee (msat). (Later: peer's policy too.)
- **Channel:** short ID, full pubkey, status, visibility, uptime.
- **Actions** (stubs now): Edit fee · Rebalance · Close.

---

## 6. The signature element: the liquidity bar

A single horizontal bar per channel:

```
[######### green (outbound) #########|##### red (inbound) #####]
                                     ^ 50/50 ideal tick
```

- Green grows from the left (your side / can send).
- Red grows from the right (peer's side / can receive).
- A faint center tick marks the balanced ideal.
- Color is disciplined: green *only ever* means outbound, never decoration.

Reading it:
- Mostly green -> can send, can't receive (drained inbound).
- Mostly red -> can receive, can't send (drained outbound).
- Near center -> healthy, routes both ways.

---

## 7. What's left to build

### Phase 1 — Connect a real node (biggest piece)
- Stand up a test node (Polar regtest is the easy path — fake money,
  instant channels).
- Build a small **backend/proxy** — a browser can't safely hold a node's
  macaroon or hit it directly.
- Endpoints: `/channels` (listchannels), `/balance` (channelbalance),
  `/node/:pubkey` (getnodeinfo for aliases).
- Map real fields -> the 8 fields the UI already expects, then swap
  `MOCK_CHANNELS` for a `fetch()`.
- Add loading / error / empty states.

### Phase 2 — Accuracy
- Alias resolution + caching.
- Live fee policy from `getchaninfo`; show my policy *and* peer's.

### Phase 3 — Actions (make the stub buttons real)
- Edit fee (`updatechanpolicy`), Rebalance (circular self-payment),
  Close (`closechannel`), each behind a confirmation modal.

### Phase 4 — Polish
- Auto/manual refresh, mobile responsive, keyboard focus, reduced motion,
  sort-by-ratio, optional rebalance suggestion engine.

---

## 8. What I need

- A Lightning node to test against (**Polar** recommended to start).
- LND connection details: `tls.cert`, `admin.macaroon`, REST/gRPC host.
- Decision: REST vs gRPC to talk to LND (REST is simpler to begin).
- Decision: backend in Node/Express or Python/FastAPI.

---

## 9. Open questions

- Single node only, or multi-node later (like RTL)?
- Read-only dashboard, or do the action buttons go live?
- Self-hosted only, or eventually deployed/shared?

---

## 10. What "done" looks like

An operator opens the dashboard pointed at their own node and immediately sees:

1. **Overview** — total capacity, how much they can send vs. receive across the
   whole node, how many channels are live, and a shortlist of channels in trouble.
2. **Channels** — every channel as a row, sortable, with a green/red bar that
   makes imbalance impossible to miss; the worst-balanced channels float to the top.
3. **Detail** — click any channel to see its full identity, fees, reserve, and
   true sendable amount, and (eventually) act on it: adjust fees, rebalance, or close.

The whole thing reads live from the node, refreshes on demand, and turns a wall
of raw `listchannels` JSON into a picture an operator can act on in seconds —
specifically answering "where do I need more inbound vs. outbound capacity?"
