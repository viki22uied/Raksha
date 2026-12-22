import { Router } from 'express';
import { create, uploadDoc, getDocuments, verify, getEmergencyPacket, getFile, getProof } from '../controllers/identity.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { selfOr } from '../middlewares/access.middleware';
import { documentUpload } from '../middlewares/upload.middleware';
import { ROLES } from '../utils/constants';
import { adminMiddleware } from '../middlewares/admin.middleware';
import { validate, schemas } from '../middlewares/validate.middleware';
import { uploadLimiter } from '../middlewares/rateLimit.middleware';

const router = Router();

router.use(authMiddleware);

router.post('/create', validate(schemas.createIdentity), create);
router.post('/upload', uploadLimiter, documentUpload, validate(schemas.uploadDocument), uploadDoc);
router.get('/:touristId', validate(schemas.touristIdParam, 'params'), selfOr('touristId', ROLES.ADMIN, ROLES.RESPONDER), getDocuments);
router.get('/:touristId/documents/:documentId/file', validate(schemas.identityDocumentParams, 'params'), selfOr('touristId', ROLES.ADMIN), getFile);
router.get('/:touristId/documents/:documentId/proof', validate(schemas.identityDocumentParams, 'params'), selfOr('touristId', ROLES.ADMIN), getProof);
router.post('/:touristId/verify', adminMiddleware, validate(schemas.touristIdParam, 'params'), validate(schemas.verifyIdentity), verify);
router.get('/:touristId/emergency-packet', validate(schemas.touristIdParam, 'params'), selfOr('touristId', ROLES.ADMIN, ROLES.RESPONDER), getEmergencyPacket);

export default router;
