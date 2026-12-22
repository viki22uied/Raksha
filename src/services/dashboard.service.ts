import { analyticsService } from './analytics.service';
import { websocketService } from './websocket.service';
import { WS_EVENTS } from '../utils/constants';
import { logger } from '../utils/logger';

let timer: NodeJS.Timeout | null = null;

/**
 * Tell admins that the dashboard numbers changed. Many changes close together
 * become one event.
 */
export function notifyDashboard(delayMs = 1000): void {
  if (timer) return;
  timer = setTimeout(async () => {
    timer = null;
    try {
      websocketService.emitToAdmin(WS_EVENTS.ADMIN_DASHBOARD_UPDATE, await analyticsService.computeRealtime());
    } catch (error) {
      logger.error(error, 'Dashboard update failed');
    }
  }, delayMs);
  timer.unref();
}
