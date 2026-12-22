import cron from 'node-cron';
import { AdminAction } from '../models/AdminAction';
import { TouristProfile } from '../models/TouristProfile';
import { logger } from '../utils/logger';

/** Mark tourists as offline when they sent no ping in the last 10 minutes. */
export async function markOfflineTourists(): Promise<number> {
  const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000);
  const result = await TouristProfile.updateMany(
    { isOnline: true, 'lastKnownLocation.timestamp': { $lt: tenMinAgo } },
    { $set: { isOnline: false } }
  );
  return result.modifiedCount;
}

/** Delete audit logs older than one year. */
export async function deleteOldAuditLogs(): Promise<number> {
  const oneYearAgo = new Date();
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
  const result = await AdminAction.deleteMany({ timestamp: { $lt: oneYearAgo } });
  return result.deletedCount;
}

/**
 * Start cleanup jobs.
 */
export function startCleanupJobs(): void {
  cron.schedule('*/5 * * * *', async () => {
    try {
      const count = await markOfflineTourists();
      if (count > 0) logger.info(`Marked ${count} tourists as offline`);
    } catch (error) {
      logger.error(error, 'Tourist offline cleanup failed');
    }
  });

  // Monthly
  cron.schedule('0 2 1 * *', async () => {
    try {
      logger.info(`Cleaned ${await deleteOldAuditLogs()} old audit log entries`);
    } catch (error) {
      logger.error(error, 'Audit log cleanup failed');
    }
  });

  logger.info('Cleanup jobs started');
}
