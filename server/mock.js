// Synthetic node data for the deployed demo (DATA_SOURCE=mock).
//
// These objects are already in the shape the frontend expects from
// /api/channels — the same fields server/index.js's mapChannel() produces from
// real LND — so the UI can't tell the difference between this and a live node.
//
// The four channels deliberately cover every state the dashboard is built to
// surface: drained outbound, drained inbound, balanced, and inactive. Peer
// aliases/pubkeys are real public nodes purely so the demo reads as authentic.

export const MOCK_CHANNELS = [
  {
    // Drained outbound — almost all remote. Can receive, can't send.
    // This is the natural target for a "Rebalance" in the demo.
    id: '812345x1420x1',
    peer: 'ACINQ',
    pubkey: '03864ef025fde8fb587d989186ce6a4a186895ee44a926bfc370e2c366597a3f8f',
    capacity: 5_000_000,
    local: 250_000,
    remote: 4_750_000,
    active: true,
    feePpm: 450,
    baseFeeMsat: 1000,
    reserve: 50_000,
    private: false,
    uptime: 0.997,
  },
  {
    // Drained inbound — almost all local. Can send, can't receive.
    // Holds the excess liquidity a rebalance pulls from.
    id: '799001x778x0',
    peer: 'Kraken 🐙',
    pubkey: '02f1a8c87607f415c8f22c00593002775941dea48869ce23096af27b0cfdcc0b69',
    capacity: 5_000_000,
    local: 4_800_000,
    remote: 200_000,
    active: true,
    feePpm: 200,
    baseFeeMsat: 0,
    reserve: 50_000,
    private: false,
    uptime: 0.999,
  },
  {
    // Balanced — the healthy one, routes both ways.
    id: '803456x210x1',
    peer: 'WalletOfSatoshi',
    pubkey: '035e4ff418fc8b5554c5d9eea66396c227bd429a3251c8cbc711002ba215bfc226',
    capacity: 5_000_000,
    local: 2_550_000,
    remote: 2_450_000,
    active: true,
    feePpm: 350,
    baseFeeMsat: 1000,
    reserve: 50_000,
    private: false,
    uptime: 0.998,
  },
  {
    // Inactive — offline peer. Shows the dead state + populates "Needs attention".
    id: '788120x455x0',
    peer: 'Bitfinex',
    pubkey: '033d8656219478701227199cbd6f670335c8d408a92ae88b962c49d4dc0e83e025',
    capacity: 3_000_000,
    local: 1_400_000,
    remote: 1_600_000,
    active: false,
    feePpm: 500,
    baseFeeMsat: 1000,
    reserve: 30_000,
    private: false,
    uptime: 0.62,
  },
];

// Fresh copy per call so nothing can accidentally mutate the seed. State lives
// in the browser for the demo, so every request returns the pristine picture.
export function mockChannels() {
  return MOCK_CHANNELS.map((c) => ({ ...c }));
}

export function mockBalance() {
  return {
    local: MOCK_CHANNELS.reduce((s, c) => s + c.local, 0),
    remote: MOCK_CHANNELS.reduce((s, c) => s + c.remote, 0),
  };
}

export function mockAlias(pubkey) {
  const found = MOCK_CHANNELS.find((c) => c.pubkey === pubkey);
  return found ? found.peer : null;
}
