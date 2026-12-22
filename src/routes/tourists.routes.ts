import { Router } from 'express';
import { getAll, getById, update, uploadDocs, getEmergencyPacket } from '../controllers/tourists.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { selfOr } from '../middlewares/access.middleware';
import { responderMiddleware } from '../middlewares/admin.middleware';
import { documentUpload } from '../middlewares/upload.middleware';
import { ROLES } from '../utils/constants';
import { validate, schemas } from '../middlewares/validate.middleware';
import { uploadLimiter } from '../middlewares/rateLimit.middleware';

const router = Router();

router.use(authMiddleware);

router.get('/', responderMiddleware, getAll);
router.get('/:id', validate(schemas.objectId, 'params'), selfOr('id', ROLES.ADMIN, ROLES.RESPONDER), getById);
router.put('/:id', validate(schemas.objectId, 'params'), selfOr('id', ROLES.ADMIN), validate(schemas.updateProfile), update);
router.post('/:id/docs', uploadLimiter, validate(schemas.objectId, 'params'), selfOr('id', ROLES.ADMIN), documentUpload, validate(schemas.uploadDocument), uploadDocs);
router.get('/:id/emergency-packet', validate(schemas.objectId, 'params'), selfOr('id', ROLES.ADMIN, ROLES.RESPONDER), getEmergencyPacket);

export default router;
