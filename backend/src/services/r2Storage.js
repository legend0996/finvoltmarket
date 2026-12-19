import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const requiredR2Config = () => ({
  accountId: process.env.R2_ACCOUNT_ID,
  accessKeyId: process.env.R2_ACCESS_KEY_ID,
  secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  bucketName: process.env.R2_BUCKET_NAME,
  publicUrl: (process.env.R2_PUBLIC_URL || '').replace(/\/$/, ''),
});

const r2 = requiredR2Config();

if (!r2.accountId || !r2.accessKeyId || !r2.secretAccessKey || !r2.bucketName) {
  console.warn('R2 configuration is incomplete. Campaign uploads and downloads will fail until R2 variables are set.');
}

export const r2Client = new S3Client({
  region: 'auto',
  endpoint: `https://${r2.accountId}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: r2.accessKeyId || '',
    secretAccessKey: r2.secretAccessKey || '',
  },
  forcePathStyle: true,
});

const extensionByMime = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export function createCampaignImageKey(userId, mimeType) {
  const extension = extensionByMime[mimeType];
  if (!extension) throw new Error('Unsupported campaign image type');
  return `campaigns/${userId}/${Date.now()}-${randomUUID()}.${extension}`;
}

export async function uploadCampaignImage({ userId, buffer, mimeType }) {
  const key = createCampaignImageKey(userId, mimeType);
  await r2Client.send(new PutObjectCommand({
    Bucket: r2.bucketName,
    Key: key,
    Body: buffer,
    ContentType: mimeType,
  }));

  const imageUrl = r2.publicUrl ? `${r2.publicUrl}/${key}` : null;
  return { key, url: imageUrl };
}

export async function getCampaignImageBuffer(imageKey) {
  if (!imageKey) throw new Error('Campaign image key is missing');
  const response = await r2Client.send(new GetObjectCommand({
    Bucket: r2.bucketName,
    Key: imageKey,
  }));

  if (!response.Body) throw new Error('R2 returned an empty campaign image');
  if (typeof response.Body.transformToByteArray === 'function') {
    return Buffer.from(await response.Body.transformToByteArray());
  }

  const chunks = [];
  for await (const chunk of response.Body) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

export async function deleteCampaignImage(imageKey) {
  if (!imageKey) return;
  await r2Client.send(new DeleteObjectCommand({
    Bucket: r2.bucketName,
    Key: imageKey,
  }));
}

export async function uploadPhotoObject({ userId, buffer, mimeType }) {
  const extension = extensionByMime[mimeType];
  if (!extension) throw new Error('Unsupported campaign image type');
  const key = `user-photos/${userId}/${Date.now()}-${randomUUID()}.${extension}`;
  await r2Client.send(new PutObjectCommand({
    Bucket: r2.bucketName,
    Key: key,
    Body: buffer,
    ContentType: mimeType,
  }));

  const url = r2.publicUrl ? `${r2.publicUrl}/${key}` : await getSignedUrl(r2Client, new GetObjectCommand({
    Bucket: r2.bucketName,
    Key: key,
  }), { expiresIn: 3600 });

  return { key, url };
}

export async function getPhotoObjectUrl(key) {
  if (!key) throw new Error('Photo object key is missing');
  if (r2.publicUrl) {
    return `${r2.publicUrl}/${key}`;
  }

  const url = await getSignedUrl(r2Client, new GetObjectCommand({
    Bucket: r2.bucketName,
    Key: key,
  }), { expiresIn: 3600 });

  return url;
}

export async function getPhotoAccessUrl(key) {
  if (!key) return null;
  if (r2.publicUrl) return `${r2.publicUrl}/${key}`;
  return getSignedUrl(r2Client,new GetObjectCommand({Bucket:r2.bucketName,Key:key}),{expiresIn:3600});
}
