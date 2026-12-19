import path from 'node:path';
import { pool } from '../db/index.js';
import { uploadPhotoObject, deleteCampaignImage, getPhotoAccessUrl } from './r2Storage.js';

export const USER_PHOTO_LIMIT_BYTES = 10 * 1024 * 1024;

export async function listUserPhotos(userId) {
  const result = await pool.query(`SELECT id,image_key,image_url,file_name,mime_type,file_size_bytes,created_at
    FROM user_photos WHERE user_id=$1 ORDER BY created_at DESC`, [userId]);
  const photos=await Promise.all(result.rows.map(async photo=>({...photo,image_url:await getPhotoAccessUrl(photo.image_key)})));
  const total = photos.reduce((sum, photo) => sum + Number(photo.file_size_bytes), 0);
  return { photos, used_bytes: total, limit_bytes: USER_PHOTO_LIMIT_BYTES };
}

export async function saveUserPhoto({ userId, buffer, mimeType, originalName }) {
  const client = await pool.connect();
  let uploaded = null;
  try {
    await client.query('BEGIN');
    // Serialize quota changes for this user, preventing parallel uploads exceeding the cap.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`photo-quota:${userId}`]);
    const total = await client.query('SELECT COALESCE(SUM(file_size_bytes),0)::bigint used FROM user_photos WHERE user_id=$1', [userId]);
    const usedBytes = Number(total.rows[0].used);
    if (usedBytes + buffer.length > USER_PHOTO_LIMIT_BYTES) {
      const error = new Error('You have reached your 10 MB photo storage limit. Delete an existing photo first.');
      error.status = 413;
      throw error;
    }

    const safeName = path.basename(String(originalName || 'photo')).replace(/[^a-zA-Z0-9._-]/g, '_').slice(-100) || 'photo';
    uploaded = await uploadPhotoObject({ userId, buffer, mimeType });
    const result = await client.query(`INSERT INTO user_photos(user_id,image_key,image_url,file_name,mime_type,file_size_bytes)
      VALUES($1,$2,$3,$4,$5,$6)
      RETURNING id,image_key,image_url,file_name,mime_type,file_size_bytes,created_at`,
    [userId, uploaded.key, uploaded.url, safeName, mimeType, buffer.length]);
    await client.query('COMMIT');
    return { photo: result.rows[0], used_bytes: usedBytes + buffer.length, limit_bytes: USER_PHOTO_LIMIT_BYTES };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (uploaded?.key) await deleteCampaignImage(uploaded.key).catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function removeUserPhoto(userId, photoId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`photo-quota:${userId}`]);
    const used = await client.query(`SELECT 1 FROM campaign_targets t
      JOIN campaigns c ON c.id=t.campaign_id
      JOIN user_photos p ON p.id=c.photo_id
      WHERE p.id=$1 AND c.user_id=$2 AND t.status='pending' LIMIT 1`, [photoId, userId]);
    if (used.rowCount) {
      const error = new Error('This photo is used by scheduled campaign targets. Cancel or complete those targets before deleting it.');
      error.status = 409;
      throw error;
    }
    const result = await client.query('DELETE FROM user_photos WHERE id=$1 AND user_id=$2 RETURNING image_key', [photoId, userId]);
    if (!result.rowCount) {
      const error = new Error('Photo not found'); error.status = 404; throw error;
    }
    await client.query('UPDATE campaigns SET photo_id=NULL,image_key=NULL,image_url=NULL,updated_at=NOW() WHERE image_key=$1', [result.rows[0].image_key]);
    await client.query('COMMIT');
    await deleteCampaignImage(result.rows[0].image_key);
    return { deleted: true };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
