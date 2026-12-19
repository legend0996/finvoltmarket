import fs from 'node:fs';
import QRCode from 'qrcode';
import { pool } from '../db/index.js';
import { normalizePhone, validatePassword } from '../utils/validation.js';
import { connectWhatsApp, getWhatsAppStatus, getGroups, syncGroups, requestPairingCode, disconnectWhatsApp, getSocket, getCachedPushName } from '../services/whatsapp-service.js';
import bcrypt from 'bcryptjs';
import { listUserPhotos, saveUserPhoto, removeUserPhoto } from '../services/photoLibrary.js';

export async function getProfile(req,res) {
  const r=await pool.query('SELECT id,username,email,whatsapp_phone,status,created_at FROM users WHERE id=$1',[req.user.id]);
  if (!r.rowCount) return res.status(404).json({error:'User not found'});
  res.json(r.rows[0]);
}

export async function updateProfile(req,res) {
  const username=req.body.username?.trim().toUpperCase(); const email=req.body.email?.trim().toLowerCase(); const phone=normalizePhone(req.body.whatsapp_phone);
  if (username && username.length>50) return res.status(400).json({error:'Invalid username'});
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({error:'Invalid email'});
  if (phone && !/^\d{7,15}$/.test(phone)) return res.status(400).json({error:'Invalid WhatsApp phone'});
  const r=await pool.query(`UPDATE users SET username=COALESCE($1,username),email=COALESCE($2,email),whatsapp_phone=COALESCE($3,whatsapp_phone),updated_at=NOW()
    WHERE id=$4 RETURNING id,username,email,whatsapp_phone,status`,[username||null,email||null,phone||null,req.user.id]);
  res.json(r.rows[0]);
}

export async function whatsappStatus(req,res) {
  const status=await getWhatsAppStatus(req.user.id);
  const qrDataUrl=status.qr_text?await QRCode.toDataURL(status.qr_text):null;
  res.json({...status,qrDataUrl});
}

export async function startWhatsApp(req,res) {
  const r=await pool.query('SELECT whatsapp_phone FROM users WHERE id=$1',[req.user.id]);
  const phone=r.rows[0]?.whatsapp_phone;
  try {
    await connectWhatsApp(req.user.id,phone,{fresh:true});
    const status=await getWhatsAppStatus(req.user.id);
    const qrDataUrl=status.qr_text ? await QRCode.toDataURL(status.qr_text) : null;
    res.json({...status, qrDataUrl});
  } catch(error) {
    res.status(error.status||502).json({error:error.message||'Could not start a fresh WhatsApp QR attempt.'});
  }
}

export async function getPairingCode(req,res) {
  const profile=await pool.query('SELECT whatsapp_phone FROM users WHERE id=$1',[req.user.id]);
  const profilePhone=normalizePhone(profile.rows[0]?.whatsapp_phone);
  const requestedPhone=normalizePhone(req.body?.whatsapp_phone||profilePhone);
  if(!/^\d{7,15}$/.test(requestedPhone))return res.status(400).json({error:'Enter a valid international number, for example 254712345678.'});
  if(profilePhone&&requestedPhone!==profilePhone)return res.status(400).json({error:'This number does not match your profile WhatsApp number. Update your profile first, then request a new code.'});
  try {
    const result=await requestPairingCode(req.user.id,requestedPhone);
    res.json({pairing_code:result.code,expires_at:result.expires_at,connection_status:'pairing_pending',message:'On your phone, open WhatsApp → Linked devices → Link a device → Link with phone number instead.'});
  } catch(error) {
    res.status(error.status||502).json({error:error.message||'Could not generate pairing code'});
  }
}

export async function groups(req,res) { res.json(await getGroups(req.user.id)); }
export async function disconnect(req,res) { await disconnectWhatsApp(req.user.id); res.json({connection_status:'disconnected'}); }

