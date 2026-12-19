import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import makeWASocket, { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, DEFAULT_CONNECTION_CONFIG } from '@whiskeysockets/baileys';
import pino from 'pino';
import { config } from '../config.js';
import { pool } from '../db/index.js';
import { getCampaignImageBuffer } from './r2Storage.js';

const sockets = new Map();
const socketLocks = new Map();
const socketMetadata = new Map();
const socketRestartCounts = new Map();
const pushNameCache = new Map();

function cachePushName(userId, identifier, name) {
  const cleanName=String(name||'').replace(/^~+/, '').replace(/\s+/g,' ').trim();
  if(!cleanName)return;
  if(!pushNameCache.has(userId))pushNameCache.set(userId,new Map());
  pushNameCache.get(userId).set(String(identifier||''),cleanName);
}

export function getCachedPushName(userId, phone, jid) {
  const names=pushNameCache.get(userId);
  if(!names)return '';
  return names.get(String(jid||''))||names.get(String(phone||''))||'';
}

const logger = pino({ level: process.env.BAILEYS_LOG_LEVEL || 'info' });

async function withSocketLock(userId, operation) {
  const previous=socketLocks.get(userId)||Promise.resolve();
  const current=previous.catch(()=>{}).then(operation);
  socketLocks.set(userId,current);
  try { return await current; }
  finally { if(socketLocks.get(userId)===current)socketLocks.delete(userId); }
}

async function setSessionState(userId, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const values = keys.map((key) => fields[key]);
  const assignments = keys.map((key, i) => `${key} = $${i + 1}`).join(', ');
  await pool.query(`UPDATE whatsapp_sessions SET ${assignments}, updated_at = NOW() WHERE user_id = $${keys.length + 1}`, [...values, userId]);
}

export function connectWhatsApp(userId, phone, options = {}) {
  return withSocketLock(userId,()=>connectWhatsAppUnlocked(userId,phone,options));
}

async function connectWhatsAppUnlocked(userId, phone, { fresh = false } = {}) {
    const normalizedPhone=String(phone||'').replace(/\D/g,'');
    if(!/^\d{7,15}$/.test(normalizedPhone))throw Object.assign(new Error('Enter a valid international WhatsApp number.'),{status:400});
    const current=sockets.get(userId);
    if(current&&!fresh)return current;
    const authPath=path.join(config.sessionDir,userId);
    if(fresh){
      if(current){
        sockets.delete(userId);socketMetadata.delete(userId);
        await current.end(new Error('Replaced by a fresh user-requested linking attempt')).catch(()=>{});
        await new Promise(resolve=>setTimeout(resolve,150));
      }
      await fsp.rm(authPath,{recursive:true,force:true}).catch(()=>{});
      await setSessionState(userId,{connection_status:'generating',qr_text:null,pairing_code:null,pairing_code_expires_at:null,qr_generated_at:null,last_connection_error:null});
    }
    return createWhatsAppSocket(userId,normalizedPhone);
}

