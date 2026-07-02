import React, { useState, useMemo, useEffect, useCallback, useRef } from "react";

// ── Helpers ─────────────────────────────────────────────────────
const fmtSats = (n) => n.toLocaleString("en-US");
const fmtCompact = (n) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(0)}k` : `${n}`;

const balanceScore = (c) => {
  if (!c.capacity) return 0;
  const ratio = c.local / c.capacity;
  return 1 - Math.abs(ratio - 0.5) * 2;
};

const healthOf = (c) => {
  if (!c.active) return { label: "Inactive", tone: "dead" };
  if (!c.capacity) return { label: "Inactive", tone: "dead" };
  const score = balanceScore(c);
  if (score >= 0.6) return { label: "Balanced", tone: "good" };
  const ratio = c.local / c.capacity;
  if (ratio > 0.85) return { label: "Drained inbound", tone: "warn" };   // all yours → can't receive
  if (ratio < 0.15) return { label: "Drained outbound", tone: "warn" };  // all theirs → can't send
  return { label: "Leaning", tone: "soft" };
};

// ── Liquidity bar: the signature element ────────────────────────
function LiquidityBar({ local, remote, capacity, height = 14 }) {
  const localPct = capacity > 0 ? (local / capacity) * 100 : 0;
  return (
    <div style={{ ...S.barWrap, height }}>
      <div style={{ ...S.barLocal, width: `${localPct}%` }} />
      <div style={{ ...S.barRemote, width: `${100 - localPct}%` }} />
      <div style={S.barCenterTick} />
    </div>
  );
}

function Stat({ label, value, sub, accent }) {
  return (
    <div style={S.statCard}>
      <div style={S.statLabel}>{label}</div>
      <div style={{ ...S.statValue, color: accent || "var(--ink)" }}>{value}</div>
      {sub && <div style={S.statSub}>{sub}</div>}
    </div>
  );
}

// Outbound/inbound split as a percentage pair (e.g. 90 – 10 %) that always sums
// to 100 — easier to read at a glance than the raw local:remote ratio.
function RatioSplit({ channel: c, fontSize = 10 }) {
  const out = c.capacity > 0 ? Math.round((c.local / c.capacity) * 100) : 0;
  return (
    <span style={{ fontSize, fontFamily: MONO, whiteSpace: "nowrap" }}>
      <span style={{ color: "var(--signal)" }}>{out}</span>
      <span style={{ color: "var(--ink-dim)" }}> – </span>
      <span style={{ color: "var(--inbound)" }}>{100 - out}</span>
      <span style={{ color: "var(--ink-dim)", marginLeft: 2 }}>%</span>
    </span>
  );
}

export default function LightningDashboard() {
  const [tab, setTab] = useState("overview");
  const [sort, setSort] = useState("imbalance");
  const [selectedId, setSelectedId] = useState(null);
  const [channels, setChannels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [demo, setDemo] = useState(false);
  const [activity, setActivity] = useState([]); // action log, newest first (resets on refresh)

  const fetchChannels = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/channels");
      if (!res.ok) throw new Error(`Server error ${res.status}`);
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setChannels(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchChannels(); }, [fetchChannels]);

  // In demo mode the backend serves synthetic data and actions run optimistically
  // in the browser (no real node behind them).
  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then((d) => setDemo(!!d.demo))
      .catch(() => {});
  }, []);

  const logEvent = useCallback((e) => {
    setActivity((a) => [
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, ts: Date.now(), ...e },
      ...a,
    ]);
  }, []);

  const pct = (local, cap) => (cap > 0 ? Math.round((local / cap) * 100) : 0);

  // ── Optimistic action handlers (demo) ─────────────────────────
  // State lives here in the browser, so a refresh resets to the pristine picture.
  // Each handler also logs an Activity event describing what happened.
  const applyClose = useCallback((id) => {
    const ch = channels.find((c) => c.id === id);
    setChannels((cs) =>
      cs.map((c) => (c.id === id ? { ...c, active: false, closed: true } : c))
    );
    if (ch) logEvent({ type: "close", peer: ch.peer, returned: ch.local });
  }, [channels, logEvent]);

  const applyEditFee = useCallback((id, { feePpm, baseFeeMsat }) => {
    const ch = channels.find((c) => c.id === id);
    setChannels((cs) =>
      cs.map((c) => (c.id === id ? { ...c, feePpm, baseFeeMsat } : c))
    );
    if (ch) logEvent({ type: "fee", peer: ch.peer, fromPpm: ch.feePpm, toPpm: feePpm, baseFeeMsat });
  }, [channels, logEvent]);

  // Move liquidity from source -> target: the returning payment fills the target's
  // local side and draws the same amount off the source, so both bars shift live.
  const applyRebalance = useCallback(({ targetId, sourceId, sourcePeer, amount, fee }) => {
    const target = channels.find((c) => c.id === targetId);
    const source = channels.find((c) => c.id === sourceId);
    setChannels((cs) =>
      cs.map((c) => {
        if (c.id === targetId) return { ...c, local: c.local + amount, remote: c.remote - amount };
        if (c.id === sourceId) return { ...c, local: c.local - amount, remote: c.remote + amount };
        return c;
      })
    );
    if (target && source) {
      logEvent({
        type: "rebalance",
        sourcePeer: sourcePeer || source.peer,
        targetPeer: target.peer,
        amount,
        fee,
        source: { before: pct(source.local, source.capacity), after: pct(source.local - amount, source.capacity) },
        target: { before: pct(target.local, target.capacity), after: pct(target.local + amount, target.capacity) },
      });
    }
  }, [channels, logEvent]);

  const selected = channels.find((c) => c.id === selectedId) || null;

  const totals = useMemo(() => {
    const active = channels.filter((c) => c.active);
    return {
      capacity: channels.reduce((s, c) => s + c.capacity, 0),
      local: channels.reduce((s, c) => s + c.local, 0),
      remote: channels.reduce((s, c) => s + c.remote, 0),
      activeCount: active.length,
      total: channels.length,
    };
  }, [channels]);

  const sorted = useMemo(() => {
    const arr = [...channels];
    if (sort === "imbalance") arr.sort((a, b) => balanceScore(a) - balanceScore(b));
    if (sort === "capacity") arr.sort((a, b) => b.capacity - a.capacity);
    if (sort === "peer") arr.sort((a, b) => a.peer.localeCompare(b.peer));
    return arr;
  }, [channels, sort]);

  const outboundPct = totals.capacity > 0 ? ((totals.local / totals.capacity) * 100).toFixed(1) : "0.0";
  const inboundPct  = totals.capacity > 0 ? ((totals.remote / totals.capacity) * 100).toFixed(1) : "0.0";

  return (
    <div style={S.app}>
      <style>{CSSVARS}</style>

      {/* Sidebar */}
      <aside style={S.sidebar}>
        <div style={S.brand}>
          <div style={S.brandMark}>⚡</div>
          <div>
            <div style={S.brandName}>LIQUID</div>
            <div style={S.brandSub}>node monitor</div>
          </div>
        </div>
        <nav style={S.nav}>
          <button onClick={() => setTab("overview")} style={navStyle(tab === "overview")}>Overview</button>
          <button onClick={() => setTab("channels")} style={navStyle(tab === "channels")}>Channels</button>
          <button onClick={() => setTab("activity")} style={navStyle(tab === "activity")}>
            Activity{activity.length > 0 ? ` · ${activity.length}` : ""}
          </button>
        </nav>
        <button
          onClick={fetchChannels}
          disabled={loading}
          style={{ margin: "14px 12px 0", padding: "9px 14px", background: "transparent", border: "1px solid var(--hairline)", color: loading ? "var(--ink-dim)" : "var(--ink)", borderRadius: 8, cursor: loading ? "default" : "pointer", fontSize: 12.5, fontFamily: SANS, textAlign: "left", transition: "all .15s" }}
        >
          {loading ? "Refreshing…" : "↻  Refresh"}
        </button>
        <div style={S.legend}>
          <div style={S.legendRow}><span style={{ ...S.dot, background: "var(--signal)" }} />Outbound · you can send</div>
          <div style={S.legendRow}><span style={{ ...S.dot, background: "var(--inbound)" }} />Inbound · you can receive</div>
        </div>
      </aside>

      {/* Main */}
      <main style={S.main}>
        {loading ? (
          <div style={S.stateCenter}>
            <div style={S.spinner} />
            <span style={{ color: "var(--ink-dim)", fontSize: 13 }}>Loading channels…</span>
          </div>
        ) : error ? (
          <div style={S.stateCenter}>
            <div style={{ fontSize: 36 }}>⚠</div>
            <div style={{ color: "var(--ink)", fontSize: 14, fontWeight: 600 }}>Could not connect to node</div>
            <div style={{ color: "var(--ink-dim)", fontSize: 12, maxWidth: 340, textAlign: "center", lineHeight: 1.6 }}>{error}</div>
            <button
              onClick={fetchChannels}
              style={{ marginTop: 8, padding: "9px 22px", background: "var(--signal)", color: "var(--void)", border: "none", borderRadius: 8, cursor: "pointer", fontWeight: 600, fontSize: 13, fontFamily: SANS }}
            >
              Retry
            </button>
          </div>
        ) : channels.length === 0 ? (
          <div style={S.stateCenter}>
            <div style={{ fontSize: 36 }}>📭</div>
            <div style={{ color: "var(--ink)", fontSize: 14, fontWeight: 600 }}>No channels found</div>
            <div style={{ color: "var(--ink-dim)", fontSize: 12 }}>Your node has no open channels yet.</div>
          </div>
        ) : tab === "overview" ? (
          <>
            <header style={S.head}>
              <h1 style={S.h1}>Liquidity overview</h1>
              <p style={S.lede}>
                {totals.activeCount} of {totals.total} channels active ·{" "}
                <span style={{ color: "var(--signal)" }}>{outboundPct}% outbound</span> /{" "}
                <span style={{ color: "var(--inbound)" }}>{inboundPct}% inbound</span>
              </p>
            </header>

            <div style={S.statGrid}>
              <Stat label="Total capacity"   value={fmtCompact(totals.capacity)} sub={`${fmtSats(totals.capacity)} sats`} />
              <Stat label="Outbound (local)" value={fmtCompact(totals.local)}    sub="ability to send"    accent="var(--signal)" />
              <Stat label="Inbound (remote)" value={fmtCompact(totals.remote)}   sub="ability to receive" accent="var(--inbound)" />
              <Stat label="Active channels"  value={`${totals.activeCount}/${totals.total}`} sub="online & usable" />
            </div>

            <section style={S.panel}>
              <div style={S.panelTitle}>Node-wide balance</div>
              <LiquidityBar local={totals.local} remote={totals.remote} capacity={totals.capacity} height={28} />
              <div style={S.splitLabels}>
                <span style={{ color: "var(--signal)" }}>{outboundPct}% · {fmtSats(totals.local)} out</span>
                <span style={{ color: "var(--ink-dim)" }}>ideal 50 / 50</span>
                <span style={{ color: "var(--inbound)" }}>{fmtSats(totals.remote)} in · {inboundPct}%</span>
              </div>
            </section>

            <section style={S.panel}>
              <div style={S.panelTitle}>Needs attention</div>
              {sorted.filter((c) => healthOf(c).tone === "warn" || healthOf(c).tone === "dead").length === 0 ? (
                <div style={{ color: "var(--ink-dim)", fontSize: 12.5, paddingTop: 8 }}>All channels look healthy.</div>
              ) : (
                sorted
                  .filter((c) => healthOf(c).tone === "warn" || healthOf(c).tone === "dead")
                  .map((c) => {
                    const h = healthOf(c);
                    return (
                      <div key={c.id} style={S.attnRow}>
                        <span style={S.attnPeer}>{c.peer}</span>
                        <span style={{ ...S.tag, ...tagTone(h.tone) }}>{h.label}</span>
                        <div style={{ flex: 1, minWidth: 80 }}>
                          <LiquidityBar local={c.local} remote={c.remote} capacity={c.capacity} height={8} />
                        </div>
                        <span style={{ ...S.mono, fontSize: 11, flex: "0 0 78px", textAlign: "right" }}>
                          <span style={{ color: "var(--signal)" }}>{Math.round((c.local / c.capacity) * 100)}</span>
                          <span style={{ color: "var(--ink-dim)" }}>/</span>
                          <span style={{ color: "var(--inbound)" }}>{Math.round((c.remote / c.capacity) * 100)}</span>
                        </span>
                      </div>
                    );
                  })
              )}
            </section>
          </>
        ) : tab === "channels" ? (
          <>
            <header style={S.head}>
              <h1 style={S.h1}>Channels</h1>
              <div style={S.sortRow}>
                <span style={S.sortLabel}>sort</span>
                {["imbalance", "capacity", "peer"].map((s) => (
                  <button key={s} onClick={() => setSort(s)} style={sortBtn(sort === s)}>{s}</button>
                ))}
              </div>
            </header>

            <div style={S.tableHead}>
              <div style={{ flex: "0 0 160px" }}>Peer</div>
              <div style={{ flex: 1 }}>Liquidity</div>
              <div style={{ flex: "0 0 90px", textAlign: "right" }}>Capacity</div>
              <div style={{ flex: "0 0 70px", textAlign: "right" }}>Fee</div>
              <div style={{ flex: "0 0 130px", textAlign: "right" }}>Health</div>
            </div>

            {sorted.map((c) => {
              const h = healthOf(c);
              return (
                <div
                  key={c.id}
                  onClick={() => setSelectedId(c.id)}
                  style={{ ...S.row, opacity: c.active ? 1 : 0.55, cursor: "pointer", background: selectedId === c.id ? "var(--surface)" : "transparent" }}
                >
                  <div style={{ flex: "0 0 160px" }}>
                    <div style={S.rowPeer}>{c.peer}</div>
                    <div style={S.rowId}>{c.id}</div>
                  </div>
                  <div style={{ flex: 1, paddingRight: 16 }}>
                    <LiquidityBar local={c.local} remote={c.remote} capacity={c.capacity} />
                    <div style={S.rowBalNums}>
                      <span style={{ color: "var(--signal)" }}>{fmtCompact(c.local)}</span>
                      <RatioSplit channel={c} fontSize={10} />
                      <span style={{ color: "var(--inbound)" }}>{fmtCompact(c.remote)}</span>
                    </div>
                  </div>
                  <div style={{ ...S.mono, flex: "0 0 90px", textAlign: "right" }}>{fmtCompact(c.capacity)}</div>
                  <div style={{ ...S.mono, flex: "0 0 70px", textAlign: "right", color: "var(--ink-dim)" }}>
                    {c.feePpm}<span style={S.ppm}>ppm</span>
                  </div>
                  <div style={{ flex: "0 0 130px", textAlign: "right" }}>
                    <span style={{ ...S.tag, ...tagTone(h.tone) }}>{h.label}</span>
                  </div>
                </div>
              );
            })}
          </>
        ) : (
          <ActivityView activity={activity} />
        )}
      </main>

      {selected && (
        <ChannelDetail
          channel={selected}
          channels={channels}
          demo={demo}
          onClose={() => setSelectedId(null)}
          onApplyClose={applyClose}
          onApplyEditFee={applyEditFee}
          onApplyRebalance={applyRebalance}
        />
      )}
    </div>
  );
}

// Plan a circular rebalance INTO `targetId`: pull liquidity from the active
// channel that has the most excess local (drained inbound), enough to bring the
// target toward 50/50 without dropping the source below its reserve + a buffer.
// Returns null when there's nothing sensible to do (target already has outbound).
function planRebalance(channels, targetId) {
  const target = channels.find((c) => c.id === targetId);
  if (!target) return null;
  const source = channels
    .filter((c) => c.active && !c.closed && c.id !== targetId && c.local > c.remote)
    .sort((a, b) => b.local / b.capacity - a.local / a.capacity)[0];
  if (!source) return null;

  const desired = Math.round(target.capacity * 0.5) - target.local; // to reach 50/50
  const available = source.local - source.reserve - Math.round(source.capacity * 0.1);
  const amount = Math.max(0, Math.min(desired, available));
  if (amount <= 0) return null;

  const fee = Math.max(1, Math.round(amount * 0.0004)); // ~demo routing fee
  return { targetId, sourceId: source.id, sourcePeer: source.peer, amount, fee };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const toInt = (v) => Math.max(0, Math.round(Number(v) || 0));

// ── Channel detail panel ────────────────────────────────────────
function ChannelDetail({ channel: c, channels, demo, onClose, onApplyClose, onApplyEditFee, onApplyRebalance }) {
  const h = healthOf(c);
  const sendable = Math.max(c.local - c.reserve, 0);

  const [modal, setModal] = useState(null);      // null | 'close' | 'fee'
  const [busy, setBusy] = useState(false);        // an action's staged flow is running
  const [stage, setStage] = useState(null);       // current progress message
  const [toast, setToast] = useState(null);       // brief success banner
  const [feeForm, setFeeForm] = useState({ feePpm: c.feePpm, baseFeeMsat: c.baseFeeMsat });

  // Guard timers against the panel unmounting mid-flow (also survives StrictMode).
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const alive = () => mounted.current;

  const disabled = busy || !c.active; // inactive/closed channels can't be acted on

  async function runClose() {
    setModal(null);
    setBusy(true);
    setStage("Broadcasting close transaction…");
    await sleep(2500); if (!alive()) return;
    setStage("Waiting for confirmation (0/1)…");
    await sleep(4800); if (!alive()) return;
    setStage("Successfully closed channel ✓");
    onApplyClose(c.id);
    await sleep(1400); if (!alive()) return;
    setBusy(false); setStage(null); setToast("Channel closed");
    await sleep(1900); if (!alive()) return;
    setToast(null);
  }

  async function runRebalance() {
    const plan = planRebalance(channels, c.id);
    if (!plan) {
      setToast("Channel already has outbound — rebalance a drained one");
      await sleep(2400); if (!alive()) return;
      setToast(null);
      return;
    }
    setBusy(true);
    setStage("Finding route…");
    await sleep(2200); if (!alive()) return;
    setStage(`Routing ${fmtSats(plan.amount)} sats via ${plan.sourcePeer}…`);
    await sleep(4200); if (!alive()) return;
    onApplyRebalance(plan);
    setStage(`Rebalanced ✓  (fee ${plan.fee} sats)`);
    await sleep(1500); if (!alive()) return;
    setBusy(false); setStage(null);
    setToast(`Moved ${fmtSats(plan.amount)} sats from ${plan.sourcePeer}`);
    await sleep(2200); if (!alive()) return;
    setToast(null);
  }

  async function runEditFee() {
    const next = { feePpm: toInt(feeForm.feePpm), baseFeeMsat: toInt(feeForm.baseFeeMsat) };
    setModal(null);
    setBusy(true);
    setStage("Updating channel policy…");
    await sleep(1600); if (!alive()) return;
    onApplyEditFee(c.id, next);
    setStage("Fee policy updated ✓");
    await sleep(1100); if (!alive()) return;
    setBusy(false); setStage(null); setToast("Fee policy updated");
    await sleep(1800); if (!alive()) return;
    setToast(null);
  }

  const Field = ({ label, value, mono = true, color }) => (
    <div style={S.dField}>
      <span style={S.dLabel}>{label}</span>
      <span style={{ ...(mono ? { fontFamily: MONO } : {}), fontSize: 12.5, color: color || "var(--ink)", textAlign: "right", wordBreak: "break-all" }}>
        {value}
      </span>
    </div>
  );

  return (
    <>
      <div style={S.scrim} onClick={busy ? undefined : onClose} />
      <aside style={S.detail}>
        <div style={S.dHead}>
          <div>
            <div style={S.dPeer}>{c.peer}</div>
            <div style={{ ...S.tag, ...tagTone(h.tone), display: "inline-block", marginTop: 6 }}>{h.label}</div>
          </div>
          <button onClick={onClose} disabled={busy} style={{ ...S.dClose, opacity: busy ? 0.4 : 1, cursor: busy ? "default" : "pointer" }}>✕</button>
        </div>

        <LiquidityBar local={c.local} remote={c.remote} capacity={c.capacity} height={22} />
        <div style={S.dSplit}>
          <span style={{ color: "var(--signal)" }}>outbound</span>
          <RatioSplit channel={c} fontSize={11} />
          <span style={{ color: "var(--inbound)" }}>inbound</span>
        </div>

        <div style={S.dSection}>Balances</div>
        <Field label="Capacity"          value={`${fmtSats(c.capacity)} sats`} />
        <Field label="Local (outbound)"  value={`${fmtSats(c.local)} sats`}    color="var(--signal)" />
        <Field label="Remote (inbound)"  value={`${fmtSats(c.remote)} sats`}   color="var(--inbound)" />
        <Field label="Channel reserve"   value={`${fmtSats(c.reserve)} sats`}  color="var(--ink-dim)" />
        <Field label="Actually sendable" value={`${fmtSats(sendable)} sats`}   color="var(--signal)" />

        <div style={S.dSection}>Fees</div>
        <Field label="Fee rate"  value={`${c.feePpm} ppm`} />
        <Field label="Base fee"  value={`${c.baseFeeMsat} msat`} />

        <div style={S.dSection}>Channel</div>
        <Field label="Short ID"    value={c.id} />
        <Field label="Peer pubkey" value={c.pubkey} />
        <Field label="Status"      value={c.active ? "Active" : "Inactive"} color={c.active ? "var(--signal)" : "var(--ink-dim)"} />
        <Field label="Visibility"  value={c.private ? "Private" : "Public"} />
        <Field label="Uptime"      value={`${(c.uptime * 100).toFixed(1)}%`} />

        {/* Actions region: modal → confirm/form, busy → progress, else → buttons */}
        {!demo ? (
          <>
            <div style={S.dActions}>
              <button disabled style={{ ...S.dActionGhost, opacity: 0.5, cursor: "default" }}>Edit fee</button>
              <button disabled style={{ ...S.dActionGhost, opacity: 0.5, cursor: "default" }}>Rebalance</button>
              <button disabled style={{ ...S.dActionGhost, color: "var(--inbound)", borderColor: "rgba(255,92,108,.3)", opacity: 0.5, cursor: "default" }}>Close</button>
            </div>
            <div style={S.dHint}>Actions go live once a real node is connected.</div>
          </>
        ) : modal === "close" ? (
          <div style={S.confirmCard}>
            <div style={S.confirmTitle}>Close channel with {c.peer}?</div>
            <div style={S.confirmBody}>
              Your {fmtSats(sendable)} sats will be returned on-chain. This can't be undone.
            </div>
            <div style={S.confirmRow}>
              <button onClick={() => setModal(null)} style={S.btnCancel}>Cancel</button>
              <button onClick={runClose} style={S.btnDanger}>Confirm close</button>
            </div>
          </div>
        ) : modal === "fee" ? (
          <div style={S.confirmCard}>
            <div style={S.confirmTitle}>Edit fee policy</div>
            <label style={S.feeLabel}>
              Fee rate (ppm)
              <input type="number" min="0" value={feeForm.feePpm}
                onChange={(e) => setFeeForm((f) => ({ ...f, feePpm: e.target.value }))} style={S.feeInput} />
            </label>
            <label style={S.feeLabel}>
              Base fee (msat)
              <input type="number" min="0" value={feeForm.baseFeeMsat}
                onChange={(e) => setFeeForm((f) => ({ ...f, baseFeeMsat: e.target.value }))} style={S.feeInput} />
            </label>
            <div style={S.confirmRow}>
              <button onClick={() => setModal(null)} style={S.btnCancel}>Cancel</button>
              <button onClick={runEditFee} style={S.btnPrimary}>Update</button>
            </div>
          </div>
        ) : busy ? (
          <div style={S.progressCard}>
            <div style={S.spinnerSm} />
            <span style={{ fontSize: 12.5 }}>{stage}</span>
          </div>
        ) : (
          <>
            <div style={S.dActions}>
              <button disabled={disabled} onClick={() => { setFeeForm({ feePpm: c.feePpm, baseFeeMsat: c.baseFeeMsat }); setModal("fee"); }} style={actionStyle(disabled)}>Edit fee</button>
              <button disabled={disabled} onClick={runRebalance} style={actionStyle(disabled)}>Rebalance</button>
              <button disabled={disabled} onClick={() => setModal("close")} style={{ ...actionStyle(disabled), color: "var(--inbound)", borderColor: "rgba(255,92,108,.3)" }}>Close</button>
            </div>
            {!c.active && <div style={S.dHint}>Channel inactive — actions unavailable.</div>}
          </>
        )}

        {toast && <div style={S.toast}>{toast}</div>}
      </aside>
    </>
  );
}

// ── Activity tab ────────────────────────────────────────────────
// CSS vars don't resolve in SVG presentation attributes, so mirror the palette here.
const HEX = { green: "#00E08A", red: "#FF5C6C", ink: "#E8EDF2", dim: "#8A95A3", hair: "#232A33", surf: "#1A1F26", void: "#0A0C0F" };

function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}

function ActivityView({ activity }) {
  return (
    <>
      <header style={S.head}>
        <h1 style={S.h1}>Activity</h1>
        <p style={S.lede}>Channel operations, newest first · resets on refresh</p>
      </header>
      {activity.length === 0 ? (
        <div style={{ ...S.stateCenter, color: "var(--ink-dim)" }}>
          <div style={{ fontSize: 34 }}>🗒️</div>
          <div style={{ color: "var(--ink)", fontSize: 14, fontWeight: 600 }}>No activity yet</div>
          <div style={{ fontSize: 12, maxWidth: 320, textAlign: "center", lineHeight: 1.6 }}>
            Open a channel and rebalance, close, or edit its fee — each action shows up here.
          </div>
        </div>
      ) : (
        activity.map((e) => <ActivityEntry key={e.id} e={e} />)
      )}
    </>
  );
}

function ActivityEntry({ e }) {
  if (e.type === "rebalance") {
    return (
      <div style={S.actCard}>
        <div style={S.actHead}>
          <span style={S.actTitle}><span style={{ color: "var(--signal)" }}>⟳</span> Rebalance</span>
          <span style={S.actTime}>{timeAgo(e.ts)}</span>
        </div>
        <RebalanceFlow e={e} />
        <div style={S.actSummary}>
          Moved <b style={{ color: "var(--ink)" }}>{fmtSats(e.amount)}</b> sats from {e.sourcePeer} into {e.targetPeer} · routing fee {e.fee} sats
        </div>
      </div>
    );
  }
  if (e.type === "close") {
    return (
      <div style={S.actRow}>
        <span style={{ ...S.actIcon, color: "var(--inbound)" }}>✕</span>
        <div style={{ flex: 1 }}>
          <div style={S.actRowTitle}>Channel closed · {e.peer}</div>
          <div style={S.actRowSub}>{fmtSats(e.returned)} sats returned on-chain · channel now inactive</div>
        </div>
        <span style={S.actTime}>{timeAgo(e.ts)}</span>
      </div>
    );
  }
  return (
    <div style={S.actRow}>
      <span style={{ ...S.actIcon, color: "var(--ink)" }}>✎</span>
      <div style={{ flex: 1 }}>
        <div style={S.actRowTitle}>Fee updated · {e.peer}</div>
        <div style={S.actRowSub}>rate {e.fromPpm} → {e.toPpm} ppm · base {fmtSats(e.baseFeeMsat)} msat</div>
      </div>
      <span style={S.actTime}>{timeAgo(e.ts)}</span>
    </div>
  );
}

// The signature illustration: liquidity leaves the source, loops through the
// network (animated dots along the arc), and refills the target. Each side shows
// its before -> after split so you see both channels move toward 50/50.
function RebalanceFlow({ e }) {
  const ARC = "M 72 46 C 122 14, 198 14, 248 46";
  return (
    <svg viewBox="0 0 320 170" style={{ width: "100%", maxWidth: 480, display: "block", margin: "8px auto 4px" }}>
      <defs>
        <marker id="reArrow" markerWidth="8" markerHeight="8" refX="5" refY="3" orient="auto">
          <path d="M0,0 L6,3 L0,6 Z" fill={HEX.green} />
        </marker>
      </defs>

      <text x="160" y="11" textAnchor="middle" fill={HEX.dim} fontSize="8.5" letterSpacing="1" fontFamily={MONO}>
        ⚡ ROUTED THROUGH NETWORK
      </text>
      <path d={ARC} fill="none" stroke={HEX.hair} strokeWidth="1.5" strokeDasharray="3 3" markerEnd="url(#reArrow)" />

      {/* payment flowing source -> target */}
      {[0, 1, 2].map((i) => (
        <circle key={i} r="3" fill={HEX.green}>
          <animateMotion path={ARC} dur="1.7s" begin={`${i * 0.57}s`} repeatCount="indefinite" />
        </circle>
      ))}

      <text x="72" y="43" textAnchor="middle" fill={HEX.green} fontSize="8" fontFamily={MONO}>out</text>
      <text x="248" y="43" textAnchor="middle" fill={HEX.red} fontSize="8" fontFamily={MONO}>in</text>

      <ChannelMini x={12}  peer={e.sourcePeer} role="SOURCE" before={e.source.before} after={e.source.after} />
      <ChannelMini x={188} peer={e.targetPeer} role="TARGET" before={e.target.before} after={e.target.after} />

      {/* both channels hang off the same node — the sats leave and return to YOU */}
      <path d="M 14 146 L 14 151 L 306 151 L 306 146" fill="none" stroke={HEX.hair} strokeWidth="1.2" />
      <text x="160" y="164" textAnchor="middle" fill={HEX.dim} fontSize="8.5" fontFamily={MONO} letterSpacing="1.5">YOUR NODE</text>
    </svg>
  );
}

// One channel box inside the flow diagram, drawn in SVG local coords.
function ChannelMini({ x, peer, role, before, after }) {
  const Bar = ({ y, label, value, faded }) => (
    <>
      <text x="10" y={y - 2} fill={HEX.dim} fontSize="7.5" fontFamily={MONO} letterSpacing="0.5">{label}</text>
      <text x="110" y={y - 2} textAnchor="end" fill={HEX.ink} fontSize="8.5" fontFamily={MONO}>{value}%</text>
      <rect x="10" y={y} width="100" height="6" rx="2" fill="rgba(255,92,108,.30)" />
      <rect x="10" y={y} width={Math.max(0, Math.min(100, value))} height="6" rx="2" fill={HEX.green} opacity={faded ? 0.5 : 1} />
      <line x1="60" y1={y - 1} x2="60" y2={y + 7} stroke="rgba(232,237,242,.4)" strokeWidth="1" />
    </>
  );
  return (
    <g transform={`translate(${x},48)`}>
      <rect x="0" y="0" width="120" height="92" rx="9" fill={HEX.surf} stroke={HEX.hair} strokeWidth="1" />
      <text x="10" y="20" fill={HEX.ink} fontSize="11.5" fontWeight="600">{peer}</text>
      <text x="10" y="33" fill={HEX.dim} fontSize="8" fontFamily={MONO} letterSpacing="1">{role}</text>
      <Bar y={52} label="BEFORE" value={before} faded />
      <Bar y={76} label="AFTER"  value={after} />
    </g>
  );
}

// ── tag tones ───────────────────────────────────────────────────
const tagTone = (tone) =>
  ({
    good: { color: "var(--signal)",  borderColor: "rgba(0,224,138,.3)",  background: "rgba(0,224,138,.08)" },
    warn: { color: "var(--inbound)", borderColor: "rgba(255,92,108,.3)", background: "rgba(255,92,108,.08)" },
    soft: { color: "#E0B341",        borderColor: "rgba(224,179,65,.3)", background: "rgba(224,179,65,.08)" },
    dead: { color: "var(--ink-dim)", borderColor: "var(--hairline)",     background: "transparent" },
  }[tone]);

const navStyle = (active) => ({
  ...S.navBtn,
  color:      active ? "var(--ink)"      : "var(--ink-dim)",
  background: active ? "var(--surface-2)" : "transparent",
  borderLeft: active ? "2px solid var(--signal)" : "2px solid transparent",
});
const sortBtn = (active) => ({
  ...S.sortBtn,
  color:       active ? "var(--void)"    : "var(--ink-dim)",
  background:  active ? "var(--signal)"  : "transparent",
  borderColor: active ? "var(--signal)"  : "var(--hairline)",
});
const actionStyle = (disabled) => ({
  ...S.dActionGhost,
  opacity: disabled ? 0.4 : 1,
  cursor:  disabled ? "default" : "pointer",
});

// ── Styles ──────────────────────────────────────────────────────
const CSSVARS = `
  :root{
    --void:#0A0C0F; --surface:#12161B; --surface-2:#1A1F26; --hairline:#232A33;
    --signal:#00E08A; --inbound:#FF5C6C; --ink:#E8EDF2; --ink-dim:#8A95A3;
  }
  *{box-sizing:border-box;}
  ::selection{background:rgba(0,224,138,.25);}
  @keyframes spin { to { transform: rotate(360deg); } }
