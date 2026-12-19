import { pool } from '../db/index.js';
import { disconnectWhatsApp } from '../services/whatsapp-service.js';
import { deleteCampaignImage } from '../services/r2Storage.js';

export async function stats(req,res) {
  const r=await pool.query(`SELECT
    (SELECT COUNT(*) FROM users)::int total_users,
    (SELECT COUNT(*) FROM whatsapp_sessions WHERE connection_status='connected')::int active_sessions,
    (SELECT COUNT(*) FROM campaigns)::int total_campaigns,
    (SELECT COUNT(*) FROM campaign_targets WHERE status='sent')::int sent_messages,
    (SELECT COUNT(*) FROM campaign_targets WHERE status='failed')::int failed_messages,
    COALESCE((SELECT SUM(amount) FROM mpesa_purchases WHERE payment_status='successful' AND confirmed_at::date=CURRENT_DATE AND purchase_type IN ('tokens','unlimited','group_tokens','group_unlimited')),0)::numeric(14,2) daily_revenue,
    (SELECT COUNT(*) FROM redeem_redemptions WHERE redeemed_at>=date_trunc('day',NOW()))::int daily_redeems,
    (SELECT COUNT(*) FROM redeem_redemptions WHERE redeemed_at>=date_trunc('week',NOW()))::int weekly_redeems,
    (SELECT COUNT(*) FROM redeem_redemptions WHERE redeemed_at>=date_trunc('month',NOW()))::int monthly_redeems`);
  res.json(r.rows[0]);
}
export async function listUsers(req,res) {
  const r=await pool.query(`SELECT u.id,u.username,u.email,u.whatsapp_phone,u.role,u.status,u.token_balance,u.unlimited_expires_at,u.group_extract_token_balance,u.group_extract_unlimited_expires_at,u.created_at,
    COALESCE(w.connection_status,'disconnected') whatsapp_status
    FROM users u LEFT JOIN whatsapp_sessions w ON w.user_id=u.id ORDER BY u.created_at DESC`);
  res.json(r.rows);
}
export async function setUserStatus(req,res) {
  if(!['active','suspended','banned'].includes(req.body.status))return res.status(400).json({error:'status must be active, suspended, or banned'});
  const r=await pool.query('UPDATE users SET status=$1,updated_at=NOW() WHERE id=$2 RETURNING id,username,email,status',[req.body.status,req.params.id]);
  if(!r.rowCount)return res.status(404).json({error:'User not found'});
  if(req.body.status==='banned')await disconnectWhatsApp(req.params.id).catch(()=>{});
  res.json(r.rows[0]);
}
export async function disconnectUser(req,res) { await disconnectWhatsApp(req.params.id); res.json({id:req.params.id,connection_status:'disconnected'}); }
export async function listCampaigns(req,res) {
  const r=await pool.query(`SELECT c.*,u.username,u.email,
    COUNT(t.id)::int target_count, COUNT(t.id) FILTER(WHERE t.status='sent')::int sent_count,
    COUNT(t.id) FILTER(WHERE t.status='failed')::int failed_count,COUNT(t.id) FILTER(WHERE t.status='pending')::int remaining_count
    FROM campaigns c JOIN users u ON u.id=c.user_id LEFT JOIN campaign_targets t ON t.campaign_id=c.id
    GROUP BY c.id,u.username,u.email ORDER BY c.created_at DESC`); res.json(r.rows);
}
export async function campaignLogs(req,res) {
  const r=await pool.query(`SELECT t.*,c.target_type,c.user_id,u.username FROM campaign_targets t
    JOIN campaigns c ON c.id=t.campaign_id JOIN users u ON u.id=c.user_id
    ORDER BY t.scheduled_at DESC LIMIT 1000`); res.json(r.rows);
}
export async function deleteCampaign(req,res) {
  const r=await pool.query('DELETE FROM campaigns WHERE id=$1 RETURNING image_key,photo_id',[req.params.id]);
  if(!r.rowCount)return res.status(404).json({error:'Campaign not found'});
  if(!r.rows[0].photo_id) await deleteCampaignImage(r.rows[0].image_key).catch((error)=>console.error('R2 cleanup failed:',error));
  res.json({deleted:true});
}