async function createWhatsAppSocket(userId,phone) {
  fs.mkdirSync(config.sessionDir, { recursive: true });
  const authPath = path.join(config.sessionDir, userId);
  fs.mkdirSync(authPath, { recursive: true });

  await pool.query(`INSERT INTO whatsapp_sessions (user_id, phone, auth_path)
    VALUES ($1,$2,$3)
    ON CONFLICT (user_id) DO UPDATE SET phone=EXCLUDED.phone, auth_path=EXCLUDED.auth_path, connection_status='generating', qr_text=NULL, last_connection_error=NULL`, [userId, phone, authPath]);

  const existing = sockets.get(userId);
  if (existing) return existing;

  const generation=Symbol(userId);
  const { state, saveCreds } = await useMultiFileAuthState(authPath);
  let version;
  try {
    const latest=await Promise.race([
      fetchLatestBaileysVersion(),
      new Promise((_,reject)=>setTimeout(()=>reject(new Error('version lookup timeout')),8000)),
    ]);
    if(latest.error)throw latest.error;
    version=latest.version;
    logger.info({version,isLatest:latest.isLatest},'Using latest Baileys-compatible WhatsApp Web version');
  } catch(error) {
    version=DEFAULT_CONNECTION_CONFIG.version;
    logger.warn({error:error?.message,version},'Using installed Baileys default WhatsApp Web version');
  }
  const sock = makeWASocket({
    auth: state,
    version,
    logger,
    printQRInTerminal: false,
  });
  sockets.set(userId, sock);
  socketMetadata.set(userId,{generation,authPath,phone});

  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('contacts.upsert', async (contacts) => {
    for(const contact of contacts||[]) {
      if(!contact.id||!contact.id.endsWith('@s.whatsapp.net'))continue;
      const resolvedName=contact.name||contact.notify||contact.verifiedName||'';
      cachePushName(userId,contact.id,resolvedName);
      cachePushName(userId,(contact.id||'').split('@')[0],resolvedName);
      await pool.query(`INSERT INTO whatsapp_contacts(user_id,jid,name,phone,reachable,last_synced_at)
        VALUES($1,$2,$3,$4,true,NOW()) ON CONFLICT(user_id,jid) DO UPDATE
        SET name=COALESCE(EXCLUDED.name,whatsapp_contacts.name),phone=EXCLUDED.phone,last_synced_at=NOW()`,[userId,contact.id,contact.name||contact.notify||null,(contact.id||'').split('@')[0]]).catch(()=>{});
    }
  });
  sock.ev.on('chats.upsert', async (chats) => {
    for(const chat of chats||[]) {
      if(chat.id?.endsWith('@s.whatsapp.net')) {
        const resolvedName=chat.name||chat.subject||'';
        cachePushName(userId,chat.id,resolvedName);
        cachePushName(userId,(chat.id||'').split('@')[0],resolvedName);
        await pool.query(`INSERT INTO whatsapp_contacts(user_id,jid,name,phone,reachable,last_synced_at)
          VALUES($1,$2,$3,$4,true,NOW()) ON CONFLICT(user_id,jid) DO UPDATE
          SET name=COALESCE(EXCLUDED.name,whatsapp_contacts.name),last_synced_at=NOW()`,[userId,chat.id,chat.name||chat.subject||null,(chat.id||'').split('@')[0]]).catch(()=>{});
      }
    }
  });
  sock.ev.on('messages.upsert', async ({messages=[]}={}) => {
    for(const message of messages||[]) {
      const key=message.key||{};
      const pushName=message.pushName||message.verifiedBizName||'';
      const participant=key.participant||message.participant||'';
      const participantPn=message.participantPn||message.participant_pn||'';
      if(pushName&&participant)cachePushName(userId,participant,pushName);
      if(pushName&&participantPn){
        cachePushName(userId,participantPn,pushName);
        cachePushName(userId,String(participantPn).split('@')[0],pushName);
      }
      if(pushName&&participant?.endsWith('@lid')&&sock.signalRepository?.lidMapping?.getPNForLID){
        try{const phoneJid=await sock.signalRepository.lidMapping.getPNForLID(participant);if(phoneJid)cachePushName(userId,phoneJid,pushName);cachePushName(userId,String(phoneJid||'').split('@')[0],pushName);}catch{}
      }
    }
  });

  sock.ev.on('connection.update', async (update) => {
    try {
      if (update.qr) {
        logger.info({userId,generation:String(generation)},'Received fresh WhatsApp QR code');
        await setSessionState(userId, { qr_text: update.qr, qr_generated_at: new Date(), connection_status: 'qr_pending', pairing_code: null, pairing_code_expires_at: null, last_connection_error: null });
      }
      if (update.connection === 'open') {
        socketRestartCounts.delete(userId);
        await setSessionState(userId, { connection_status: 'connected', qr_text: null, pairing_code: null, pairing_code_expires_at: null, qr_generated_at: null, last_connection_error: null, last_connected_at: new Date() });
        await syncGroups(userId).catch(()=>{});
      }
      if (update.connection === 'close') {
        if(socketMetadata.get(userId)?.generation!==generation) return;
        const statusCode = update.lastDisconnect?.error?.output?.statusCode;
        sockets.delete(userId);
        socketMetadata.delete(userId);
        const errorName=update.lastDisconnect?.error?.name;
        const errorMessage=update.lastDisconnect?.error?.message;
        logger.error({userId,generation:String(generation),statusCode,errorName,errorMessage,stack:update.lastDisconnect?.error?.stack,wasOpen:Boolean(sock.user?.id)},'WhatsApp handshake/socket closed');
        if(statusCode===DisconnectReason.restartRequired) {
          const restartCount=(socketRestartCounts.get(userId)||0)+1;
          socketRestartCounts.set(userId,restartCount);
          if(restartCount<=3) {
            await setSessionState(userId,{connection_status:'generating',qr_text:null,pairing_code:null,pairing_code_expires_at:null,qr_generated_at:null,last_connection_error:'WhatsApp requested a secure reconnect. Finishing the link...'});
            setTimeout(()=>{
              if(sockets.has(userId))return;
              connectWhatsAppUnlocked(userId,phone,{fresh:false}).catch(error=>logger.error({userId,error:error?.message},'Automatic WhatsApp reconnect failed'));
            },750*restartCount);
            return;
          }
          socketRestartCounts.delete(userId);
        }
        let reason;
        if(statusCode===DisconnectReason.loggedOut) reason='WhatsApp logged the linked device out. Start a fresh link.';
        else if(statusCode===DisconnectReason.badSession) reason='WhatsApp rejected the saved session. Start a fresh QR or pairing-code attempt.';
        else if(statusCode===DisconnectReason.timedOut) reason='The WhatsApp handshake timed out. Check internet and request a fresh code.';
        else reason=`WhatsApp connection closed${statusCode?` (code ${statusCode})`:''}. Check internet and try again with a fresh QR or pairing code.`;
        await setSessionState(userId, { connection_status: statusCode===DisconnectReason.loggedOut?'disconnected':'connection_failed', disconnected_at: new Date(), qr_text: null, pairing_code: null, pairing_code_expires_at: null, qr_generated_at: null, last_connection_error: reason });
        if(statusCode===DisconnectReason.loggedOut||statusCode===DisconnectReason.badSession) {
          await fsp.rm(authPath,{recursive:true,force:true}).catch(()=>{});
        }
      }
    } catch (error) {
      logger.warn({ error, userId }, 'Failed to update WhatsApp session state');
    }
  });

  return sock;
}