`;
const MONO = "'SF Mono','JetBrains Mono','Fira Code',ui-monospace,Menlo,monospace";
const SANS = "'Inter',-apple-system,system-ui,sans-serif";

const S = {
  app:       { display: "flex", minHeight: 560, background: "var(--void)", color: "var(--ink)", fontFamily: SANS, borderRadius: 14, overflow: "hidden", border: "1px solid var(--hairline)" },
  sidebar:   { width: 210, flexShrink: 0, background: "var(--surface)", borderRight: "1px solid var(--hairline)", padding: "22px 0", display: "flex", flexDirection: "column" },
  brand:     { display: "flex", alignItems: "center", gap: 11, padding: "0 22px 26px" },
  brandMark: { width: 34, height: 34, borderRadius: 9, background: "var(--signal)", color: "var(--void)", display: "grid", placeItems: "center", fontSize: 18, fontWeight: 700 },
  brandName: { fontWeight: 700, letterSpacing: 1.5, fontSize: 15 },
  brandSub:  { fontSize: 10, color: "var(--ink-dim)", letterSpacing: 1, textTransform: "uppercase" },
  nav:       { display: "flex", flexDirection: "column", gap: 2, padding: "0 12px" },
  navBtn:    { textAlign: "left", padding: "11px 14px", borderRadius: 0, border: "none", fontSize: 13.5, fontWeight: 500, cursor: "pointer", fontFamily: SANS, transition: "all .15s" },
  legend:    { marginTop: "auto", padding: "18px 22px 0", display: "flex", flexDirection: "column", gap: 9, fontSize: 11, color: "var(--ink-dim)" },
  legendRow: { display: "flex", alignItems: "center", gap: 8 },
  dot:       { width: 9, height: 9, borderRadius: 3, display: "inline-block" },

  main:      { flex: 1, padding: "30px 36px", overflowY: "auto" },
  head:      { marginBottom: 24, display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 12 },
  h1:        { fontSize: 26, fontWeight: 650, margin: 0, letterSpacing: -0.5 },
  lede:      { margin: "6px 0 0", color: "var(--ink-dim)", fontSize: 13 },

  stateCenter: { display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: 300, gap: 10, color: "var(--inbound)" },
  spinner:     { width: 36, height: 36, border: "3px solid var(--hairline)", borderTopColor: "var(--signal)", borderRadius: "50%", animation: "spin 0.8s linear infinite" },

  statGrid:  { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 12, marginBottom: 22 },
  statCard:  { background: "var(--surface)", border: "1px solid var(--hairline)", borderRadius: 11, padding: "16px 18px" },
  statLabel: { fontSize: 11, color: "var(--ink-dim)", textTransform: "uppercase", letterSpacing: 0.7 },
  statValue: { fontSize: 28, fontWeight: 600, fontFamily: MONO, margin: "6px 0 2px" },
  statSub:   { fontSize: 11.5, color: "var(--ink-dim)" },

  panel:       { background: "var(--surface)", border: "1px solid var(--hairline)", borderRadius: 12, padding: 20, marginBottom: 18 },
  panelTitle:  { fontSize: 12, color: "var(--ink-dim)", textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 14 },
  splitLabels: { display: "flex", justifyContent: "space-between", marginTop: 10, fontSize: 12, fontFamily: MONO },

  attnRow:  { display: "flex", alignItems: "center", gap: 12, padding: "9px 0", borderTop: "1px solid var(--hairline)" },
  attnPeer: { flex: "0 0 130px", fontSize: 13.5, fontWeight: 500 },

  barWrap:      { position: "relative", width: "100%", display: "flex", borderRadius: 4, overflow: "hidden", background: "var(--surface-2)" },
  barLocal:     { background: "var(--signal)", height: "100%" },
  barRemote:    { background: "var(--inbound)", height: "100%", opacity: 0.85 },
  barCenterTick:{ position: "absolute", left: "50%", top: -2, bottom: -2, width: 1, background: "rgba(232,237,242,.35)", transform: "translateX(-50%)" },

  sortRow:   { display: "flex", alignItems: "center", gap: 6 },
  sortLabel: { fontSize: 11, color: "var(--ink-dim)", textTransform: "uppercase", letterSpacing: 0.8, marginRight: 4 },
  sortBtn:   { fontSize: 12, padding: "5px 11px", borderRadius: 7, border: "1px solid", cursor: "pointer", fontFamily: MONO, transition: "all .15s" },

  tableHead:  { display: "flex", alignItems: "center", padding: "0 14px 10px", fontSize: 11, color: "var(--ink-dim)", textTransform: "uppercase", letterSpacing: 0.6, borderBottom: "1px solid var(--hairline)" },
  row:        { display: "flex", alignItems: "center", padding: "14px 14px", borderBottom: "1px solid var(--hairline)", transition: "background .15s" },
  rowPeer:    { fontSize: 14, fontWeight: 550 },
  rowId:      { fontSize: 10.5, color: "var(--ink-dim)", fontFamily: MONO, marginTop: 2 },
  rowBalNums: { display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 5, fontSize: 11, fontFamily: MONO },
  mono:       { fontFamily: MONO, fontSize: 13 },
  ppm:        { fontSize: 9, color: "var(--ink-dim)", marginLeft: 2 },
  tag:        { fontSize: 10.5, fontWeight: 600, padding: "4px 9px", borderRadius: 6, border: "1px solid", letterSpacing: 0.3, whiteSpace: "nowrap" },

  scrim:  { position: "absolute", inset: 0, background: "rgba(5,7,9,.55)", backdropFilter: "blur(1px)", zIndex: 5 },
  detail: { position: "absolute", top: 0, right: 0, bottom: 0, width: 340, background: "var(--surface)", borderLeft: "1px solid var(--hairline)", padding: "24px 22px", overflowY: "auto", zIndex: 6, boxShadow: "-20px 0 40px rgba(0,0,0,.35)" },
  dHead:  { display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 18 },
  dPeer:  { fontSize: 19, fontWeight: 650, letterSpacing: -0.3 },
  dClose: { background: "transparent", border: "1px solid var(--hairline)", color: "var(--ink-dim)", width: 28, height: 28, borderRadius: 7, cursor: "pointer", fontSize: 13, flexShrink: 0 },
  dSplit: { display: "flex", justifyContent: "space-between", marginTop: 9, marginBottom: 4, fontSize: 11, fontFamily: MONO },
  dSection:    { fontSize: 10.5, color: "var(--ink-dim)", textTransform: "uppercase", letterSpacing: 0.9, marginTop: 22, marginBottom: 9, paddingBottom: 6, borderBottom: "1px solid var(--hairline)" },
  dField:      { display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 14, padding: "6px 0" },
  dLabel:      { fontSize: 12, color: "var(--ink-dim)", flexShrink: 0 },
  dActions:    { display: "flex", gap: 8, marginTop: 24 },
  dActionGhost:{ flex: 1, padding: "9px 0", background: "transparent", border: "1px solid var(--hairline)", color: "var(--ink)", borderRadius: 8, fontSize: 12, fontWeight: 500, cursor: "pointer", fontFamily: SANS },
  dHint:       { fontSize: 10.5, color: "var(--ink-dim)", marginTop: 12, textAlign: "center", fontStyle: "italic" },

  confirmCard:  { marginTop: 24, background: "var(--surface-2)", border: "1px solid var(--hairline)", borderRadius: 10, padding: 16 },
  confirmTitle: { fontSize: 13.5, fontWeight: 600, marginBottom: 8 },
  confirmBody:  { fontSize: 12, color: "var(--ink-dim)", lineHeight: 1.6, marginBottom: 14 },
  confirmRow:   { display: "flex", gap: 8 },
  btnCancel:    { flex: 1, padding: "9px 0", background: "transparent", border: "1px solid var(--hairline)", color: "var(--ink)", borderRadius: 8, fontSize: 12, fontWeight: 500, cursor: "pointer", fontFamily: SANS },
  btnPrimary:   { flex: 1, padding: "9px 0", background: "var(--signal)", border: "1px solid var(--signal)", color: "var(--void)", borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: SANS },
  btnDanger:    { flex: 1, padding: "9px 0", background: "var(--inbound)", border: "1px solid var(--inbound)", color: "var(--void)", borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: SANS },
  feeLabel:     { display: "flex", flexDirection: "column", gap: 5, fontSize: 11, color: "var(--ink-dim)", marginBottom: 12 },
  feeInput:     { background: "var(--void)", border: "1px solid var(--hairline)", borderRadius: 7, padding: "8px 10px", color: "var(--ink)", fontSize: 13, fontFamily: MONO, outline: "none" },
  progressCard: { marginTop: 24, background: "var(--surface-2)", border: "1px solid var(--hairline)", borderRadius: 10, padding: "16px", display: "flex", alignItems: "center", gap: 12, color: "var(--ink)" },
  spinnerSm:    { width: 18, height: 18, flexShrink: 0, border: "2px solid var(--hairline)", borderTopColor: "var(--signal)", borderRadius: "50%", animation: "spin 0.8s linear infinite" },
  toast:        { marginTop: 12, background: "rgba(0,224,138,.1)", border: "1px solid rgba(0,224,138,.3)", color: "var(--signal)", borderRadius: 8, padding: "9px 12px", fontSize: 12, fontWeight: 500, textAlign: "center" },

  actCard:     { background: "var(--surface)", border: "1px solid var(--hairline)", borderRadius: 12, padding: "16px 18px", marginBottom: 14 },
  actHead:     { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 },
  actTitle:    { fontSize: 13.5, fontWeight: 650, display: "flex", alignItems: "center", gap: 7 },
  actTime:     { fontSize: 11, color: "var(--ink-dim)", fontFamily: MONO },
  actSummary:  { fontSize: 12, color: "var(--ink-dim)", textAlign: "center", marginTop: 6, lineHeight: 1.5 },
  actRow:      { display: "flex", alignItems: "center", gap: 12, background: "var(--surface)", border: "1px solid var(--hairline)", borderRadius: 10, padding: "12px 16px", marginBottom: 10 },
  actIcon:     { fontSize: 14, flex: "0 0 auto", width: 18, textAlign: "center" },
  actRowTitle: { fontSize: 13, fontWeight: 600 },
  actRowSub:   { fontSize: 11.5, color: "var(--ink-dim)", marginTop: 2 },
};
