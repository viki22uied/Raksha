import { ChildProcess, spawn } from 'child_process';
import crypto from 'crypto';
import http from 'http';
import { AddressInfo } from 'net';
import { ContractFactory, JsonRpcProvider, Wallet } from 'ethers';
import request from 'supertest';
import app from '../src/app';
import { env } from '../src/config/env';
import { closeDB, makeUser, openDB, TestUser } from './helpers/db';

const { compile } = require('../contracts/compile');
const artifact = require('../contracts/IdentityRegistry.json');

const file = Buffer.from('%PDF-1.4 a passport');
const api = request(app);
let admin: TestUser, tourist: TestUser, other: TestUser;
let chain: ChildProcess, ipfs: http.Server | undefined;

/** A small stand-in for IPFS. CI sets TEST_IPFS_URL to use a real node. */
async function fakeIpfs(): Promise<string> {
  const files = new Map<string, Buffer>();
  ipfs = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c)).on('end', () => {
      const target = new URL(req.url!, 'http://x');
      if (target.pathname.endsWith('/cat')) return res.end(files.get(target.searchParams.get('arg')!));
      const body = Buffer.concat(chunks);
      const boundary = req.headers['content-type']!.split('boundary=')[1];
      const data = body.subarray(body.indexOf('\r\n\r\n') + 4, body.lastIndexOf(`\r\n--${boundary}`));
      const cid = `test-${crypto.createHash('sha256').update(data).digest('hex')}`;
      files.set(cid, data);
      res.end(JSON.stringify({ Hash: cid }));
    });
  });
  await new Promise<void>((resolve) => ipfs!.listen(0, resolve));
  return `http://localhost:${(ipfs.address() as AddressInfo).port}`;
}

/** Start a local Ethereum chain. The key is a public test key that anvil always uses. */
const TEST_KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
async function startChain(): Promise<string> {
  chain = spawn(process.execPath, [require.resolve('@foundry-rs/anvil/bin.mjs'), '--port', '0'], { detached: process.platform !== 'win32' });
  return new Promise((resolve, reject) => {
    let output = '';
    chain.stdout!.on('data', (data) => {
      output += data;
      const address = output.match(/Listening on (\S+)/);
      if (address) resolve(`http://${address[1]}`);
    });
    chain.on('exit', () => reject(new Error(`anvil stopped: ${output}`)));
  });
}
function stopChain() {
  if (!chain?.pid || chain.exitCode !== null) return;
  // anvil runs as a child of the npm wrapper, so stop the whole group.
  try { process.platform === 'win32' ? chain.kill() : process.kill(-chain.pid); } catch { /* already stopped */ }
}

const upload = (user: TestUser, type = 'passport') =>
  api.post('/api/identity/upload').set(user.auth).field('documentType', type)
    .attach('document', file, { filename: 'passport.pdf', contentType: 'application/pdf' });

beforeAll(async () => {
  await openDB();
  [admin, tourist, other] = await Promise.all([makeUser('admin'), makeUser('tourist'), makeUser('tourist')]);
}, 60000);

afterAll(async () => {
  stopChain();
  ipfs?.close();
  await closeDB();
});

describe('Identity without IPFS and Ethereum', () => {
  it('should say that nothing was stored instead of making up IDs', async () => {
    const { body } = await upload(other).expect(201);
    expect(body.data).toMatchObject({ ipfsStatus: 'not_configured', anchorStatus: 'not_configured' });
    expect(body.data.ipfsCid).toBeUndefined();
    expect(body.data.ethereumTxHash).toBeUndefined();
    await api.get(`/api/identity/${other.id}/documents/${body.data._id}/file`).set(other.auth).expect(404);
  });

  it('should keep the same DID, with no user ID inside it', async () => {
    const first = await api.post('/api/identity/create').set(tourist.auth).send({}).expect(201);
    const second = await api.post('/api/identity/create').set(tourist.auth).send({}).expect(201);
    expect(first.body.data.did).toMatch(/^did:raksha:[0-9a-f]{32}$/);
    expect(first.body.data.did).not.toContain(tourist.id);
    expect(second.body.data.did).toBe(first.body.data.did);
    await api.post('/api/identity/create').set(tourist.auth).send({ touristId: other.id }).expect(403);
  });

  it('should reject other file types and missing files', async () => {
    await api.post('/api/identity/upload').set(tourist.auth)
      .attach('document', Buffer.from('x'), { filename: 'x.html', contentType: 'text/html' }).expect(400);
    await api.post('/api/identity/upload').set(tourist.auth).expect(400);
  });
});

