import { pool } from '../db/index.js';

export async function listCaptions(req,res) {
  const result=await pool.query('SELECT id,caption,created_at,updated_at FROM user_captions WHERE user_id=$1 ORDER BY created_at DESC',[req.user.id]);
  res.json(result.rows);
}
export async function createCaption(req,res) {
  const caption=String(req.body.caption||'').trim();
  if(!caption)return res.status(400).json({error:'Caption text is required'});
  const result=await pool.query('INSERT INTO user_captions(user_id,caption) VALUES($1,$2) RETURNING id,caption,created_at,updated_at',[req.user.id,caption]);
  res.status(201).json(result.rows[0]);
}
export async function updateCaption(req,res) {
  const caption=String(req.body.caption||'').trim();
  if(!caption)return res.status(400).json({error:'Caption text is required'});
  const result=await pool.query('UPDATE user_captions SET caption=$1,updated_at=NOW() WHERE id=$2 AND user_id=$3 RETURNING id,caption,created_at,updated_at',[caption,req.params.id,req.user.id]);
  if(!result.rowCount)return res.status(404).json({error:'Caption not found'});
  res.json(result.rows[0]);
}
export async function deleteCaption(req,res) {
  const result=await pool.query('DELETE FROM user_captions WHERE id=$1 AND user_id=$2 RETURNING id',[req.params.id,req.user.id]);
  if(!result.rowCount)return res.status(404).json({error:'Caption not found'});
  res.json({deleted:true});
}
export async function getCaption(req,res) {
  const result=await pool.query('SELECT id,caption,created_at,updated_at FROM user_captions WHERE id=$1 AND user_id=$2',[req.params.id,req.user.id]);
  if(!result.rowCount)return res.status(404).json({error:'Caption not found'});
  res.json(result.rows[0]);
}
