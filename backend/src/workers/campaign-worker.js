import { pool } from '../db/index.js';
import { sendCampaignMessage } from '../services/whatsapp-service.js';

export async function processDueTargets() {
  const client=await pool.connect();
  const insufficientCampaigns=new Set();
  try {
    await client.query('BEGIN');
    const r=await client.query(`SELECT t.*, c.user_id,c.caption,c.image_key,c.caption_mode,c.caption_ids,c.pacing_mode
      FROM campaign_targets t JOIN campaigns c ON c.id=t.campaign_id
      WHERE t.status='pending' AND t.scheduled_at<=NOW()
        AND (c.pacing_mode IN ('burst','batches') OR NOT EXISTS (
          SELECT 1 FROM campaign_targets prior
          WHERE prior.campaign_id=t.campaign_id AND prior.status='pending' AND prior.position<t.position
        ))
      ORDER BY t.scheduled_at, t.campaign_id, t.position LIMIT 20 FOR UPDATE SKIP LOCKED`);
    for(const target of r.rows) {
      if(insufficientCampaigns.has(target.campaign_id)) continue;
      await client.query("UPDATE campaigns SET status='processing',updated_at=NOW() WHERE id=$1 AND status='scheduled'",[target.campaign_id]);
      try {
        // Lock the wallet before delivery so concurrent campaign jobs cannot spend the same tokens.
        const wallet=await client.query('SELECT token_balance,unlimited_expires_at>clock_timestamp() AS unlimited_active FROM users WHERE id=$1 FOR UPDATE',[target.user_id]);
        if(!wallet.rowCount) throw new Error('Campaign owner was not found.');
        if(!wallet.rows[0].unlimited_active) {
          const pricing=await client.query('SELECT group_tokens,status_tokens,contact_tokens FROM billing_settings WHERE id=1');
          const kind=target.target_kind==='group'?'group':target.target_kind==='status'?'status':'contact';
          const cost=Number(pricing.rows[0]?.[`${kind}_tokens`] ?? (kind==='group'?2:1));
          if(Number(wallet.rows[0].token_balance)<cost) {
            const reason=`Campaign stopped for insufficient messaging balance. This ${kind} target requires ${cost} token(s); buy more messaging tokens or unlimited subscriptions to continue.`;
            await client.query(`UPDATE campaign_targets SET status='skipped_insufficient_balance',failure_reason=$1,updated_at=NOW() WHERE campaign_id=$2 AND status='pending'`,[reason,target.campaign_id]);
            insufficientCampaigns.add(target.campaign_id);
            console.warn('Campaign stopped for insufficient token balance:',{campaignId:target.campaign_id,userId:target.user_id,targetKind:kind,requiredTokens:cost,balance:wallet.rows[0].token_balance});
            continue;
          }
          if(cost>0) {
            const debited=await client.query('UPDATE users SET token_balance=token_balance-$1,updated_at=NOW() WHERE id=$2 AND token_balance >= $1 RETURNING token_balance',[cost,target.user_id]);
            if(!debited.rowCount) {
              const reason=`Campaign stopped for insufficient messaging balance. Buy more messaging tokens or unlimited subscriptions to continue.`;
              await client.query(`UPDATE campaign_targets SET status='skipped_insufficient_balance',failure_reason=$1,updated_at=NOW() WHERE campaign_id=$2 AND status='pending'`,[reason,target.campaign_id]);
              insufficientCampaigns.add(target.campaign_id);
              continue;
            }
            await client.query(`INSERT INTO token_ledger(user_id,amount,balance_after,transaction_type,reference_id,description)
              VALUES($1,$2,$3,'campaign_send',$4,$5)`,[target.user_id,-cost,debited.rows[0].token_balance,target.id,`Campaign target ${target.position} (${kind})`]);
          }
        }
        let deliveryCaption=target.caption;
        if(target.caption_mode==='random_library'){
          const captions=await client.query('SELECT id,caption FROM user_captions WHERE user_id=$1 AND id=ANY($2::uuid[])',[target.user_id,target.caption_ids||[]]);
          if(!captions.rowCount)throw new Error('Random caption library is empty; add captions and edit this campaign');
          const previous=await client.query(`SELECT caption_override FROM campaign_targets
            WHERE campaign_id=$1 AND status='sent' AND caption_override IS NOT NULL
            ORDER BY sent_at DESC LIMIT 1`,[target.campaign_id]);
          const lastCaption=previous.rows[0]?.caption_override;
          const alternatives=captions.rows.filter(row=>row.caption!==lastCaption);
          const poolCaptions=alternatives.length?alternatives:captions.rows;
          deliveryCaption=poolCaptions[Math.floor(Math.random()*poolCaptions.length)].caption;
          await client.query('UPDATE campaign_targets SET caption_override=$1 WHERE id=$2',[deliveryCaption,target.id]);
        }
        await sendCampaignMessage(target.user_id,target.target_id,target.target_kind,target.image_key,deliveryCaption);
        await client.query(`UPDATE campaign_targets SET status='sent',sent_at=NOW(),attempts=attempts+1,updated_at=NOW(),failure_reason=NULL WHERE id=$1`,[target.id]);
        console.info('Campaign target delivered:',{campaignId:target.campaign_id,targetKind:target.target_kind,targetName:target.target_name,position:target.position});
      } catch(error) {
        await client.query(`UPDATE campaign_targets SET status='failed',failure_reason=$1,attempts=attempts+1,updated_at=NOW() WHERE id=$2`,[error.message?.slice(0,2000)||'Delivery failed',target.id]);
        console.error('Campaign target delivery failed:',{campaignId:target.campaign_id,targetKind:target.target_kind,targetName:target.target_name,position:target.position,error:error.message});
      }
    }
    await client.query('COMMIT');
    const campaignIds=[...new Set(r.rows.map(target=>target.campaign_id))];
    for(const campaignId of campaignIds) {
      await pool.query(`UPDATE campaigns SET status='completed',updated_at=NOW()
        WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM campaign_targets WHERE campaign_id=$1 AND status='pending')`,[campaignId]);
    }
  } catch(error) {
    await client.query('ROLLBACK');
    console.error('Campaign worker transaction failed:',error);
  } finally { client.release(); }
}

export function startCampaignWorker(intervalMs=1_000) {
  processDueTargets().catch(console.error);
  return setInterval(()=>processDueTargets().catch(console.error),intervalMs);
}

if (process.argv[1]?.endsWith('campaign-worker.js')) {
  startCampaignWorker();
  console.log('Campaign worker started');
}
