import { Types } from 'mongoose';
import { GeoFence, IGeoFence } from '../models/GeoFence';
import { isPointInPolygon, distanceToPolygonEdge, Coordinate } from '../utils/geo';
import { alertService } from './alert.service';
import { websocketService } from './websocket.service';
import { TouristProfile } from '../models/TouristProfile';
import { ALERT_TYPE, ALERT_SEVERITY, RISK_LEVEL, WS_EVENTS } from '../utils/constants';
import { AppError } from '../middlewares/error.middleware';
import { logger } from '../utils/logger';

export interface ZoneCheckResult {
  zoneId: Types.ObjectId;
  zoneName: string;
  riskLevel: string;
  isInside: boolean;
  distanceToEdge: number;
}

/** Higher number wins when zones overlap. */
const RISK_ORDER: string[] = [RISK_LEVEL.SAFE, RISK_LEVEL.CAUTION, RISK_LEVEL.DANGER, RISK_LEVEL.RESTRICTED];

class GeofenceService {
  /**
   * Create a new geofence.
   */
  async create(data: Partial<IGeoFence>, createdBy: string): Promise<IGeoFence> {
    const geofence = await GeoFence.create({
      ...data,
      createdBy: new Types.ObjectId(createdBy),
    });

    logger.info(`Geofence created: ${geofence.name} (${geofence._id})`);
    return geofence;
  }

  /**
   * Get all geofences.
   */
  async getAll(activeOnly = false): Promise<IGeoFence[]> {
    const query = activeOnly ? { isActive: true } : {};
    return GeoFence.find(query)
      .populate('createdBy', 'name email')
      .sort({ watchPriority: -1, createdAt: -1 })
      .lean() as unknown as IGeoFence[];
  }

  /**
   * Get geofence by ID.
   */
  async getById(id: string): Promise<IGeoFence> {
    const geofence = await GeoFence.findById(id)
      .populate('createdBy', 'name email');

    if (!geofence) {
      throw new AppError('Geofence not found', 404);
    }

    return geofence;
  }

  /**
   * Update a geofence.
   */
  async update(id: string, data: Partial<IGeoFence>): Promise<IGeoFence> {
    const geofence = await GeoFence.findByIdAndUpdate(
      id,
      { $set: data },
      { returnDocument: 'after', runValidators: true }
    );

    if (!geofence) {
      throw new AppError('Geofence not found', 404);
    }

    logger.info(`Geofence updated: ${geofence.name}`);
    return geofence;
  }

  /**
   * Delete a geofence (soft delete by deactivating).
   */
  async delete(id: string): Promise<void> {
    const geofence = await GeoFence.findByIdAndUpdate(id, { isActive: false });
    if (!geofence) {
      throw new AppError('Geofence not found', 404);
    }
    logger.info(`Geofence deactivated: ${geofence.name}`);
  }

  /**
   * Get the active zone that contains a point. The riskiest one wins.
   */
  async checkPoint(lat: number, lng: number): Promise<ZoneCheckResult | null> {
    const inside = (await this.checkAllZones(lat, lng)).filter((zone) => zone.isInside);
    inside.sort((a, b) => RISK_ORDER.indexOf(b.riskLevel) - RISK_ORDER.indexOf(a.riskLevel));
    return inside[0] ?? null;
  }

  /**
   * Check all zones for a given point and return full results.
   */
  async checkAllZones(lat: number, lng: number): Promise<ZoneCheckResult[]> {
    const activeGeofences = await GeoFence.find({ isActive: true }).lean();
    const point: Coordinate = { lat, lng };
    const results: ZoneCheckResult[] = [];

    for (const fence of activeGeofences) {
      const polygon = fence.polygon.map((p) => ({ lat: p.lat, lng: p.lng }));
      const isInside = isPointInPolygon(point, polygon);
      const distanceToEdge = distanceToPolygonEdge(point, polygon);

      results.push({
        zoneId: fence._id as Types.ObjectId,
        zoneName: fence.name,
        riskLevel: fence.riskLevel,
        isInside,
        distanceToEdge,
      });
    }

    return results;
  }

  /**
   * Save the zone a tourist is in now, and raise an alert when they left a
   * safe zone or entered a risky one.
   */
  async trackZone(touristId: string, lat: number, lng: number, zone: ZoneCheckResult | null): Promise<void> {
    const before = await TouristProfile.findOneAndUpdate(
      { userId: touristId },
      { $set: { currentZoneId: zone?.zoneId ?? null } }
    ).lean();
    const previousId = before?.currentZoneId?.toString();
    if (!before || previousId === zone?.zoneId.toString()) return;

    if (zone && zone.riskLevel !== RISK_LEVEL.SAFE) {
      await this.reportBreach('entered', touristId, lat, lng, zone);
    } else if (!zone && previousId) {
      const left = await GeoFence.findById(previousId).lean();
      if (left?.isActive && left.riskLevel === RISK_LEVEL.SAFE) {
        await this.reportBreach('left', touristId, lat, lng, {
          zoneId: left._id as Types.ObjectId,
          zoneName: left.name,
          riskLevel: left.riskLevel,
          isInside: false,
          distanceToEdge: distanceToPolygonEdge({ lat, lng }, left.polygon),
        });
      }
    }
  }

  /**
   * Create the alert and event for a crossed boundary.
   */
  private async reportBreach(
    direction: 'entered' | 'left',
    touristId: string,
    lat: number,
    lng: number,
    zone: ZoneCheckResult
  ): Promise<void> {
    // Determine severity based on risk level
    let severity: any = ALERT_SEVERITY.LOW;
    if (zone.riskLevel === RISK_LEVEL.DANGER) severity = ALERT_SEVERITY.HIGH;
    else if (zone.riskLevel === RISK_LEVEL.RESTRICTED) severity = ALERT_SEVERITY.CRITICAL;
    else if (zone.riskLevel === RISK_LEVEL.CAUTION) severity = ALERT_SEVERITY.MEDIUM;

    const alert = await alertService.create({
      type: ALERT_TYPE.GEOFENCE_BREACH,
      severity,
      cause: `Tourist ${direction} ${zone.zoneName} (${zone.riskLevel} zone)`,
      description: `Distance to boundary: ${Math.round(zone.distanceToEdge)}m`,
      touristId,
      location: { lat, lng },
      geofenceId: zone.zoneId.toString(),
    });

    websocketService.emitToAdmin(WS_EVENTS.GEOFENCE_BREACH, {
      touristId,
      direction,
      zoneId: zone.zoneId,
      zoneName: zone.zoneName,
      riskLevel: zone.riskLevel,
      lat,
      lng,
      alertId: alert._id,
      timestamp: new Date(),
    });

    logger.warn(`Geofence breach: tourist ${touristId} ${direction} ${zone.zoneName}`);
  }
}

export const geofenceService = new GeofenceService();