describe('Identity with IPFS and Ethereum', () => {
  let id: string;

  beforeAll(async () => {
    env.IPFS_API_URL = process.env.TEST_IPFS_URL || (await fakeIpfs());
    env.ETH_RPC_URL = await startChain();
    env.ETH_PRIVATE_KEY = TEST_KEY;
    const provider = new JsonRpcProvider(env.ETH_RPC_URL);
    const contract = await new ContractFactory(artifact.abi, artifact.bytecode, new Wallet(env.ETH_PRIVATE_KEY, provider)).deploy();
    await contract.waitForDeployment();
    env.ETH_CONTRACT_ADDRESS = await contract.getAddress();
    provider.destroy();
  }, 60000);

  it('should have a compiled contract that matches the source', () => {
    expect(compile()).toEqual(artifact);
  }, 60000);

  it('should store the file on IPFS and its hash on Ethereum', async () => {
    // Two at once also checks that the wallet does not reuse a nonce.
    const [{ body }, second] = await Promise.all([upload(tourist), upload(tourist, 'visa')]);
    expect(second.body.data.anchorStatus).toBe('done');
    expect(body.data).toMatchObject({ ipfsStatus: 'done', anchorStatus: 'done' });
    expect(body.data.ethereumTxHash).toMatch(/^0x[0-9a-f]{64}$/);
    id = body.data._id;

    const raw = await fetch(`${env.IPFS_API_URL}/api/v0/cat?arg=${body.data.ipfsCid}`, { method: 'POST' });
    expect(Buffer.from(await raw.arrayBuffer()).includes('passport')).toBe(false);
  }, 60000);

  it('should give the file back and prove it was not changed', async () => {
    const path = `/api/identity/${tourist.id}/documents/${id}`;
    const { body } = await api.get(`${path}/file`).set(tourist.auth).expect(200);
    expect(body.equals(file)).toBe(true);
    await api.get(`${path}/file`).set(other.auth).expect(403);
    const proof = await api.get(`${path}/proof`).set(tourist.auth).expect(200);
    expect(proof.body.data.matches).toBe(true);
  }, 60000);

  it('should verify documents, and only for admins', async () => {
    const path = `/api/identity/${tourist.id}/verify`;
    await api.post(path).set(tourist.auth).send({ approved: true }).expect(403);
    await api.post(path).set(admin.auth).send({}).expect(400);
    await api.post(path).set(admin.auth).send({ approved: true, documentId: id }).expect(200);
    const docs = await api.get(`/api/identity/${tourist.id}`).set(tourist.auth).expect(200);
    expect(docs.body.data).toHaveLength(2);
    const packet = await api.get(`/api/identity/${tourist.id}/emergency-packet`).set(admin.auth).expect(200);
    expect(packet.body.data.identityDocuments).toHaveLength(1);
  });

  it('should save the record as failed when both services are down', async () => {
    env.IPFS_API_URL = 'http://127.0.0.1:1';
    env.ETH_CONTRACT_ADDRESS = '0x0000000000000000000000000000000000000001';
    stopChain();
    const { body } = await upload(tourist).expect(201);
    expect(body.data).toMatchObject({ ipfsStatus: 'failed', anchorStatus: 'failed' });
  }, 60000);
});
