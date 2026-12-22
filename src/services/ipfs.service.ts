import { getIPFSConfig, isIPFSConfigured } from '../config/ipfs';
import { AppError } from '../middlewares/error.middleware';
import { logger } from '../utils/logger';

export interface IPFSUploadResult {
  cid: string;
  url: string;
}

class IPFSService {
  private async call(path: string, body?: FormData): Promise<Response> {
    const { apiUrl, apiKey } = getIPFSConfig();
    const response = await fetch(`${apiUrl}/api/v0/${path}`, {
      method: 'POST',
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
      body,
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`IPFS returned ${response.status}`);
    return response;
  }

  /** Add and pin a file. Returns null when IPFS is not set up. */
  async upload(data: Buffer): Promise<IPFSUploadResult | null> {
    if (!isIPFSConfigured()) return null;
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(data)]), 'document');
    const { Hash } = (await (await this.call('add?pin=true', form)).json()) as { Hash: string };
    logger.info(`File uploaded to IPFS: ${Hash}`);
    return { cid: Hash, url: `ipfs://${Hash}` };
  }

  async fetchByCid(cid: string): Promise<Buffer> {
    if (!isIPFSConfigured()) throw new AppError('IPFS is not set up', 503);
    try {
      const response = await this.call(`cat?arg=${encodeURIComponent(cid)}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      logger.error(error, `Failed to fetch IPFS file ${cid}`);
      throw new AppError('Could not read the file from IPFS', 502);
    }
  }
}

export const ipfsService = new IPFSService();
