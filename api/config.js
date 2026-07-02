// Vercel serverless function — GET /api/config
// On Vercel there's no persistent node, so this deploy is always the mock demo.
export default function handler(req, res) {
  res.status(200).json({ demo: (process.env.DATA_SOURCE || 'mock') === 'mock' });
}
