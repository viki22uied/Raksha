import { Router } from 'express';
import { ping, batch, getLatest, getHistory } from '../controllers/locations.controller';
import { authMiddleware } from '../middlewares/auth.middleware';
import { selfOr, touristMiddleware } from '../middlewares/access.middleware';
import { ROLES } from '../utils/constants';
import { validate, schemas } from '../middlewares/validate.middleware';

const router = Router();

router.use(authMiddleware);

router.post('/ping', touristMiddleware, validate(schemas.locationPing), ping);
router.post('/batch', touristMiddleware, validate(schemas.locationBatch), batch);
router.get('/latest/:touristId', validate(schemas.touristIdParam, 'params'), selfOr('touristId', ROLES.ADMIN, ROLES.RESPONDER), getLatest);
router.get('/history/:touristId', validate(schemas.touristIdParam, 'params'), selfOr('touristId', ROLES.ADMIN, ROLES.RESPONDER), getHistory);

export default router;