export async function requestPairingCode(userId, phone) {
  const cleanedPhone=String(phone||'').trim().replace(/[^0-9]/g,'');
  if(!/^\d{7,15}$/.test(cleanedPhone)) {
    const error=new Error('Enter a valid international WhatsApp number without + or spaces, for example 254712345678.');
    error.status=400;throw error;
  }
  return withSocketLock(userId,async()=>{
    const existingStatus=await getWhatsAppStatus(userId);
    if(existingStatus.connection_status==='connected') {
      const error=new Error('WhatsApp is already connected. Disconnect it first if you need to link a different number.');
      error.status=409;throw error;
    }
    let sock=await connectWhatsAppUnlocked(userId,cleanedPhone,{fresh:true});
    if(sock.user?.id) {
      const error=new Error('WhatsApp is already connected. Disconnect the linked device before starting a new link.');
      error.status=409;throw error;
    }
    let openTimeout;
    try {
      let code;
      for(let attempt=1;attempt<=3;attempt++) {
        try {
          await Promise.race([
            sock.waitForSocketOpen(),
            new Promise((_,reject)=>{openTimeout=setTimeout(()=>reject(Object.assign(new Error('WhatsApp did not open the pairing connection in time.'),{statusCode:408})),30000)}),
          ]).finally(()=>clearTimeout(openTimeout));
          code=await sock.requestPairingCode(cleanedPhone);
          break;
        } catch(error) {
          const statusCode=error?.output?.statusCode||error?.statusCode;
          const transient=[408,428,515,440,500].includes(Number(statusCode))||/connection closed|connection terminated|restart|required|not open/i.test(String(error?.message||''));
          if(!transient||attempt===3)throw error;
          logger.warn({userId,attempt,statusCode,errorName:error?.name,errorMessage:error?.message||'Pairing handshake interrupted'},'Transient pairing handshake failure; restarting socket');
          await setSessionState(userId,{connection_status:'generating',pairing_code:null,pairing_code_expires_at:null,qr_text:null,last_connection_error:'Restarting the WhatsApp handshake...'});
          await new Promise(resolve=>setTimeout(resolve,750*attempt));
          sock=await connectWhatsAppUnlocked(userId,cleanedPhone,{fresh:Number(statusCode)!==515});
        }
      }
      if(!code)throw Object.assign(new Error('WhatsApp did not return a pairing code.'),{statusCode:502});
      const expiresAt=new Date(Date.now()+60*1000);
      await setSessionState(userId,{phone:cleanedPhone,pairing_code:code,connection_status:'pairing_pending',pairing_code_expires_at:expiresAt,qr_text:null,last_connection_error:null});
      logger.info({userId,phoneSuffix:cleanedPhone.slice(-4)},'WhatsApp pairing code generated');
      return {code,expires_at:expiresAt};
    } catch(error) {
      const statusCode=error?.output?.statusCode||error?.statusCode;
      const message=String(error?.message||'');
      logger.error({userId,phoneSuffix:cleanedPhone.slice(-4),errorName:error?.name,errorMessage:message,statusCode},'WhatsApp pairing-code request failed');
      await setSessionState(userId,{pairing_code:null,pairing_code_expires_at:null,connection_status:'connection_failed',last_connection_error:message.slice(0,500)}).catch(()=>{});
      if(/rate|over.?limit/i.test(message)) {
        const failure=new Error('WhatsApp temporarily limited pairing requests. Wait a few minutes, then request a new code.');
        failure.status=429;throw failure;
      }
      if(/bad.?request|invalid.*phone|jid/i.test(message)) {
        const failure=new Error('WhatsApp rejected this phone number. Check the country code and number, then try again.');
        failure.status=400;throw failure;
      }
      if(statusCode===515||statusCode===428) {
        const failure=new Error('WhatsApp restarted the pairing handshake. Wait a few seconds, then try Generate Pairing Code again.');
        failure.status=503;throw failure;
      }
      if(statusCode===401||statusCode===403) {
        const failure=new Error('WhatsApp rejected or logged out this session. Use a new QR code or pairing attempt.');
        failure.status=401;throw failure;
      }
      if(statusCode===500) {
        const failure=new Error('WhatsApp rejected the saved session. Try a fresh QR or pairing code.');
        failure.status=502;throw failure;
      }
      if(statusCode===408||/taking too long|timed out|timeout/i.test(message)) {
        const failure=new Error(message.includes('taking too long')?message:'WhatsApp did not respond in time. Check the server connection and request a new code.');
        failure.status=504;throw failure;
      }
      const failure=new Error('Could not generate a pairing code. Check the phone number and try again, or use the QR alternative.');
      failure.status=502;throw failure;
    }
  });
}

