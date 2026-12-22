import cron from 'node-cron';
import { TouristProfile } from '../models/TouristProfile';
import { locationService } from '../services/location.service';
import { logger } from '../utils/logger';

/** Check every online tourist again, in case a check after a ping failed. */
export async function sweepOnlineTourists(): Promise<number> {
  const online = await TouristProfile.find({ isOnline: true }).select('userId').lean();
  let found = 0;
  for (const { userId } of online) {
    try {
      if (await locationService.runAnomalyDetection(userId.toString())) found++;
    } catch (error) {
      logger.error(error, `Anomaly check failed for tourist ${userId}`);
    }
  }
  logger.info(`Anomaly sweep: checked ${online.length} tourists, found ${found}`);
  return found;
}

/**
 * Start anomaly detection batch jobs.
 */
export function startAnomalyJobs(): void {
  // Every 15 minutes
  cron.schedule('*/15 * * * *', async () => {
    try {
      await sweepOnlineTourists();
    } catch (error) {
      logger.error(error, 'Anomaly detection sweep failed');
    }
  });

  logger.info('Anomaly detection jobs started');
}
