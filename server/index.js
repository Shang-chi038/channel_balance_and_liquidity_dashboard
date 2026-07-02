import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { get as lndGet } from './lnd.js';
import { mockChannels, mockBalance, mockAlias } from './mock.js';

// 'mock' serves synthetic demo data (default, deploy-friendly); 'lnd' talks to a
// real node. Same endpoints either way, so the frontend never changes.
const DATA_SOURCE = process.env.DATA_SOURCE || 'mock';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(cors());
app.use(express.json());

// Lets the frontend know it's in demo mode so it can run actions optimistically.
app.get('/api/config', (req, res) => {
  res.json({ demo: DATA_SOURCE === 'mock' });
});

// LND uint64 chan_id -> human-readable SCID (blockxhashxoutput)
function chanIdToScid(chanId) {
  const n = BigInt(chanId);
  const block = Number(n >> 40n);
  const tx = Number((n >> 16n) & BigInt(0xFFFFFF));
  const output = Number(n & BigInt(0xFFFF));
  return `${block}x${tx}x${output}`;
}

function shortenPubkey(pk) {
  return pk ? `${pk.slice(0, 8)}…${pk.slice(-6)}` : 'Unknown';
}

function mapChannel(ch, aliasCache) {
  const capacity = parseInt(ch.capacity, 10);
  const local = parseInt(ch.local_balance, 10);
  const remote = parseInt(ch.remote_balance, 10);
  // local_chan_reserve_sat exists in older LND; newer versions nest it under local_constraints
  const reserve = parseInt(
    ch.local_chan_reserve_sat ?? ch.local_constraints?.chan_reserve_sat ?? '0',
    10
  );
  const uptime = parseInt(ch.uptime || '0', 10);
  const lifetime = parseInt(ch.lifetime || '1', 10);

  return {
    id: chanIdToScid(ch.chan_id),
    peer: aliasCache[ch.remote_pubkey] || shortenPubkey(ch.remote_pubkey),
    pubkey: ch.remote_pubkey,
    capacity,
    local,
    remote,
    active: !!ch.active,
    feePpm: 0,       // Phase 2: pull from /v1/graph/edge/:chan_id
    baseFeeMsat: 0,
    reserve,
    private: !!ch.private,
    uptime: lifetime > 0 ? uptime / lifetime : 0,
  };
}

// GET /api/channels — listchannels + inline alias resolution
app.get('/api/channels', async (req, res) => {
  if (DATA_SOURCE === 'mock') {
    return res.json(mockChannels());
  }
  try {
    const data = await lndGet('/v1/channels');
    const channels = data.channels || [];

    // Resolve peer aliases in parallel; fall back to shortened pubkey on error
    const pubkeys = [...new Set(channels.map((c) => c.remote_pubkey))];
    const aliasCache = {};
    await Promise.allSettled(
      pubkeys.map(async (pk) => {
        try {
          const info = await lndGet(`/v1/graph/node/${pk}`);
          aliasCache[pk] = info?.node?.alias || shortenPubkey(pk);
        } catch {
          aliasCache[pk] = shortenPubkey(pk);
        }
      })
    );

    res.json(channels.map((ch) => mapChannel(ch, aliasCache)));
  } catch (err) {
    console.error('GET /api/channels:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/balance — channelbalance (node-wide totals, cross-check vs. channel list)
app.get('/api/balance', async (req, res) => {
  if (DATA_SOURCE === 'mock') {
    return res.json(mockBalance());
  }
  try {
    const data = await lndGet('/v1/balance/channels');
    res.json({
      local: parseInt(data.local_balance?.sat ?? data.balance ?? '0', 10),
      remote: parseInt(data.remote_balance?.sat ?? '0', 10),
    });
  } catch (err) {
    console.error('GET /api/balance:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/node/:pubkey — getnodeinfo (alias lookup)
app.get('/api/node/:pubkey', async (req, res) => {
  if (DATA_SOURCE === 'mock') {
    return res.json({ alias: mockAlias(req.params.pubkey) });
  }
  try {
    const data = await lndGet(`/v1/graph/node/${req.params.pubkey}`);
    res.json({ alias: data?.node?.alias || null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Serve Vite build in production
if (process.env.NODE_ENV === 'production') {
  const dist = join(__dirname, '..', 'dist');
  app.use(express.static(dist));
  app.get('*', (req, res) => res.sendFile(join(dist, 'index.html')));
}

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`API server: http://localhost:${PORT}`);
  if (DATA_SOURCE === 'mock') {
    console.log('Data source: mock — serving synthetic demo channels');
  } else {
    const hasCredentials =
      process.env.LND_MACAROON_PATH || process.env.LND_MACAROON_HEX;
    console.log(
      `Data source: lnd — ${process.env.LND_HOST || 'localhost'}:${process.env.LND_PORT || '8080'}${hasCredentials ? '' : '  ⚠  no macaroon set — requests will fail'}`
    );
  }
});
