import { Server as HTTPServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { env } from './env';
import { authenticate } from '../middlewares/auth.middleware';
import { ROLES } from '../utils/constants';
import { logger } from '../utils/logger';

let io: SocketIOServer | null = null;

export const initWebSocket = (httpServer: HTTPServer): SocketIOServer => {
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: env.CORS_ORIGIN,
      methods: ['GET', 'POST'],
    },
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  // Clients send their JWT: io(url, { auth: { token } })
  io.use(async (socket, next) => {
    try {
      const user = await authenticate(socket.handshake.auth?.token);
      if (!user) return next(new Error('Unauthorized'));
      socket.data.user = user;
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const { userId, role } = socket.data.user;

    // The role decides the room, so nobody can listen to someone else's data.
    socket.join(role === ROLES.ADMIN ? 'admin' : `${role}:${userId}`);
    logger.info(`WebSocket client connected: ${socket.id} (${role})`);

    socket.on('disconnect', (reason) => {
      logger.info(`WebSocket client disconnected: ${socket.id}, reason: ${reason}`);
    });
  });

  logger.info('WebSocket server initialized');
  return io;
};

export const getIO = (): SocketIOServer => {
  if (!io) {
    throw new Error('WebSocket server not initialized. Call initWebSocket first.');
  }
  return io;
};
