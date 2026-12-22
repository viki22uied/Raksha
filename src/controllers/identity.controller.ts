import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { identityService } from '../services/identity.service';
import { adminService } from '../services/admin.service';
import { AppError } from '../middlewares/error.middleware';
import { ADMIN_ACTION_TYPE, ROLES } from '../utils/constants';

export const create = asyncHandler(async (req: Request, res: Response) => {
  const touristId = req.body.touristId || req.user!.userId;
  if (touristId !== req.user!.userId && req.user!.role !== ROLES.ADMIN) {
    throw new AppError('You cannot create an identity for someone else', 403);
  }
  const result = await identityService.createIdentity(touristId);
  res.status(201).json({ success: true, message: 'Identity DID created', data: result });
});

export const uploadDoc = asyncHandler(async (req: Request, res: Response) => {
  if (!req.file) {
    res.status(400).json({ success: false, message: 'No file uploaded' });
    return;
  }
  const touristId = req.user!.userId;
  const doc = await identityService.uploadDocument(touristId, req.body.documentType, req.file);
  res.status(201).json({ success: true, message: 'Identity document uploaded', data: doc });
});

export const getDocuments = asyncHandler(async (req: Request, res: Response) => {
  const docs = await identityService.getDocuments(req.params.touristId as any);
  res.json({ success: true, message: 'Identity documents retrieved', data: docs });
});

export const verify = asyncHandler(async (req: Request, res: Response) => {
  const { approved, rejectionReason, documentId } = req.body;
  const doc = await identityService.verifyDocument(req.params.touristId as any, req.user!.userId, approved, rejectionReason, documentId);
  await adminService.logAction(req.user!.userId, ADMIN_ACTION_TYPE.IDENTITY_VERIFY, `Marked ${doc.did} as ${doc.verificationStatus}`, doc._id.toString(), 'IdentityDoc', undefined, req);
  res.json({ success: true, message: `Identity ${doc.verificationStatus}`, data: doc });
});

export const getEmergencyPacket = asyncHandler(async (req: Request, res: Response) => {
  const packet = await identityService.getEmergencyPacket(req.params.touristId as any);
  res.json({ success: true, message: 'Emergency identity packet retrieved', data: packet });
});

export const getFile = asyncHandler(async (req: Request, res: Response) => {
  const { doc, data } = await identityService.getFile(req.params.touristId as any, req.params.documentId as any);
  res.setHeader('Content-Type', doc.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(doc.originalFilename)}`);
  res.send(data);
});

export const getProof = asyncHandler(async (req: Request, res: Response) => {
  const proof = await identityService.getProof(req.params.touristId as any, req.params.documentId as any);
  res.json({ success: true, message: proof.matches ? 'Hash matches Ethereum' : 'No matching hash on Ethereum', data: proof });
});
