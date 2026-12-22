import { Request, Response } from 'express';
import { isDBConnected } from '../config/db';
import { isIPFSConfigured } from '../config/ipfs';
import { isWeb3Configured } from '../config/web3';
import { lstmService } from '../services/lstm.service';
import { asyncHandler } from '../utils/asyncHandler';

export const healthCheck = asyncHandler(async (_req: Request, res: Response) => {
  const connected = isDBConnected();
  const uptime = process.uptime();
  const memUsage = process.memoryUsage();

  res.status(connected ? 200 : 503).json({
    success: connected,
    message: connected ? 'RakshaSetu API is running' : 'Database is not available',
    data: {
      status: connected ? 'healthy' : 'unhealthy',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      uptime: `${Math.floor(uptime / 3600)}h ${Math.floor((uptime % 3600) / 60)}m ${Math.floor(uptime % 60)}s`,
      database: connected ? 'connected' : 'disconnected',
      anomalyModel: lstmService.version,
      ipfs: isIPFSConfigured() ? 'configured' : 'not configured',
      ethereum: isWeb3Configured() ? 'configured' : 'not configured',
      memory: {
        heapUsed: `${(memUsage.heapUsed / 1024 / 1024).toFixed(2)} MB`,
        rss: `${(memUsage.rss / 1024 / 1024).toFixed(2)} MB`,
      },
    },
  });
});
