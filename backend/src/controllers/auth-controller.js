import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from '../db/index.js';
import { config } from '../config.js';
import { validateRegistration, validatePassword } from '../utils/validation.js';
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';

export async function register(req, res) {
  const validation = validateRegistration(req.body);
  if (!validation.valid) return res.status(400).json({ error: 'Validation failed', fields: validation.errors });
  const { email, whatsapp_phone } = validation.data;
  const username = validation.data.username.toUpperCase();
  const password_hash = await bcrypt.hash(req.body.password, 12);
  const client=await pool.connect();
  let user;
  try {
    await client.query('BEGIN');
    const existing = await client.query(`SELECT id FROM users WHERE LOWER(username)=LOWER($1) OR LOWER(email)=LOWER($2)`, [username, email]);
    if (existing.rowCount) {await client.query('ROLLBACK');return res.status(409).json({ error: 'Username or email already exists' });}
    const result = await client.query(`INSERT INTO users (username,email,whatsapp_phone,password_hash,role,token_balance)
      VALUES ($1,$2,$3,$4,'client',20) RETURNING id,username,email,whatsapp_phone,role,status,token_balance,unlimited_expires_at,created_at`, [username,email,whatsapp_phone,password_hash]);
    user=result.rows[0];
    await client.query(`INSERT INTO token_ledger(user_id,amount,balance_after,transaction_type,description)
      VALUES($1,20,20,'registration_bonus','Free signup test tokens')`,[user.id]);
    await client.query('COMMIT');
  } catch(error) {
    await client.query('ROLLBACK').catch(()=>{});
    if(error.code==='23505')return res.status(409).json({error:'Username or email already exists'});
    throw error;
  } finally {client.release();}
  res.status(201).json({ user, token: issueToken(user) });
}

export async function login(req, res) {
  const identity = String(req.body.email || req.body.username || '').trim();
  const password = String(req.body.password || '');
  if (!identity || !password) return res.status(400).json({ error: 'Email/username and password are required' });
  const result = await pool.query(`SELECT * FROM users WHERE LOWER(email)=LOWER($1) OR LOWER(username)=LOWER($1)`, [identity]);
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) return res.status(401).json({ error: 'Invalid credentials' });
  if (user.status === 'banned') return res.status(403).json({ error: 'Account banned' });
  if (user.status !== 'active') return res.status(403).json({ error: 'Account is suspended' });
  res.json({ token: issueToken(user), user: publicUser(user) });
}

export function issueToken(user) {
  return jwt.sign({ id: user.id, role: user.role }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

export function publicUser(user) {
  return { id:user.id, username:user.username, email:user.email, whatsapp_phone:user.whatsapp_phone, role:user.role, status:user.status, token_balance:user.token_balance, unlimited_expires_at:user.unlimited_expires_at };
}

export async function forgotPassword(req,res) {
  const email=String(req.body.email||'').trim().toLowerCase();
  if(!email)return res.status(400).json({error:'Email is required'});
  const result=await pool.query('SELECT id,status FROM users WHERE LOWER(email)=LOWER($1)',[email]);
  if(!result.rowCount)return res.status(404).json({error:'No account found for that email'});
  if(result.rows[0].status==='banned')return res.status(403).json({error:'Account banned'});
  const code=Array.from({length:6},()=> 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[crypto.randomInt(26)]).join('');
  const codeHash=crypto.createHash('sha256').update(code).digest('hex');
  await pool.query('UPDATE users SET reset_code_hash=$1,reset_code_expires_at=NOW()+INTERVAL \'15 minutes\',updated_at=NOW() WHERE id=$2',[codeHash,result.rows[0].id]);
  if(!config.smtpHost||!config.smtpUser) {
    console.warn(`SMTP not configured. Password reset code for ${email}: ${code}`);
    return res.json({message:'If SMTP is configured, a reset code has been sent'});
  }
  const transporter=nodemailer.createTransport({host:config.smtpHost,port:config.smtpPort,secure:config.smtpSecure,auth:{user:config.smtpUser,pass:config.smtpPass}});
  await transporter.sendMail({from:config.smtpFrom||config.smtpUser,to:email,subject:'Finvoltmarketplace password reset code',text:`Your password reset code is ${code}. It expires in 15 minutes.`});
  res.json({message:'Reset code sent'});
}

export async function resetPassword(req,res) {
  const email=String(req.body.email||'').trim().toLowerCase();
  const code=String(req.body.code||'').trim().toUpperCase();
  const password=String(req.body.new_password||req.body.password||'');
  const confirm=String(req.body.confirm_password||password);
  if(!email||!/^[A-Z]{6}$/.test(code))return res.status(400).json({error:'Email and a valid 6-letter code are required'});
  if(password!==confirm)return res.status(400).json({error:'Passwords do not match'});
  if(!validatePassword(password).valid)return res.status(400).json({error:'Password needs 2 uppercase letters, 1 lowercase letter, 2–5 digits, and 1 special character'});
  const codeHash=crypto.createHash('sha256').update(code).digest('hex');
  const result=await pool.query('SELECT id,status FROM users WHERE LOWER(email)=LOWER($1) AND reset_code_hash=$2 AND reset_code_expires_at>NOW()',[email,codeHash]);
  if(!result.rowCount)return res.status(400).json({error:'Invalid or expired reset code'});
  if(result.rows[0].status==='banned')return res.status(403).json({error:'Account banned'});
  const password_hash=await bcrypt.hash(password,12);
  await pool.query('UPDATE users SET password_hash=$1,reset_code_hash=NULL,reset_code_expires_at=NULL,updated_at=NOW() WHERE id=$2',[password_hash,result.rows[0].id]);
  res.json({message:'Password reset successfully'});
}
