import { Request, Response, NextFunction } from 'express';
import { ROLES } from '../utils/constants';

/**
 * Lets people reach their own records, plus the given roles.
 */
export const selfOr = (param: string, ...roles: string[]) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const { userId, role } = req.user!;
    if (req.params[param] === userId || roles.includes(role)) return next();
    res.status(403).json({ success: false, message: 'You cannot open this record.' });
  };
};

export const touristMiddleware = (req: Request, res: Response, next: NextFunction): void => {
  if (req.user!.role === ROLES.TOURIST) return next();
  res.status(403).json({ success: false, message: 'Access denied. Tourist role required.' });
};
