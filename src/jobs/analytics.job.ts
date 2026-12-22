import cron from 'node-cron';
import { analyticsService } from '../services/analytics.service';
import { websocketService } from '../services/websocket.service';
import { WS_EVENTS } from '../utils/constants';
import { logger } from '../utils/logger';

/** Save the numbers for the day that just ended. */
export async function snapshotYesterday(): Promise<void> {
  const snapshot = await analyticsService.createDailySnapshot(new Date(Date.now() - 24 * 60 * 60 * 1000));
  websocketService.emitToAdmin(WS_EVENTS.ANALYTICS_UPDATED, { snapshot, timestamp: new Date() });
}

/**
 * Start all scheduled analytics jobs.
 */
export function startAnalyticsJobs(): void {
  // Daily snapshot just after midnight UTC
  cron.schedule('5 0 * * *', async () => {
    try {
      await snapshotYesterday();
      logger.info('Daily analytics snapshot completed');
    } catch (error) {
      logger.error(error, 'Daily analytics snapshot job failed');
    }
  }, { timezone: 'Etc/UTC' });

  // Send fresh numbers to admins every hour
  cron.schedule('0 * * * *', async () => {
    try {
      const metrics = await analyticsService.computeRealtime();
      websocketService.emitToAdmin(WS_EVENTS.ANALYTICS_UPDATED, { metrics, timestamp: new Date() });
    } catch (error) {
      logger.error(error, 'Hourly metrics computation failed');
    }
  });

  logger.info('Scheduled analytics jobs started');
}
