import mongoose from 'mongoose';
import { env } from './env';
import { logger } from '../utils/logger';

export const isDBConnected = (): boolean => mongoose.connection.readyState === 1;

/** Connect, and keep trying until the database answers. */
export const connectDB = async (retryMs = 5000): Promise<void> => {
  for (;;) {
    try {
      const { connection } = await mongoose.connect(env.MONGO_URI, {
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 5000,
        socketTimeoutMS: 45000,
      });
      logger.info(`MongoDB connected: ${connection.host}/${connection.name}`);
      return;
    } catch (error) {
      logger.error(error, 'MongoDB connection failed. Check MONGO_URI. Trying again soon');
      await new Promise((resolve) => setTimeout(resolve, retryMs));
    }
  }
};

mongoose.connection.on('disconnected', () => {
  logger.warn('MongoDB disconnected');
});

mongoose.connection.on('error', (err: Error) => {
  logger.error(err, 'MongoDB connection error');
});
