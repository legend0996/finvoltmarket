import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { pool } from '../db/index.js';

export function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return res.status(401).json({ error: 'Authentication required' });
  try {
    req.user = jwt.verify(header.slice(7), config.jwtSecret);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) return res.status(403).json({ error: 'Forbidden' });
    next();
  };
}

export async function requireActiveAccount(req, res, next) {
  const result = await pool.query('SELECT status FROM users WHERE id = $1', [req.user.id]);
  if (!result.rowCount) return res.status(403).json({ error: 'Account unavailable' });
  if (result.rows[0].status === 'banned') return res.status(403).json({ error: 'Account banned' });
  if (result.rows[0].status !== 'active') return res.status(403).json({ error: 'Account is suspended or unavailable' });
  next();
}
