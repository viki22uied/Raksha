import { env } from './env';

export interface Web3Config {
  rpcUrl: string;
  privateKey: string;
  contractAddress: string;
}

export const getWeb3Config = (): Web3Config => ({
  rpcUrl: env.ETH_RPC_URL,
  privateKey: env.ETH_PRIVATE_KEY,
  contractAddress: env.ETH_CONTRACT_ADDRESS,
});

export const isWeb3Configured = (): boolean =>
  !!(env.ETH_RPC_URL && env.ETH_PRIVATE_KEY && env.ETH_CONTRACT_ADDRESS);
