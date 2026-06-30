import React, { useState, useMemo, useEffect, useCallback } from "react";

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

export default function LightningDashboard() {
  const [tab, setTab] = useState("overview");
  const [sort, setSort] = useState("imbalance");
  const [selected, setSelected] = useState(null);
  const [channels, setChannels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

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
        ) : (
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
                  onClick={() => setSelected(c)}
                  style={{ ...S.row, opacity: c.active ? 1 : 0.55, cursor: "pointer", background: selected?.id === c.id ? "var(--surface)" : "transparent" }}
                >
                  <div style={{ flex: "0 0 160px" }}>
                    <div style={S.rowPeer}>{c.peer}</div>
                    <div style={S.rowId}>{c.id}</div>
                  </div>
                  <div style={{ flex: 1, paddingRight: 16 }}>
                    <LiquidityBar local={c.local} remote={c.remote} capacity={c.capacity} />
                    <div style={S.rowBalNums}>
                      <span style={{ color: "var(--signal)" }}>{fmtCompact(c.local)}</span>
                      <span style={{ color: "var(--ink-dim)", fontSize: 10 }}>
                        {(c.local / Math.max(c.remote, 1)).toFixed(2)} : 1
                      </span>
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
        )}
      </main>

      {selected && <ChannelDetail channel={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

// ── Channel detail panel ────────────────────────────────────────
function ChannelDetail({ channel: c, onClose }) {
  const h = healthOf(c);
  const sendable = Math.max(c.local - c.reserve, 0);
  const localPct  = ((c.local / c.capacity) * 100).toFixed(1);
  const remotePct = ((c.remote / c.capacity) * 100).toFixed(1);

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
      <div style={S.scrim} onClick={onClose} />
      <aside style={S.detail}>
        <div style={S.dHead}>
          <div>
            <div style={S.dPeer}>{c.peer}</div>
            <div style={{ ...S.tag, ...tagTone(h.tone), display: "inline-block", marginTop: 6 }}>{h.label}</div>
          </div>
          <button onClick={onClose} style={S.dClose}>✕</button>
        </div>

        <LiquidityBar local={c.local} remote={c.remote} capacity={c.capacity} height={22} />
        <div style={S.dSplit}>
          <span style={{ color: "var(--signal)" }}>{localPct}% out</span>
          <span style={{ color: "var(--ink-dim)" }}>{(c.local / Math.max(c.remote, 1)).toFixed(2)} : 1</span>
          <span style={{ color: "var(--inbound)" }}>{remotePct}% in</span>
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

        <div style={S.dActions}>
          <button style={S.dActionGhost}>Edit fee</button>
          <button style={S.dActionGhost}>Rebalance</button>
          <button style={{ ...S.dActionGhost, color: "var(--inbound)", borderColor: "rgba(255,92,108,.3)" }}>Close</button>
        </div>
        <div style={S.dHint}>Actions are stubs — wired up once a live node is connected.</div>
      </aside>
    </>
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
};