export async function changePassword(req,res) {
  const currentPassword=String(req.body.current_password||'');
  const newPassword=String(req.body.new_password||'');
  const confirm=String(req.body.confirm_password||'');
  if(!currentPassword||!newPassword)return res.status(400).json({error:'Current and new passwords are required'});
  if(newPassword!==confirm)return res.status(400).json({error:'Passwords do not match'});
  if(!validatePassword(newPassword).valid)return res.status(400).json({error:'Password needs 2 uppercase letters, 1 lowercase letter, 2–5 digits, and 1 special character'});
  const r=await pool.query('SELECT password_hash,status FROM users WHERE id=$1',[req.user.id]);
  if(!r.rowCount)return res.status(404).json({error:'User not found'});
  if(r.rows[0].status==='banned')return res.status(403).json({error:'Account banned'});
  if(!await bcrypt.compare(currentPassword,r.rows[0].password_hash))return res.status(401).json({error:'Current password is incorrect'});
  const password_hash=await bcrypt.hash(newPassword,12);
  await pool.query('UPDATE users SET password_hash=$1,updated_at=NOW() WHERE id=$2',[password_hash,req.user.id]);
  res.json({message:'Password changed successfully'});
}

export async function refreshGroups(req,res) {
  try { res.json(await syncGroups(req.user.id)); }
  catch(error) { res.status(400).json({error:error.message||'Unable to sync WhatsApp groups'}); }
}

export async function setNeverReceive(req,res) {
  const current=await pool.query('SELECT enabled,postable,is_admin_only_restricted FROM whatsapp_groups WHERE user_id=$1 AND jid=$2',[req.user.id,req.params.jid]);
  if(!current.rowCount)return res.status(404).json({error:'Group not found'});
  if(!current.rows[0].postable||current.rows[0].is_admin_only_restricted)return res.status(403).json({error:'This group only allows administrators to send messages.'});
  const enabled=typeof req.body.enabled==='boolean'?req.body.enabled:!current.rows[0].enabled;
  const r=await pool.query(`UPDATE whatsapp_groups SET enabled=$1,never_receive=$2,last_synced_at=NOW()
    WHERE user_id=$3 AND jid=$4 RETURNING jid,name,participant_count,admin_only,postable,never_receive,enabled,is_admin_only_restricted`,[enabled,!enabled,req.user.id,req.params.jid]);
  res.json(r.rows[0]);
}

export async function listContacts(req,res) {
  const word=String(req.query.word||'').trim().toLowerCase();
  const listId=String(req.query.list_id||'').trim();
  let sql=`SELECT c.id,c.jid,c.name,c.phone,c.reachable,c.last_synced_at FROM whatsapp_contacts c WHERE c.user_id=$1`;
  const params=[req.user.id];
  if(word){params.push(`%${word}%`);sql+=` AND LOWER(COALESCE(c.name,c.phone,'')) LIKE $${params.length}`}
  if(listId){params.push(listId);sql+=` AND EXISTS (SELECT 1 FROM contact_list_members m JOIN contact_lists l ON l.id=m.list_id WHERE m.contact_id=c.id AND l.user_id=$1 AND l.id=$${params.length})`}
  sql+=' ORDER BY c.name NULLS LAST';
  const r=await pool.query(sql,params); res.json(r.rows);
}

export async function syncContacts(req,res) {
  const sock=getSocket(req.user.id); if(!sock)return res.status(400).json({error:'WhatsApp is not connected'});
  const r=await pool.query('SELECT jid,name,phone,reachable,last_synced_at FROM whatsapp_contacts WHERE user_id=$1 ORDER BY name',[req.user.id]);
  res.json(r.rows);
}

