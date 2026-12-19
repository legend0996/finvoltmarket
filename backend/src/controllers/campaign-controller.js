import { pool } from '../db/index.js';
import { getGroups } from '../services/whatsapp-service.js';
import { deleteCampaignImage } from '../services/r2Storage.js';
import { saveUserPhoto } from '../services/photoLibrary.js';
import { processDueTargets } from '../workers/campaign-worker.js';

function parseSchedule(body) {
  const date = String(body.start_date || '').trim();
  const time = String(body.scheduled_start || '').trim();
  let scheduledAt;
  if (/^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time)) {
    const [year, month, day] = date.split('-').map(Number);
    const [hour, minute] = time.split(':').map(Number);
    if (hour > 23 || minute > 59) throw new Error('Choose a valid schedule date and time.');
    scheduledAt = new Date(`${date}T${time}:00`);
    if (scheduledAt.getFullYear() !== year || scheduledAt.getMonth() !== month - 1 || scheduledAt.getDate() !== day) throw new Error('Choose a valid schedule date and time.');
  } else if (/^\d{2}:\d{2}$/.test(time)) {
    const [hour, minute] = time.split(':').map(Number);
    if (hour > 23 || minute > 59) throw new Error('Choose a valid schedule time.');
    scheduledAt = new Date();
    scheduledAt.setHours(hour, minute, 0, 0);
    if (scheduledAt <= new Date()) scheduledAt.setDate(scheduledAt.getDate() + 1);
  } else {
    scheduledAt = new Date(time);
  }
  if (Number.isNaN(scheduledAt.getTime())) throw new Error('Choose a valid schedule date and time.');
  if (scheduledAt <= new Date()) throw new Error('Schedule date and time must be strictly in the future. Choose Send Now for immediate delivery.');
  return scheduledAt;
}

function parseArray(value, label) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch {
    throw new Error(`${label} must be a JSON array`);
  }
}

function audienceOptionsFrom(body, targetType) {
  let options = {};
  if (body.audience_options) {
    try { options = typeof body.audience_options === 'string' ? JSON.parse(body.audience_options) : body.audience_options; }
    catch { throw new Error('audience_options must be valid JSON'); }
  }
  return {
    status: options.status ?? targetType === 'status',
    groups: options.groups ?? ['all_groups', 'selected_groups', 'single_group'].includes(targetType),
    contacts: options.contacts ?? ['contacts', 'single_contact'].includes(targetType),
    groupIds: parseArray(options.group_ids ?? body.selected_group_ids, 'selected_group_ids'),
    singleGroupId: options.group_id || body.group_jid || null,
    singleContactId: options.contact_id || body.contact_id || null,
    contactMode: String(body.contact_mode || ''),
    contactIds: parseArray(options.contact_ids, 'contact_ids'),
    contactSelectionActive: options.contact_selection_active === true,
    contactListId: options.contact_list_id || body.contact_list_id || null,
    matchingWord: String(options.matching_word ?? body.matching_word ?? body.match_word ?? '').trim(),
  };
}

function pacingOptions(body, sendNow) {
  const mode=String(body.pacing_mode||'staggered');
  if(!['staggered','burst','batches'].includes(mode))throw new Error('Choose staggered, burst, or batches pacing.');
  const interval=Number(body.send_interval_seconds||120);
  if(mode==='staggered'&&(!Number.isFinite(interval)||interval<=30))throw new Error('Staggered sending requires more than 30 seconds between targets.');
  const batchSize=mode==='batches'?Number(body.batch_size||100):null;
  if(mode==='batches'&&(!Number.isInteger(batchSize)||batchSize<1||batchSize>100000))throw new Error('Batch size must be a positive whole number.');
  const batchDelay=Number(body.batch_delay_seconds||0);
  if(!Number.isInteger(batchDelay)||batchDelay<0||batchDelay>86400)throw new Error('Batch delay must be a whole number from zero to one day.');
  return {mode,batchSize,batchDelay,interval};
}

