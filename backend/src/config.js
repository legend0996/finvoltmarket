import 'dotenv/config';
import path from 'node:path';

export const config = {
  port: Number(process.env.PORT || 3000),
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET || 'development-only-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  corsOrigins: (process.env.CORS_ORIGINS || '*').split(',').map((v) => v.trim()),
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 10),
  publicBaseUrl: process.env.PUBLIC_BASE_URL || 'http://localhost:3000',
  sessionDir: path.resolve(process.env.BAILEYS_SESSION_DIR || './baileys_sessions'),
  smtpHost: process.env.SMTP_HOST,
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpSecure: process.env.SMTP_SECURE === 'true',
  smtpUser: process.env.SMTP_USER,
  smtpPass: process.env.SMTP_PASS,
  smtpFrom: process.env.SMTP_FROM,
  daraja: {
    consumerKey: process.env.DARAJA_CONSUMER_KEY,
    consumerSecret: process.env.DARAJA_CONSUMER_SECRET,
    shortCode: process.env.DARAJA_SHORTCODE,
    tillNumber: process.env.DARAJA_TILL_NUMBER || process.env.DARAJA_SHORTCODE,
    passkey: process.env.DARAJA_PASSKEY,
    callbackUrl: process.env.DARAJA_CALLBACK_URL,
    environment: (process.env.DARAJA_ENV || 'sandbox').toLowerCase(),
    transactionType: process.env.DARAJA_TRANSACTION_TYPE || 'CustomerBuyGoodsOnline',
  },
};