const sanitizeVCardText = value => String(value||'').replace(/[\r\n]+/g,' ').replace(/[\\/:*?"<>|]/g,' ').replace(/\s+/g,' ').trim();
const cleanResolvedName = value => String(value||'').replace(/^~+/, '').replace(/[\r\n]+/g,' ').replace(/\s+/g,' ').trim();
const escapeVCard = value => String(value||'')
  .replace(/\\/g,'\\\\')
  .replace(/\r\n|\r|\n/g,'\\n')
  .replace(/,/g,'\\,')
  .replace(/;/g,'\\;');
const foldVCardLine = line => {
  const chunks=[];let current='',bytes=0;
  for(const char of line){
    const size=Buffer.byteLength(char);
    if(bytes+size>75){chunks.push(current);current=' ';bytes=1;}
    current+=char;bytes+=size;
  }
  chunks.push(current);
  return chunks.join('\r\n');
};
const normalizePhoneNumber = value => {
  const digits=String(value||'').replace(/[^0-9]/g,'');
  return /^\d{7,15}$/.test(digits)?digits:'';
};
const asVCard = (contact,sourceGroupName) => {
  const label=escapeVCard(cleanResolvedName(contact.name||contact.phone));
  const phone=normalizePhoneNumber(contact.phone);
  if(!phone)return null;
  const note=escapeVCard(sanitizeVCardText(sourceGroupName));
  return ['BEGIN:VCARD','VERSION:3.0',`FN:${label}`,`N:${label};;;;`,`TEL;TYPE=CELL:+${phone}`,note?`NOTE:${note}`:null,'END:VCARD']
    .filter(Boolean)
    .map(foldVCardLine)
    .join('\r\n');
};

export async function extractGroupContacts(req,res) {
  const groupJid=String(req.params.jid||'');
  const group=await pool.query('SELECT jid,name,enabled,postable,never_receive,is_admin_only_restricted FROM whatsapp_groups WHERE user_id=$1 AND jid=$2',[req.user.id,groupJid]);
  if(!group.rowCount)return res.status(404).json({error:'Synced WhatsApp group not found.'});
  const exportGroup=group.rows[0];
  if(exportGroup.enabled===false||exportGroup.never_receive||!exportGroup.postable||exportGroup.is_admin_only_restricted){
    return res.status(403).json({error:'Only enabled, eligible groups can export contacts.'});
  }
  const sock=getSocket(req.user.id);if(!sock)return res.status(400).json({error:'WhatsApp is not connected.'});
  let metadata;
  try{metadata=await sock.groupMetadata(groupJid)}catch{return res.status(502).json({error:'Could not retrieve current group membership. Refresh groups and try again.'})}
  const lidMapping=sock.signalRepository?.lidMapping;
  const raw=[];
  for(const item of metadata.participants||[]) {
    let jid=item.id||item.jid||'';
    const lidJid=jid?.endsWith('@lid')?jid:'';
    if(lidJid&&lidMapping?.getPNForLID) {
      try { jid=await lidMapping.getPNForLID(jid)||jid; } catch {}
    }
    if(!jid?.endsWith('@s.whatsapp.net')) {
      const mapped=String(item.phoneNumber||item.phone||item.pn||'').replace(/[^0-9]/g,'');
      if(/^\d{7,15}$/.test(mapped)) jid=`${mapped}@s.whatsapp.net`;
    }
    if(!jid?.endsWith('@s.whatsapp.net')) continue;
    const phone=jid.split('@')[0].replace(/[^0-9]/g,'');
    if(!/^\d{7,15}$/.test(phone)) continue;
    raw.push({
      jid,
      lidJid,
      phone,
      participantName:item.name||item.notify||item.verifiedName||item.verifiedBizName||item.pushName||'',
      is_admin:item.admin==='admin'||item.admin==='superadmin'
    });
  }
  if(raw.length){
    const phones=[...new Set(raw.map(contact=>contact.phone))];
    const stored=await pool.query('SELECT phone,name,jid FROM whatsapp_contacts WHERE user_id=$1 AND (phone=ANY($2::text[]) OR jid=ANY($3::text[]))',[req.user.id,phones,raw.map(contact=>contact.jid)]);
    const nameByPhone=new Map();
    const nameByJid=new Map();
    for(const row of stored.rows){
      const savedName=cleanResolvedName(row.name);
      if(!savedName)continue;
      if(normalizePhoneNumber(row.phone))nameByPhone.set(normalizePhoneNumber(row.phone),savedName);
      if(row.jid)nameByJid.set(row.jid,savedName);
    }
    for(const contact of raw){
      const savedName=nameByJid.get(contact.jid)||nameByPhone.get(contact.phone)||'';
      const cachedName=cleanResolvedName(getCachedPushName(req.user.id,contact.phone,contact.lidJid)||getCachedPushName(req.user.id,contact.phone,contact.jid));
      const participantName=cleanResolvedName(contact.participantName);
      contact.name=savedName||cachedName||participantName||contact.phone;
    }
  }
  const deduplicate=req.body.deduplicate!==false;
  const contacts=deduplicate?[...new Map(raw.map(item=>[item.phone,item])).values()]:raw;
  const prefixMode=String(req.body.prefix_mode||'group');
  const customPrefix=sanitizeVCardText(req.body.prefix||'');
  const groupPrefix=sanitizeVCardText(group.rows[0].name||'');
  const prefix=prefixMode==='none'?'':prefixMode==='custom'?customPrefix:groupPrefix;
  const prepared=contacts.map(contact=>{
    const phone=normalizePhoneNumber(contact.phone);
    const resolvedName=cleanResolvedName(contact.name);
    const fallback=resolvedName===phone||!resolvedName;
    const baseLabel=fallback?phone:resolvedName;
    const displayName=prefix?`${prefix} - ${baseLabel}`:baseLabel;
    return {...contact,phone,name:displayName||phone,fallback_name:fallback};
  });
  if(!prepared.length){
    return res.status(200).json({group_name:group.rows[0].name,contacts_count:0,named_count:0,phone_fallback_count:0,charged_tokens:0,chunks:[],message:'No phone numbers could be resolved for this group.'});
  }
  const chunkSize=Math.min(1000,Math.max(1,Number(req.body.chunk_size)||500));
  const db=await pool.connect();
  try{
    await db.query('BEGIN');
    const user=await db.query('SELECT group_extract_token_balance,group_extract_unlimited_expires_at>clock_timestamp() AS unlimited_active FROM users WHERE id=$1 FOR UPDATE',[req.user.id]);
    if(!user.rowCount){await db.query('ROLLBACK');return res.status(404).json({error:'Account not found.'})}
    if(!user.rows[0].unlimited_active){
      const settings=await db.query('SELECT group_extract_tokens FROM billing_settings WHERE id=1');
      const cost=Number(settings.rows[0]?.group_extract_tokens??50);
      const balance=Number(user.rows[0].group_extract_token_balance||0);
      if(balance<cost){await db.query('ROLLBACK');return res.status(402).json({error:`This extraction requires ${cost} Group-Extraction Tokens. Buy an extraction pass or more tokens to continue.`,required_tokens:cost,balance})}
      const debited=await db.query('UPDATE users SET group_extract_token_balance=group_extract_token_balance-$1,updated_at=NOW() WHERE id=$2 AND group_extract_token_balance >= $1 RETURNING group_extract_token_balance',[cost,req.user.id]);
      if(!debited.rowCount){await db.query('ROLLBACK');return res.status(402).json({error:'Insufficient Group-Extraction Tokens. Buy an extraction pass or more tokens to continue.'})}
      await db.query(`INSERT INTO group_extract_ledger(user_id,amount,balance_after,transaction_type,description) VALUES($1,$2,$3,'group_extract',$4)`,[req.user.id,-cost,debited.rows[0].group_extract_token_balance,`Extracted ${prepared.length} contacts from ${group.rows[0].name}`]);
    }
    for(const contact of prepared)await db.query(`INSERT INTO whatsapp_group_contacts(user_id,group_jid,jid,display_name,phone,is_admin,last_synced_at)
      VALUES($1,$2,$3,$4,$5,$6,NOW()) ON CONFLICT(user_id,group_jid,jid) DO UPDATE SET display_name=EXCLUDED.display_name,phone=EXCLUDED.phone,is_admin=EXCLUDED.is_admin,last_synced_at=NOW()`,[req.user.id,groupJid,contact.jid,contact.name,contact.phone,contact.is_admin]);
    const balance=await db.query('SELECT group_extract_token_balance,group_extract_unlimited_expires_at FROM users WHERE id=$1',[req.user.id]);
    await db.query('COMMIT');
    const chunks=[];const safeGroupName=String(group.rows[0].name||'group').replace(/[\\/:*?"<>|\r\n]/g,'_').slice(0,80);
    for(let i=0;i<prepared.length;i+=chunkSize){
      const part=prepared.slice(i,i+chunkSize);
      const cards=part.map(contact=>asVCard(contact,group.rows[0].name)).filter(Boolean);
      if(!cards.length)continue;
      chunks.push({filename:`${safeGroupName}-contacts-${Math.floor(i/chunkSize)+1}.vcf`,content:cards.join('\r\n')+'\r\n',count:cards.length});
    }
    const namedCount=prepared.filter(contact=>!contact.fallback_name).length;
    const phoneFallbackCount=prepared.length-namedCount;
    res.json({group_name:group.rows[0].name,contacts_count:prepared.length,named_count:namedCount,phone_fallback_count:phoneFallbackCount,charged_tokens:user.rows[0].unlimited_active?0:Number((await pool.query('SELECT group_extract_tokens FROM billing_settings WHERE id=1')).rows[0]?.group_extract_tokens??50),...balance.rows[0],chunks});
  }catch(error){await db.query('ROLLBACK').catch(()=>{});res.status(500).json({error:'Group contact extraction failed.'})}finally{db.release()}
}

export async function listContactLists(req,res) {
  const r=await pool.query(`SELECT l.*,COUNT(m.contact_id)::int member_count
    FROM contact_lists l LEFT JOIN contact_list_members m ON m.list_id=l.id
    WHERE l.user_id=$1 GROUP BY l.id ORDER BY l.name`,[req.user.id]);
  res.json(r.rows);
}
export async function createContactList(req,res) {
  const name=String(req.body.name||'').trim(); if(!name)return res.status(400).json({error:'List name is required'});
  const r=await pool.query('INSERT INTO contact_lists(user_id,name) VALUES($1,$2) RETURNING *',[req.user.id,name]);
  res.status(201).json(r.rows[0]);
}
export async function updateContactList(req,res) {
  const name=String(req.body.name||'').trim(); if(!name)return res.status(400).json({error:'List name is required'});
  const r=await pool.query('UPDATE contact_lists SET name=$1,updated_at=NOW() WHERE id=$2 AND user_id=$3 RETURNING *',[name,req.params.id,req.user.id]);
  if(!r.rowCount)return res.status(404).json({error:'Contact list not found'});res.json(r.rows[0]);
}
export async function deleteContactList(req,res) {
  const r=await pool.query('DELETE FROM contact_lists WHERE id=$1 AND user_id=$2 RETURNING id',[req.params.id,req.user.id]);
  if(!r.rowCount)return res.status(404).json({error:'Contact list not found'});res.json({deleted:true});
}
export async function setListMembers(req,res) {
  const contactIds=Array.isArray(req.body.contact_ids)?req.body.contact_ids:[];
  const list=await pool.query('SELECT id FROM contact_lists WHERE id=$1 AND user_id=$2',[req.params.id,req.user.id]);
  if(!list.rowCount)return res.status(404).json({error:'Contact list not found'});
  await pool.query('DELETE FROM contact_list_members WHERE list_id=$1',[req.params.id]);
  for(const contactId of contactIds){await pool.query(`INSERT INTO contact_list_members(list_id,contact_id)
    SELECT $1,id FROM whatsapp_contacts WHERE id=$2 AND user_id=$3 ON CONFLICT DO NOTHING`,[req.params.id,contactId,req.user.id]);}
  const r=await pool.query(`SELECT c.* FROM whatsapp_contacts c JOIN contact_list_members m ON m.contact_id=c.id
    WHERE m.list_id=$1 ORDER BY c.name`,[req.params.id]);res.json(r.rows);
}

export async function getSettings(req,res) {
  const r=await pool.query('SELECT * FROM campaign_settings WHERE user_id=$1',[req.user.id]);
  res.json(r.rows[0]||{default_matching_word:'',default_contact_list_id:null,default_send_interval_seconds:120,default_target_mode:'status',exclude_never_receive:true,default_pacing_mode:'staggered',default_batch_size:100,default_batch_delay_seconds:0});
}
export async function updateSettings(req,res) {
  const interval=Number(req.body.default_send_interval_seconds||120);if(interval<=30)return res.status(400).json({error:'Send interval must be greater than 30 seconds'});
  const targetMode=req.body.default_target_mode||'status';
  const pacing=String(req.body.default_pacing_mode||'staggered');if(!['staggered','burst','batches'].includes(pacing))return res.status(400).json({error:'Choose staggered, burst, or batches as your default pacing.'});
  const batchSize=req.body.default_batch_size==null||req.body.default_batch_size===''?null:Number(req.body.default_batch_size);if(batchSize!==null&&(!Number.isInteger(batchSize)||batchSize<1||batchSize>100000))return res.status(400).json({error:'Default batch size must be a positive whole number.'});
  const batchDelay=Number(req.body.default_batch_delay_seconds||0);if(!Number.isInteger(batchDelay)||batchDelay<0||batchDelay>86400)return res.status(400).json({error:'Default batch delay must be from 0 to 86400 seconds.'});
  const r=await pool.query(`INSERT INTO campaign_settings(user_id,default_matching_word,default_contact_list_id,default_send_interval_seconds,default_target_mode,exclude_never_receive,default_pacing_mode,default_batch_size,default_batch_delay_seconds)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
    ON CONFLICT(user_id) DO UPDATE SET default_matching_word=EXCLUDED.default_matching_word,default_contact_list_id=EXCLUDED.default_contact_list_id,
      default_send_interval_seconds=EXCLUDED.default_send_interval_seconds,default_target_mode=EXCLUDED.default_target_mode,
      exclude_never_receive=EXCLUDED.exclude_never_receive,default_pacing_mode=EXCLUDED.default_pacing_mode,default_batch_size=EXCLUDED.default_batch_size,default_batch_delay_seconds=EXCLUDED.default_batch_delay_seconds,updated_at=NOW() RETURNING *`,[req.user.id,req.body.default_matching_word?.trim()||null,req.body.default_contact_list_id||null,interval,targetMode,req.body.exclude_never_receive!==false,pacing,batchSize,batchDelay]);
  res.json(r.rows[0]);
}

export async function listPhotos(req,res) {
  res.json(await listUserPhotos(req.user.id));
}
export async function uploadPhoto(req,res) {
  if(!req.file)return res.status(400).json({error:'Choose a JPEG, PNG, or WebP photo'});
  try { res.status(201).json(await saveUserPhoto({userId:req.user.id,buffer:req.file.buffer,mimeType:req.file.mimetype,originalName:req.file.originalname})); }
  catch(error) { res.status(error.status||400).json({error:error.message}); }
}
export async function deletePhoto(req,res) {
  try { res.json(await removeUserPhoto(req.user.id,req.params.id)); }
  catch(error) { res.status(error.status||400).json({error:error.message}); }
}
