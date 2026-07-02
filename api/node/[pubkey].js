// Vercel serverless function — GET /api/node/:pubkey (alias lookup)
import { mockAlias } from '../../server/mock.js';

export default function handler(req, res) {
  res.status(200).json({ alias: mockAlias(req.query.pubkey) });
}
