import fs from 'fs';
import path from 'path';
import { ContractFactory, JsonRpcProvider, Wallet } from 'ethers';
import { env } from '../config/env';

async function deploy() {
  if (!env.ETH_RPC_URL || !env.ETH_PRIVATE_KEY) {
    throw new Error('Set ETH_RPC_URL and ETH_PRIVATE_KEY first');
  }
  const file = path.join(__dirname, '../../contracts/IdentityRegistry.json');
  const { abi, bytecode } = JSON.parse(fs.readFileSync(file, 'utf8'));
  const wallet = new Wallet(env.ETH_PRIVATE_KEY, new JsonRpcProvider(env.ETH_RPC_URL));
  const contract = await new ContractFactory(abi, bytecode, wallet).deploy();
  await contract.waitForDeployment();
  console.log(`ETH_CONTRACT_ADDRESS=${await contract.getAddress()}`);
  process.exit(0);
}

deploy().catch((err) => { console.error('Deploy failed:', err.message); process.exit(1); });
