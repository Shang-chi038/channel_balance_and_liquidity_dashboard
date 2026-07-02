// Vercel serverless function — GET /api/channels
// Reuses the same synthetic data the Express server serves in mock mode.
import { mockChannels } from '../server/mock.js';

export default function handler(req, res) {
  res.status(200).json(mockChannels());
}
