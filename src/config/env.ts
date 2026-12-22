import crypto from 'crypto';
import dotenv from 'dotenv';
dotenv.config();

const int = (value: string | undefined, fallback: number) => parseInt(value || '', 10) || fallback;
const NODE_ENV = process.env.NODE_ENV || 'development';

/** These values are public in this repo, so anyone could sign a token with them. */
const PUBLIC_SECRETS = ['fallback-secret', 'your-super-secret-jwt-key-change-in-production'];
const hasOwnSecret = !!process.env.JWT_SECRET && !PUBLIC_SECRETS.includes(process.env.JWT_SECRET);

export const env = {
  NODE_ENV,
  PORT: int(process.env.PORT, 3000),
  MONGO_URI: process.env.MONGO_URI || 'mongodb://localhost:27017/raksha-setu',
  // Without a secret of your own, a random one is used and logins end on restart.
  JWT_SECRET: hasOwnSecret ? process.env.JWT_SECRET! : crypto.randomBytes(32).toString('hex'),
  hasOwnSecret,
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',
  IPFS_API_URL: process.env.IPFS_API_URL || '',
  IPFS_API_KEY: process.env.IPFS_API_KEY || '',
  DOCUMENT_ENCRYPTION_KEY: process.env.DOCUMENT_ENCRYPTION_KEY || '',
  ETH_RPC_URL: process.env.ETH_RPC_URL || '',
  ETH_PRIVATE_KEY: process.env.ETH_PRIVATE_KEY || '',
  ETH_CONTRACT_ADDRESS: process.env.ETH_CONTRACT_ADDRESS || '',
  CORS_ORIGIN: process.env.CORS_ORIGIN || '*',
  RATE_LIMIT_WINDOW_MS: int(process.env.RATE_LIMIT_WINDOW_MS, 900000),
  RATE_LIMIT_MAX_REQUESTS: int(process.env.RATE_LIMIT_MAX_REQUESTS, 300),
  SOS_RATE_LIMIT_WINDOW_MS: int(process.env.SOS_RATE_LIMIT_WINDOW_MS, 60000),
  SOS_RATE_LIMIT_MAX_REQUESTS: int(process.env.SOS_RATE_LIMIT_MAX_REQUESTS, 5),
  isDev: NODE_ENV === 'development',
  isProd: NODE_ENV === 'production',
};