async function resolveTargets(userId, body, targetType) {
  const audience = audienceOptionsFrom(body, targetType);
  const targets = [];
  if (audience.status) targets.push({ target_kind: 'status', target_id: 'status@broadcast', target_name: 'WhatsApp Status', admin_only: false });
  if (audience.groups) {
    let groups = (await getGroups(userId)).filter(group => group.postable && group.enabled !== false && !group.never_receive);
    if (targetType === 'single_group' && audience.singleGroupId) groups = groups.filter(group => group.jid === audience.singleGroupId);
    if (audience.groupIds.length) groups = groups.filter(group => audience.groupIds.includes(group.jid));
    targets.push(...groups.map(group => ({ target_kind: 'group', target_id: group.jid, target_name: group.name, admin_only: false })));
  }
  if (audience.contacts) {
    if ((targetType === 'single_contact' || audience.contactMode === 'single') && audience.singleContactId) {
      const single = await pool.query('SELECT jid,name,phone FROM whatsapp_contacts WHERE user_id=$1 AND id=$2', [userId, audience.singleContactId]);
      targets.push(...single.rows.map(contact => ({ target_kind: 'contact', target_id: contact.jid, target_name: contact.name || contact.phone || contact.jid, admin_only: false })));
      if (!single.rowCount) throw new Error('The selected contact was not found in your synced contacts.');
    } else {
      let word = audience.matchingWord;
      if (!word && ['keyword', 'matching_word'].includes(audience.contactMode)) throw new Error('Enter a matching word to filter synced contacts.');
      if (!word && ['keyword', 'matching_word'].includes(audience.contactMode)) word = String(body.match_word || body.matching_word || '').trim();
      if (!audience.contactListId && audience.contactMode === 'list') audience.contactListId = body.contact_list_id || null;
      if (!word) {
        const settings = await pool.query('SELECT default_matching_word,default_contact_list_id FROM campaign_settings WHERE user_id=$1', [userId]);
        word = String(settings.rows[0]?.default_matching_word || '').trim();
        if (!audience.contactListId && !audience.contactSelectionActive) audience.contactListId = settings.rows[0]?.default_contact_list_id || null;
      }
      if (audience.contactSelectionActive && !audience.contactIds.length) throw new Error('Select at least one matched contact, or turn off contact selection to target all matches.');
      const result = await pool.query(`SELECT c.jid,c.name,c.phone,c.reachable
        FROM whatsapp_contacts c
        WHERE c.user_id=$1
          AND ($2::text IS NULL OR LOWER(COALESCE(c.name,'')) LIKE '%' || LOWER($2) || '%')
          AND ($3::uuid IS NULL OR EXISTS (
            SELECT 1 FROM contact_list_members m JOIN contact_lists l ON l.id=m.list_id
            WHERE m.contact_id=c.id AND l.user_id=$1 AND l.id=$3
          ))
          AND (NOT $4::boolean OR c.id=ANY($5::uuid[]))
        ORDER BY c.name NULLS LAST,c.jid`, [userId, word || null, audience.contactListId, audience.contactSelectionActive, audience.contactIds]);
      targets.push(...result.rows.map(contact => ({ target_kind: 'contact', target_id: contact.jid, target_name: contact.name || contact.phone || contact.jid, admin_only: false })));
    }
  }
  if (!targets.length) throw new Error('Choose at least one audience: WhatsApp Status, eligible groups, or synced contacts.');
  return { targets, audience };
}

