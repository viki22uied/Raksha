import { env } from './env';

export interface IPFSConfig {
  apiUrl: string;
  apiKey: string;
}

export const getIPFSConfig = (): IPFSConfig => ({
  apiUrl: env.IPFS_API_URL.replace(/\/+$/, ''),
  apiKey: env.IPFS_API_KEY,
});

/** Files are encrypted before upload, so the key is needed too. */
export const isIPFSConfigured = (): boolean => !!(env.IPFS_API_URL && env.DOCUMENT_ENCRYPTION_KEY);
