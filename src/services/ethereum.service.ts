import { Contract, JsonRpcProvider, Wallet, ZeroHash } from 'ethers';
import { getWeb3Config, isWeb3Configured } from '../config/web3';
import { logger } from '../utils/logger';

export interface AnchorResult {
  txHash: string;
  blockNumber: number;
}

const ABI = [
  'function anchorIdentity(string did, bytes32 hash)',
  'function getAnchor(string did) view returns (bytes32)',
];

class EthereumService {
  private queue: Promise<unknown> = Promise.resolve();

  private async withContract<T>(use: (contract: Contract) => Promise<T>): Promise<T> {
    const { rpcUrl, privateKey, contractAddress } = getWeb3Config();
    const provider = new JsonRpcProvider(rpcUrl, undefined, { staticNetwork: true });
    try {
      return await use(new Contract(contractAddress, ABI, new Wallet(privateKey, provider)));
    } finally {
      provider.destroy();
    }
  }

  /** Save a SHA-256 hash on chain. Returns null when Ethereum is not set up. */
  async anchorHash(contentHash: string, did: string): Promise<AnchorResult | null> {
    if (!isWeb3Configured()) return null;

    // One at a time, so two uploads never use the same wallet nonce.
    const run = this.queue.then(() =>
      this.withContract(async (contract) => {
        const tx = await contract.anchorIdentity(did, `0x${contentHash}`);
        const receipt = await tx.wait(1, 90000);
        logger.info(`Identity anchored on Ethereum: ${receipt.hash}`);
        return { txHash: receipt.hash as string, blockNumber: receipt.blockNumber as number };
      })
    );
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Read the saved hash, or null when there is none. */
  async readAnchor(did: string): Promise<string | null> {
    if (!isWeb3Configured()) return null;
    const hash: string = await this.withContract((contract) => contract.getAnchor(did));
    return hash === ZeroHash ? null : hash.slice(2);
  }
}

export const ethereumService = new EthereumService();
