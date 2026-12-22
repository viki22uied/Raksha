import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { alertService } from '../services/alert.service';
import { adminService } from '../services/admin.service';
import { AppError } from '../middlewares/error.middleware';
import { ADMIN_ACTION_TYPE, AdminActionType, ROLES } from '../utils/constants';

const audit = (req: Request, action: AdminActionType, description: string) =>
  adminService.logAction(req.user!.userId, action, description, req.params.id as any, 'Alert', undefined, req);

export const getAll = asyncHandler(async (req: Request, res: Response) => {
  const { status, severity, type, touristId, assignedTo, page, limit } = req.query;
  const result = await alertService.getAll(
    { status: status as any, severity: severity as any, type: type as any, touristId: req.user!.role === ROLES.TOURIST ? req.user!.userId : (touristId as any), assignedTo: assignedTo as any },
    parseInt(page as string) || 1,
    parseInt(limit as string) || 20
  );
  res.json({ success: true, message: 'Alerts retrieved', data: result.alerts, meta: { total: result.total, page: result.page, totalPages: result.totalPages } });
});

export const getById = asyncHandler(async (req: Request, res: Response) => {
  const alert = await alertService.getById(req.params.id as any);
  const owner = (alert.touristId as any)?._id?.toString();
  if (req.user!.role === ROLES.TOURIST && owner !== req.user!.userId) {
    throw new AppError('Alert not found', 404);
  }
  res.json({ success: true, message: 'Alert retrieved', data: alert });
});

export const acknowledge = asyncHandler(async (req: Request, res: Response) => {
  const alert = await alertService.acknowledge(req.params.id as any, req.user!.userId);
  await audit(req, ADMIN_ACTION_TYPE.ALERT_ACKNOWLEDGE, 'Acknowledged alert');
  res.json({ success: true, message: 'Alert acknowledged', data: alert });
});

export const assign = asyncHandler(async (req: Request, res: Response) => {
  const alert = await alertService.assign(req.params.id as any, req.body.responderId, req.body.eta);
  await audit(req, ADMIN_ACTION_TYPE.ALERT_ASSIGN, `Assigned responder ${req.body.responderId}`);
  res.json({ success: true, message: 'Responder assigned', data: alert });
});

export const escalate = asyncHandler(async (req: Request, res: Response) => {
  const alert = await alertService.escalate(req.params.id as any, req.user!.userId);
  await audit(req, ADMIN_ACTION_TYPE.ALERT_ESCALATE, 'Escalated alert');
  res.json({ success: true, message: 'Alert escalated', data: alert });
});

export const resolve = asyncHandler(async (req: Request, res: Response) => {
  const alert = await alertService.resolve(req.params.id as any, req.user!.userId, req.body.notes, req.body.falseAlarm);
  await audit(req, ADMIN_ACTION_TYPE.ALERT_RESOLVE, 'Resolved alert');
  res.json({ success: true, message: 'Alert resolved', data: alert });
});

export const updateEta = asyncHandler(async (req: Request, res: Response) => {
  const alert = await alertService.updateEta(req.params.id as any, req.body.eta, req.user!);
  res.json({ success: true, message: 'Responder ETA updated', data: alert });
});
