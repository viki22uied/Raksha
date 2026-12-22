import { Types } from 'mongoose';
import { LocationPing, ILocationPing } from '../models/LocationPing';
import { touristService } from './tourist.service';
import { geofenceService } from './geofence.service';
import { anomalyService } from './anomaly.service';
import { websocketService } from './websocket.service';
import { notifyDashboard } from './dashboard.service';
import { IAnomaly } from '../models/Anomaly';
import { ANOMALY_THRESHOLDS, RISK_LEVEL, WS_EVENTS } from '../utils/constants';
import { logger } from '../utils/logger';

export interface PingInput {
  lat: number;
  lng: number;
  altitude?: number;
  speed?: number;
  heading?: number;
  accuracy?: number;
  battery?: number;
  accelerometer?: { x: number; y: number; z: number };
  timestamp?: Date;
}

class LocationService {
  /**
   * Ingest a single location ping.
   */
  async ingestPing(touristId: string, pingData: PingInput): Promise<ILocationPing> {
    const [ping] = await this.savePings(touristId, [pingData]);
    return ping;
  }

  /**
   * Ingest a batch of location pings, such as after a phone was offline.
   */
  async ingestBatch(touristId: string, pings: PingInput[]): Promise<{ ingested: number }> {
    const saved = await this.savePings(touristId, pings);
    logger.info(`Batch ingested ${saved.length} pings for tourist ${touristId}`);
    return { ingested: saved.length };
  }

  private async savePings(touristId: string, input: PingInput[]): Promise<ILocationPing[]> {
    const pings = input
      .map((p) => ({ ...p, timestamp: p.timestamp ? new Date(p.timestamp) : new Date() }))
      .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
    const zones = await Promise.all(pings.map((p) => geofenceService.checkPoint(p.lat, p.lng)));

    const saved = await LocationPing.insertMany(
      pings.map((p, i) => ({
        ...p,
        touristId: new Types.ObjectId(touristId),
        zoneId: zones[i]?.zoneId,
        zoneName: zones[i]?.zoneName,
        isInsideSafeZone: zones[i]?.riskLevel === RISK_LEVEL.SAFE,
      }))
    );

    // Old pings that arrive late must not move the tourist back.
    const last = pings[pings.length - 1];
    if (await touristService.updateLocation(touristId, last.lat, last.lng, last.timestamp)) {
      for (let i = 0; i < pings.length; i++) {
        await geofenceService.trackZone(touristId, pings[i].lat, pings[i].lng, zones[i]);
      }
      websocketService.emitToAdmin(WS_EVENTS.TOURIST_LOCATION_UPDATE, {
        touristId,
        lat: last.lat,
        lng: last.lng,
        speed: last.speed,
        battery: last.battery,
        zone: zones[zones.length - 1]?.zoneName,
        timestamp: last.timestamp,
      });
      notifyDashboard();
    }

    this.runAnomalyDetection(touristId).catch((err) =>
      logger.error(err, 'Background anomaly detection failed')
    );
    return saved as unknown as ILocationPing[];
  }

  /**
   * Get latest ping for a tourist.
   */
  async getLatest(touristId: string): Promise<ILocationPing | null> {
    return LocationPing.findOne({ touristId: new Types.ObjectId(touristId) })
      .sort({ timestamp: -1 })
      .lean() as unknown as ILocationPing | null;
  }

  /**
   * Get location history for a tourist.
   */
  async getHistory(
    touristId: string,
    startDate?: Date,
    endDate?: Date,
    page = 1,
    limit = 50
  ): Promise<{
    pings: ILocationPing[];
    total: number;
    page: number;
    totalPages: number;
  }> {
    const query: any = { touristId: new Types.ObjectId(touristId) };

    if (startDate || endDate) {
      query.timestamp = {};
      if (startDate) query.timestamp.$gte = startDate;
      if (endDate) query.timestamp.$lte = endDate;
    }

    const skip = (page - 1) * limit;
    const [pings, total] = await Promise.all([
      LocationPing.find(query)
        .sort({ timestamp: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      LocationPing.countDocuments(query),
    ]);

    return {
      pings: pings as unknown as ILocationPing[],
      total,
      page,
      totalPages: Math.ceil(total / limit),
    };
  }

  /**
   * Get recent pings for anomaly detection.
   */
  async getRecentSequence(
    touristId: string,
    count: number = ANOMALY_THRESHOLDS.SEQUENCE_LENGTH
  ): Promise<ILocationPing[]> {
    return LocationPing.find({ touristId: new Types.ObjectId(touristId) })
      .sort({ timestamp: -1 })
      .limit(count)
      .lean() as unknown as ILocationPing[];
  }

  /**
   * Check the most recent pings for anomalies.
   */
  async runAnomalyDetection(touristId: string): Promise<IAnomaly | null> {
    return anomalyService.analyzeSequence(touristId, await this.getRecentSequence(touristId));
  }
}

export const locationService = new LocationService();
