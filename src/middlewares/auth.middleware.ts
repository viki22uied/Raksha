import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { User } from '../models/User';
import { logger } from '../utils/logger';

export interface AuthPayload {
  userId: string;
  role: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

/** The active user behind a token, or null. Throws when the token is not valid. */
export const authenticate = async (token: string): Promise<AuthPayload | null> => {
  const decoded = jwt.verify(token, env.JWT_SECRET) as AuthPayload;
  const user = await User.findById(decoded.userId).select('_id role isActive');
  return user?.isActive ? { userId: user._id.toString(), role: user.role } : null;
};

export const authMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        success: false,
        message: 'Access denied. No token provided.',
      });
      return;
    }

    const token = authHeader.split(' ')[1];
    const user = await authenticate(token);
    if (!user) {
      res.status(401).json({
        success: false,
        message: 'Invalid token or user is inactive.',
      });
      return;
    }

    req.user = user;

    next();
  } catch (error: any) {
    if (error.name === 'TokenExpiredError') {
      res.status(401).json({
        success: false,
        message: 'Token expired.',
      });
      return;
    }

    if (error.name === 'JsonWebTokenError') {
      res.status(401).json({
        success: false,
        message: 'Invalid token.',
      });
      return;
    }

    logger.error(error, 'Auth middleware error');
    res.status(500).json({
      success: false,
      message: 'Authentication error.',
    });
  }
};
