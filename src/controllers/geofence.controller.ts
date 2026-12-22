import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { geofenceService } from '../services/geofence.service';
import { adminService } from '../services/admin.service';
import { ADMIN_ACTION_TYPE, AdminActionType } from '../utils/constants';

const audit = (req: Request, action: AdminActionType, description: string, id: string) =>
  adminService.logAction(req.user!.userId, action, description, id, 'GeoFence', undefined, req);

export const create = asyncHandler(async (req: Request, res: Response) => {
  const geofence = await geofenceService.create(req.body, req.user!.userId);
  await audit(req, ADMIN_ACTION_TYPE.GEOFENCE_CREATE, `Created ${geofence.name}`, geofence._id.toString());
  res.status(201).json({ success: true, message: 'Geofence created', data: geofence });
});

export const getAll = asyncHandler(async (req: Request, res: Response) => {
  const activeOnly = (req.query.active as any) === 'true';
  const geofences = await geofenceService.getAll(activeOnly);
  res.json({ success: true, message: 'Geofences retrieved', data: geofences });
});

export const getById = asyncHandler(async (req: Request, res: Response) => {
  const geofence = await geofenceService.getById(req.params.id as any);
  res.json({ success: true, message: 'Geofence retrieved', data: geofence });
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  const geofence = await geofenceService.update(req.params.id as any, req.body);
  await audit(req, ADMIN_ACTION_TYPE.GEOFENCE_UPDATE, `Updated ${geofence.name}`, geofence._id.toString());
  res.json({ success: true, message: 'Geofence updated', data: geofence });
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  await geofenceService.delete(req.params.id as any);
  await audit(req, ADMIN_ACTION_TYPE.GEOFENCE_DELETE, 'Deactivated geofence', req.params.id as any);
  res.json({ success: true, message: 'Geofence deactivated', data: null });
});

export const check = asyncHandler(async (req: Request, res: Response) => {
  const { lat, lng } = req.body;
  const results = await geofenceService.checkAllZones(lat, lng);
  res.json({ success: true, message: 'Geofence check complete', data: results });
});
