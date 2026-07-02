// Vercel serverless function — GET /api/balance
import { mockBalance } from '../server/mock.js';

export default function handler(req, res) {
  res.status(200).json(mockBalance());
}
