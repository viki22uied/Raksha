import http from 'http';
import mongoose from 'mongoose';
import app from './app';
import { env } from './config/env';
import { connectDB } from './config/db';
import { initWebSocket } from './config/websocket';
import { logger } from './utils/logger';
import { startAnalyticsJobs } from './jobs/analytics.job';
import { startAnomalyJobs } from './jobs/anomaly.job';
import { startCleanupJobs } from './jobs/cleanup.job';

const httpServer = http.createServer(app);
const io = initWebSocket(httpServer);

// Listen first, so /api/health can say when the database is the problem.
httpServer.listen(env.PORT, () => {
  logger.info(`
╔══════════════════════════════════════════════╗
║        RakshaSetu API Server Started         ║
╠══════════════════════════════════════════════╣
║  Environment : ${env.NODE_ENV.padEnd(30)}║
║  Port        : ${String(env.PORT).padEnd(30)}║
║  API URL     : http://localhost:${String(env.PORT).padEnd(13)}║
║  WebSocket   : Enabled                       ║
╚══════════════════════════════════════════════╝
  `);
  if (!env.hasOwnSecret) {
    logger.warn('JWT_SECRET is not set. A random one is in use, so logins end on restart.');
  }
});

connectDB().then(() => {
  startAnalyticsJobs();
  startAnomalyJobs();
  startCleanupJobs();
});

// Graceful shutdown
let stopping = false;
const shutdown = (signal: string) => {
  if (stopping) return;
  stopping = true;
  logger.info(`${signal} received. Shutting down gracefully...`);
  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10000).unref();
  // This also closes the HTTP server.
  io.close(async () => {
    await mongoose.disconnect();
    logger.info('Server closed');
    process.exit(0);
  });
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
