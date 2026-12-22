// Runs before every test file. Each worker gets its own database.
const base = process.env.TEST_MONGO_URI || 'mongodb://localhost:27017';
process.env.NODE_ENV = 'test';
process.env.MONGO_URI = `${base}/raksha-test-${process.env.JEST_WORKER_ID}`;
process.env.JWT_SECRET = 'a-secret-for-tests-only';
process.env.DOCUMENT_ENCRYPTION_KEY = 'a-document-key-for-tests-only';
for (const name of ['IPFS_API_URL', 'IPFS_API_KEY', 'ETH_RPC_URL', 'ETH_PRIVATE_KEY', 'ETH_CONTRACT_ADDRESS']) {
  process.env[name] = '';
}
process.env.RATE_LIMIT_MAX_REQUESTS = '100000';
process.env.SOS_RATE_LIMIT_MAX_REQUESTS = '100000';
