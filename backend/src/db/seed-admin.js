import bcrypt from 'bcryptjs';
import { pool } from './index.js';

const username = process.env.SEED_ADMIN_USERNAME || 'admin';
const email = (process.env.SEED_ADMIN_EMAIL || 'admin@example.com').toLowerCase();
const whatsapp_phone = (process.env.SEED_ADMIN_PHONE || '254700000000').replace(/\D/g, '');
const password = process.env.SEED_ADMIN_PASSWORD || 'Admin1234!';
const password_hash = await bcrypt.hash(password, 12);

const existing = await pool.query('SELECT id FROM users WHERE LOWER(username)=LOWER($1) OR LOWER(email)=LOWER($2)', [username, email]);
if (existing.rowCount) {
  await pool.query(`UPDATE users SET username=$1,email=$2,whatsapp_phone=$3,password_hash=$4,role='admin',status='active',updated_at=NOW() WHERE id=$5`, [username.trim(), email, whatsapp_phone, password_hash, existing.rows[0].id]);
} else {
  await pool.query(`INSERT INTO users (username,email,whatsapp_phone,password_hash,role)
    VALUES ($1,$2,$3,$4,'admin')`, [username.trim(), email, whatsapp_phone, password_hash]);
}

console.log(`Seeded admin ${email}`);
await pool.end();
