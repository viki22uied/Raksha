import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { User, IUser } from '../models/User';
import { TouristProfile } from '../models/TouristProfile';
import { AppError } from '../middlewares/error.middleware';
import { ROLES, Role } from '../utils/constants';
import { logger } from '../utils/logger';

export interface RegisterInput {
  email: string;
  password: string;
  name: string;
  phone?: string;
  role?: Role;
  nationality?: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface AuthResult {
  user: IUser;
  token: string;
}

class AuthService {
  /**
   * Public sign-up. It always makes a tourist.
   */
  async register(input: RegisterInput): Promise<AuthResult> {
    const user = await this.createUser({ ...input, role: ROLES.TOURIST });
    return { user: user.toJSON() as unknown as IUser, token: this.generateToken(user) };
  }

  /**
   * Create a user, and a profile when they are a tourist.
   */
  async createUser(input: RegisterInput): Promise<IUser> {
    const existingUser = await User.findOne({ email: input.email });
    if (existingUser) {
      throw new AppError('Email already registered', 409);
    }

    const hashedPassword = await bcrypt.hash(input.password, 12);

    const user = await User.create({
      email: input.email,
      password: hashedPassword,
      name: input.name,
      phone: input.phone,
      role: input.role || ROLES.TOURIST,
    });

    // Create tourist profile if role is tourist
    if (user.role === ROLES.TOURIST) {
      await TouristProfile.create({
        userId: user._id,
        nationality: input.nationality || 'Unknown',
      });
    }

    logger.info(`User registered: ${user._id} (${user.role})`);
    return user;
  }

  /**
   * Login with email and password.
   */
  async login(input: LoginInput): Promise<AuthResult> {
    const user = await User.findOne({ email: input.email }).select('+password');
    if (!user) {
      throw new AppError('Invalid email or password', 401);
    }

    if (!user.isActive) {
      throw new AppError('Account is deactivated', 403);
    }

    const isPasswordValid = await bcrypt.compare(input.password, user.password);
    if (!isPasswordValid) {
      throw new AppError('Invalid email or password', 401);
    }

    // Update last login
    user.lastLogin = new Date();
    await user.save();

    const token = this.generateToken(user);
    const userObj = user.toJSON();

    logger.info(`User logged in: ${user._id}`);
    return { user: userObj as unknown as IUser, token };
  }

  /**
   * Get current user profile.
   */
  async getProfile(userId: string): Promise<IUser> {
    const user = await User.findById(userId);
    if (!user) {
      throw new AppError('User not found', 404);
    }
    return user;
  }

  /**
   * Generate JWT token.
   */
  generateToken(user: IUser): string {
    return jwt.sign(
      { userId: user._id.toString(), role: user.role },
      env.JWT_SECRET as string,
      { expiresIn: env.JWT_EXPIRES_IN as any }
    );
  }
}

export const authService = new AuthService();
