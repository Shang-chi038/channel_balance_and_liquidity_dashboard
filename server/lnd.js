import https from 'https';
import { readFileSync } from 'fs';

let _cert = null;
let _macaroon = null;

function getCert() {
  if (_cert !== null) return _cert;
  if (process.env.LND_TLS_CERT_PATH) {
    _cert = readFileSync(process.env.LND_TLS_CERT_PATH);
  } else if (process.env.LND_TLS_CERT) {
    _cert = Buffer.from(process.env.LND_TLS_CERT, 'base64').toString('utf8');
  } else {
    _cert = false; // fall back to disabled verification (Polar localhost dev)
  }
  return _cert;
}

function getMacaroon() {
  if (_macaroon !== null) return _macaroon;
  if (process.env.LND_MACAROON_HEX) {
    _macaroon = process.env.LND_MACAROON_HEX;
  } else if (process.env.LND_MACAROON_PATH) {
    _macaroon = readFileSync(process.env.LND_MACAROON_PATH).toString('hex');
  } else {
    _macaroon = '';
  }
  return _macaroon;
}

export function get(path) {
  const cert = getCert();
  const host = process.env.LND_HOST || 'localhost';
  const port = parseInt(process.env.LND_PORT || '8080', 10);

  return new Promise((resolve, reject) => {
    const options = {
      hostname: host,
      port,
      path,
      method: 'GET',
      headers: { 'Grpc-Metadata-macaroon': getMacaroon() },
      ...(cert
        ? { ca: cert }
        : process.env.LND_INSECURE === 'true'
          ? { rejectUnauthorized: false }
          : {}),
    };

    const req = https.request(options, (res) => {
      let raw = '';
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        if (res.statusCode >= 400) {
          reject(new Error(`LND ${res.statusCode}: ${raw.slice(0, 300)}`));
          return;
        }
        try {
          resolve(JSON.parse(raw));
        } catch {
          reject(new Error(`JSON parse error: ${raw.slice(0, 200)}`));
        }
      });
    });

    req.on('error', (err) => reject(new Error(`Connection error: ${err.message}`)));
    req.end();
  });
}