export async function getWhatsAppStatus(userId) {
  const result=await pool.query('SELECT connection_status,pairing_code,pairing_code_expires_at,qr_text,qr_generated_at,last_connected_at,disconnected_at,last_connection_error FROM whatsapp_sessions WHERE user_id=$1',[userId]);
  const status=result.rows[0]||{connection_status:'disconnected'};
  if(status.connection_status==='pairing_pending'&&status.pairing_code_expires_at&&new Date(status.pairing_code_expires_at)<=new Date()){
    await setSessionState(userId,{connection_status:'pairing_expired',pairing_code:null,pairing_code_expires_at:null,last_connection_error:'The pairing code expired. Request a new code.'});
    return {...status,connection_status:'pairing_expired',pairing_code:null,pairing_code_expires_at:null,last_connection_error:'The pairing code expired. Request a new code.'};
  }
  if(status.connection_status==='qr_pending'&&status.qr_generated_at&&Date.now()-new Date(status.qr_generated_at).getTime()>60_000){
    await setSessionState(userId,{connection_status:'qr_expired',qr_text:null,qr_generated_at:null,last_connection_error:'The QR code expired. Generate a fresh QR code.'});
    return {...status,connection_status:'qr_expired',qr_text:null,qr_generated_at:null,last_connection_error:'The QR code expired. Generate a fresh QR code.'};
  }
  return status;
}

export async function getGroups(userId) {
  const persisted=await pool.query('SELECT jid,name,participant_count,admin_only,postable,never_receive,enabled,is_admin_only_restricted FROM whatsapp_groups WHERE user_id=$1 ORDER BY name',[userId]);
  if(persisted.rowCount)return persisted.rows;
  return await syncGroups(userId);
}