export async function createCampaign(req,res) {
  let r2Image = null;
  try {
    const sendNow=req.body.send_now==='true';
    const targetType = req.body.target_type;
    if (!['status','all_groups','selected_groups','contacts','single_group','single_contact'].includes(targetType)) return res.status(400).json({error:'Invalid target_type'});
    const caption = String(req.body.caption||'').trim();
    const captionMode=req.body.caption_mode==='random_library'?'random_library':'static';
    let captionIds=[];
    try { captionIds=typeof req.body.caption_ids==='string'?JSON.parse(req.body.caption_ids):Array.isArray(req.body.caption_ids)?req.body.caption_ids:[]; }
    catch { return res.status(400).json({error:'caption_ids must be a JSON array'}); }
    if (!req.file && !req.body.photo_id && !caption && captionMode!=='random_library') return res.status(400).json({error:'A caption or saved/uploaded image is required'});
    let scheduledStart=sendNow?new Date():parseSchedule(req.body);
    const recurrenceType = sendNow?'one_time':(req.body.recurrence_type==='daily'?'daily':'one_time');
    let recurrenceCount = 1;
    if (recurrenceType==='daily') {
      if (req.body.recurrence_count) recurrenceCount = Math.min(365,Math.max(1,Number(req.body.recurrence_count)||1));
      if (req.body.repeat_until) {
        const end = new Date(`${req.body.repeat_until}T23:59:59`);
        if (Number.isNaN(end.getTime()) || end < scheduledStart) return res.status(400).json({error:'repeat_until must be after the start date'});
        recurrenceCount = Math.max(1,Math.floor((end.setHours(0,0,0,0)-new Date(scheduledStart).setHours(0,0,0,0))/86400000)+1);
      }
    }
    let photoId=req.body.photo_id||null;
    if(req.file){
      const saved=await saveUserPhoto({userId:req.user.id,buffer:req.file.buffer,mimeType:req.file.mimetype,originalName:req.file.originalname});
      r2Image={key:saved.photo.image_key,url:saved.photo.image_url};
      photoId=saved.photo.id;
    }else if(photoId){
      const photo=await pool.query('SELECT id,image_key,image_url FROM user_photos WHERE id=$1 AND user_id=$2',[photoId,req.user.id]);
      if(!photo.rowCount)return res.status(404).json({error:'Selected photo was not found in your library'});
      r2Image={key:photo.rows[0].image_key,url:photo.rows[0].image_url};
    }
    if(captionMode==='random_library'){
      if(!r2Image)return res.status(400).json({error:'Select a saved photo for random caption delivery'});
      if(!captionIds.length){const all=await pool.query('SELECT id FROM user_captions WHERE user_id=$1',[req.user.id]);captionIds=all.rows.map(row=>row.id);}
      const valid=await pool.query('SELECT id FROM user_captions WHERE user_id=$1 AND id=ANY($2::uuid[])',[req.user.id,captionIds]);
      captionIds=valid.rows.map(row=>row.id);
      if(!captionIds.length)return res.status(400).json({error:'Your Captions Library is empty or no selected captions are available. Add or select a caption first.'});
    }

    const { targets, audience } = await resolveTargets(req.user.id, req.body, targetType);

    const pacing=pacingOptions(req.body,sendNow);
    const intervalSeconds=pacing.interval;
    let runTimes = [];
    try{runTimes=typeof req.body.run_times==='string'?JSON.parse(req.body.run_times):Array.isArray(req.body.run_times)?req.body.run_times:[];}catch{return res.status(400).json({error:'run_times must be a JSON array'})}
    if(!runTimes.length)runTimes=[String(req.body.scheduled_start||'').trim()];
    runTimes=[...new Set(runTimes.map(t=>String(t).trim()))].filter(t=>/^\d{2}:\d{2}$/.test(t));
    if(!runTimes.length)return res.status(400).json({error:'At least one valid run time is required'});

    const postType = r2Image && (caption||captionMode==='random_library')?'image_caption':r2Image?'image':'text';
    const recurrenceEnd = recurrenceType==='daily'
      ? new Date(scheduledStart.getTime()+(recurrenceCount-1)*86400000)
      : null;
    const dbTargetType = audience.status && !audience.groups && !audience.contacts ? 'status' : audience.groups ? 'all_groups' : 'contacts';
    const targetMode = audience.status + audience.groups + audience.contacts > 1 ? 'combined' : dbTargetType;
    const audienceOptions = { status: audience.status, groups: audience.groups, contacts: audience.contacts, group_ids: audience.groupIds, contact_list_id: audience.contactListId, matching_word: audience.matchingWord || null };
    const campaignR = await pool.query(`INSERT INTO campaigns(user_id,target_type,caption,image_key,image_url,post_type,scheduled_start,recurrence_type,recurrence_count,recurrence_end,send_interval_seconds,run_times,target_mode,photo_id,caption_mode,caption_ids,audience_options,pacing_mode,batch_size,batch_delay_seconds)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::uuid[],$17::jsonb,$18,$19,$20) RETURNING *`,[req.user.id,dbTargetType,caption||null,r2Image?.key||null,r2Image?.url||null,postType,scheduledStart,recurrenceType,recurrenceCount,recurrenceEnd,intervalSeconds,JSON.stringify(runTimes),targetMode,photoId,captionMode,captionIds,JSON.stringify(audienceOptions),pacing.mode,pacing.batchSize,pacing.batchDelay]);
    const campaign = campaignR.rows[0];
    let targetCount = 0;
    for(let day=0;day<recurrenceCount;day++) {
      for(const runTime of runTimes) {
        const [h,m] = runTime.split(':').map(Number);
        const dayStart = sendNow ? new Date(scheduledStart.getTime()+day*86400000) : new Date(scheduledStart.getTime()+day*86400000);
        if (!sendNow) dayStart.setHours(h,m,0,0);
        for(let i=0;i<targets.length;i++) {
          const offset=pacing.mode==='staggered'?i*pacing.interval*1000:pacing.mode==='batches'?Math.floor(i/pacing.batchSize)*pacing.batchDelay*1000:0;
          const scheduledAt = new Date(dayStart.getTime()+offset);
          await pool.query(`INSERT INTO campaign_targets(campaign_id,target_kind,target_id,target_name,admin_only,scheduled_at,status,position,target_mode,contact_match_word)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[campaign.id,targets[i].target_kind,targets[i].target_id,targets[i].target_name,targets[i].admin_only,scheduledAt,targets[i].admin_only?'skipped':'pending',targetCount+1,targetMode,audience.matchingWord||null]);
          targetCount++;
        }
      }
    }
    res.status(201).json({campaign, target_count:targetCount, interval_seconds:intervalSeconds,pacing_mode:pacing.mode, recurrence:{type:recurrenceType,count:recurrenceCount,end:recurrenceEnd}});
    if (sendNow) setImmediate(() => processDueTargets().catch(error => console.error('Immediate campaign dispatch failed:', error)));
  } catch(error) {
    res.status(400).json({error:error.message});
  }
}

export async function listCampaigns(req,res) {
  const r=await pool.query(`SELECT c.*, COUNT(t.id)::int target_count,
    COUNT(t.id) FILTER (WHERE t.status='sent')::int sent_count,
    COUNT(t.id) FILTER (WHERE t.status='sent')::int successful_count,
    COUNT(t.id) FILTER (WHERE t.status='failed')::int failed_count,
    COUNT(t.id) FILTER (WHERE t.status='skipped_insufficient_balance')::int insufficient_balance_count,
    COUNT(t.id) FILTER (WHERE t.status='pending')::int remaining_count,
    CASE WHEN COUNT(t.id) FILTER (WHERE t.status='pending')=0 THEN 0 ELSE
      GREATEST(0,EXTRACT(EPOCH FROM (MAX(t.scheduled_at) FILTER (WHERE t.status='pending')-NOW()))::int) END AS remaining_seconds
    FROM campaigns c LEFT JOIN campaign_targets t ON t.campaign_id=c.id
    WHERE c.user_id=$1 GROUP BY c.id ORDER BY c.created_at DESC`,[req.user.id]);
  res.json(r.rows);
}

export async function getCampaign(req,res) {
  const c=await pool.query(`SELECT c.*,
    COUNT(t.id) FILTER (WHERE t.status='sent')::int successful_count,
    COUNT(t.id) FILTER (WHERE t.status='failed')::int failed_count,
    COUNT(t.id) FILTER (WHERE t.status='skipped_insufficient_balance')::int insufficient_balance_count,
    COUNT(t.id) FILTER (WHERE t.status='pending')::int remaining_count,
    CASE WHEN COUNT(t.id) FILTER (WHERE t.status='pending')=0 THEN 0 ELSE
      GREATEST(0,EXTRACT(EPOCH FROM (MAX(t.scheduled_at) FILTER (WHERE t.status='pending')-NOW()))::int) END AS remaining_seconds
    FROM campaigns c LEFT JOIN campaign_targets t ON t.campaign_id=c.id
    WHERE c.id=$1 AND c.user_id=$2 GROUP BY c.id`,[req.params.id,req.user.id]);
  if(!c.rowCount)return res.status(404).json({error:'Campaign not found'});
  const t=await pool.query('SELECT * FROM campaign_targets WHERE campaign_id=$1 ORDER BY position,scheduled_at',[req.params.id]);
  res.json({...c.rows[0],targets:t.rows});
}

export async function deleteCampaign(req,res) {
  const r=await pool.query('DELETE FROM campaigns WHERE id=$1 AND user_id=$2 RETURNING image_key,photo_id',[req.params.id,req.user.id]);
  if(!r.rowCount)return res.status(404).json({error:'Campaign not found'});
  if(!r.rows[0].photo_id) await deleteCampaignImage(r.rows[0].image_key).catch((error)=>console.error('R2 cleanup failed:',error));
  res.json({deleted:true});
}

export async function updateCampaign(req,res) {
  try {
    const existing=await pool.query('SELECT * FROM campaigns WHERE id=$1 AND user_id=$2',[req.params.id,req.user.id]);
    if(!existing.rowCount)return res.status(404).json({error:'Campaign not found'});
    const old=existing.rows[0];
    const targetType=req.body.target_type||old.target_type;
    if(!['status','all_groups','selected_groups','contacts','single_group','single_contact'].includes(targetType))return res.status(400).json({error:'Invalid target_type'});
    const caption=String(req.body.caption??old.caption??'').trim();

    const clearPhoto=req.body.clear_photo==='true';
    let photoId=clearPhoto?null:(req.body.photo_id||old.photo_id);
    let selectedPhoto=null;
    if(req.file){
      const saved=await saveUserPhoto({userId:req.user.id,buffer:req.file.buffer,mimeType:req.file.mimetype,originalName:req.file.originalname});
      photoId=saved.photo.id;selectedPhoto=saved.photo;
    }else if(photoId){
      const photo=await pool.query('SELECT id,image_key,image_url FROM user_photos WHERE id=$1 AND user_id=$2',[photoId,req.user.id]);
      if(!photo.rowCount)return res.status(404).json({error:'Selected photo was not found in your library'});
      selectedPhoto=photo.rows[0];
    }
    const imageKey=clearPhoto?null:(selectedPhoto?.image_key||old.image_key);
    const imageUrl=clearPhoto?null:(selectedPhoto?.image_url||old.image_url);
    if(!imageKey&&!caption)return res.status(400).json({error:'A caption or image is required'});
    const captionMode=req.body.caption_mode||old.caption_mode||'static';
    let captionIds=old.caption_ids||[];
    if(req.body.caption_ids!==undefined){try{captionIds=typeof req.body.caption_ids==='string'?JSON.parse(req.body.caption_ids):req.body.caption_ids}catch{return res.status(400).json({error:'caption_ids must be a JSON array'})}}
    if(captionMode==='random_library'){
      if(!imageKey)return res.status(400).json({error:'Random captions require a saved photo'});
      if(!captionIds.length){const all=await pool.query('SELECT id FROM user_captions WHERE user_id=$1',[req.user.id]);captionIds=all.rows.map(row=>row.id)}
      const valid=await pool.query('SELECT id FROM user_captions WHERE user_id=$1 AND id=ANY($2::uuid[])',[req.user.id,captionIds]);captionIds=valid.rows.map(row=>row.id);
      if(!captionIds.length)return res.status(400).json({error:'Your Captions Library is empty or no selected captions are available.'});
    }

    const sendNow=req.body.send_now==='true';
    const scheduleBody={start_date:req.body.start_date,scheduled_start:req.body.scheduled_start||old.scheduled_start};
    const scheduledStart=sendNow?new Date():parseSchedule(scheduleBody);
    const recurrenceType=sendNow?'one_time':(req.body.recurrence_type||old.recurrence_type||'one_time');
    const recurrenceCount=recurrenceType==='daily'?Math.min(365,Math.max(1,Number(req.body.recurrence_count||old.recurrence_count||1)||1)):1;
    const recurrenceEnd=recurrenceType==='daily'?new Date(scheduledStart.getTime()+(recurrenceCount-1)*86400000):null;
    const postType=imageKey&&(caption||captionMode==='random_library')?'image_caption':imageKey?'image':'text';

    const pacing=pacingOptions({...old,...req.body},sendNow);
    const intervalSeconds=pacing.interval;
    let runTimes=[];try{runTimes=typeof req.body.run_times==='string'?JSON.parse(req.body.run_times):req.body.run_times||old.run_times||[];}catch{return res.status(400).json({error:'run_times must be a JSON array'})}
    if(!Array.isArray(runTimes)||!runTimes.length)runTimes=[String(req.body.scheduled_start||old.scheduled_start||'09:00').slice(0,5)];

    const targetBody={...req.body};
    if(!targetBody.audience_options&&targetType==='selected_groups'&&targetBody.selected_group_ids===undefined){
      const previous=await pool.query("SELECT DISTINCT target_id FROM campaign_targets WHERE campaign_id=$1 AND target_kind='group'",[req.params.id]);
      targetBody.selected_group_ids=previous.rows.map(row=>row.target_id);
    }
    const { targets, audience } = await resolveTargets(req.user.id, targetBody, targetType);
    const audienceOptions = { status: audience.status, groups: audience.groups, contacts: audience.contacts, group_ids: audience.groupIds, contact_list_id: audience.contactListId, matching_word: audience.matchingWord || null };
    const targetMode = audience.status + audience.groups + audience.contacts > 1 ? 'combined' : targetType;
    await pool.query(`UPDATE campaigns SET target_type=$1,caption=$2,image_key=$3,image_url=$4,post_type=$5,scheduled_start=$6,recurrence_type=$7,recurrence_count=$8,recurrence_end=$9,send_interval_seconds=$10,run_times=$11,target_mode=$12,photo_id=$13,caption_mode=$14,caption_ids=$15::uuid[],audience_options=$16::jsonb,pacing_mode=$17,batch_size=$18,batch_delay_seconds=$19,status='scheduled',updated_at=NOW() WHERE id=$20`,[targetType,caption||null,imageKey,imageUrl,postType,scheduledStart,recurrenceType,recurrenceCount,recurrenceEnd,intervalSeconds,JSON.stringify(runTimes),targetMode,photoId,captionMode,captionIds,JSON.stringify(audienceOptions),pacing.mode,pacing.batchSize,pacing.batchDelay,req.params.id]);
    await pool.query(`DELETE FROM campaign_targets WHERE campaign_id=$1 AND status IN ('pending','skipped')`,[req.params.id]);
    let targetCount=0;
    for(let day=0;day<recurrenceCount;day++){
        for(const runTime of runTimes) {
        const [h,m] = runTime.split(':').map(Number);
        const dayStart = new Date(scheduledStart.getTime()+day*86400000);
        if(!sendNow) dayStart.setHours(h,m,0,0);
        for(let i=0;i<targets.length;i++){
          const offset=pacing.mode==='staggered'?i*pacing.interval*1000:pacing.mode==='batches'?Math.floor(i/pacing.batchSize)*pacing.batchDelay*1000:0;
          const scheduledAt = new Date(dayStart.getTime()+offset);
          await pool.query(`INSERT INTO campaign_targets(campaign_id,target_kind,target_id,target_name,admin_only,scheduled_at,status,position,target_mode,contact_match_word) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[req.params.id,targets[i].target_kind,targets[i].target_id,targets[i].target_name,targets[i].admin_only,scheduledAt,'pending',targetCount+1,targetMode,audience.matchingWord||null]);
          targetCount++;
        }
      }
    }
    res.json({updated:true,target_count:targetCount,interval_seconds:intervalSeconds,send_now:sendNow});
    if(sendNow) setImmediate(() => processDueTargets().catch(error => console.error('Immediate campaign dispatch failed:', error)));
  }catch(error){
    res.status(400).json({error:error.message});
  }
}