export async function disconnectWhatsApp(userId) {
  const sock = sockets.get(userId);
  if (sock) {
    sockets.delete(userId);
    socketMetadata.delete(userId);
    await sock.logout().catch(() => sock.end(new Error('Disconnect requested')).catch(() => {}));
  }
  await setSessionState(userId, { connection_status: 'disconnected', qr_text: null, pairing_code: null, pairing_code_expires_at: null, qr_generated_at: null, last_connection_error: null, disconnected_at: new Date() });
  const session = await pool.query('SELECT auth_path FROM whatsapp_sessions WHERE user_id=$1', [userId]);
  if (session.rows[0]?.auth_path) fs.rmSync(session.rows[0].auth_path, { recursive: true, force: true });
}

export function getSocket(userId) { return sockets.get(userId); }

async function getStatusJidList(sock) {
  try {
    const groups = await sock.groupFetchAllParticipating();
    const jids = new Set();
    for (const group of Object.values(groups || {})) {
      for (const participant of group.participants || []) {
        if (participant.id && participant.id !== sock.user?.id) jids.add(participant.id);
      }
    }
    return [...jids];
  } catch {
    return [];
  }
}

export async function sendCampaignMessage(userId, targetId, targetKind, imageKey, caption) {
  const sock = sockets.get(userId);
  if (!sock) throw new Error('WhatsApp session is not connected');

  const text = String(caption || '').trim() || null;
  const destination = targetKind === 'status' ? 'status@broadcast' : targetId;

  if (!imageKey) {
    if (!text) throw new Error('Text-only campaign has no caption');
    if (targetKind === 'status') {
      const statusJidList = await getStatusJidList(sock);
      await sock.sendMessage(destination, { text }, {
        statusJidList,
        backgroundColor: '#1A73E8',
        font: 1,
      });
    } else {
      await sock.sendMessage(destination, { text });
    }
    return;
  }

  const imageBuffer = await getCampaignImageBuffer(imageKey);
  const payload = text ? { image: imageBuffer, caption: text } : { image: imageBuffer };

  if (targetKind === 'status') {
    const statusJidList = await getStatusJidList(sock);
    await sock.sendMessage(destination, payload, { statusJidList });
  } else {
    await sock.sendMessage(destination, payload);
  }
}

export async function syncGroups(userId) {
  const sock=sockets.get(userId);
  if(!sock) {
    const error=new Error('WhatsApp is not connected. Open Link WhatsApp and connect the device before refreshing groups.');
    error.status=400;
    throw error;
  }
  const all=await sock.groupFetchAllParticipating();
  const groups=[];
  for(const [jid,metadata] of Object.entries(all||{})) {
    const participant=metadata.participants?.find(p=>p.id===sock.user?.id);
    const restricted=Boolean(metadata.announce);
    const isAdmin=participant?.admin==='admin'||participant?.admin==='superadmin';
    const adminOnly=restricted&&!isAdmin;
    const postable=!restricted||isAdmin;
    const row=await pool.query(`INSERT INTO whatsapp_groups(user_id,jid,name,participant_count,admin_only,postable,enabled,is_admin_only_restricted,announce_only,linked_user_is_admin,last_synced_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW()) ON CONFLICT(user_id,jid) DO UPDATE
        SET name=EXCLUDED.name,participant_count=EXCLUDED.participant_count,admin_only=EXCLUDED.admin_only,postable=EXCLUDED.postable,
          enabled=CASE WHEN EXCLUDED.is_admin_only_restricted THEN FALSE WHEN EXCLUDED.announce_only AND EXCLUDED.linked_user_is_admin THEN TRUE WHEN whatsapp_groups.is_admin_only_restricted THEN TRUE ELSE whatsapp_groups.enabled END,
          is_admin_only_restricted=EXCLUDED.is_admin_only_restricted,announce_only=EXCLUDED.announce_only,linked_user_is_admin=EXCLUDED.linked_user_is_admin,last_synced_at=NOW()
      RETURNING jid,name,participant_count,admin_only,postable,never_receive,enabled,is_admin_only_restricted`,[userId,jid,metadata.subject||jid,metadata.participants?.length||0,adminOnly,postable,postable,!postable&&restricted,restricted,isAdmin]);
    groups.push(row.rows[0]);
  }
  return groups;
}
