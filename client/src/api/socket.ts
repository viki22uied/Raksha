import { io, Socket } from 'socket.io-client';

const WS_URL = import.meta.env.VITE_WS_URL || (import.meta.env.PROD ? '/' : 'http://localhost:3000');

class SocketService {
  private socket: Socket | null = null;

  connect(): Socket {
    if (this.socket?.connected) return this.socket;
    this.socket = io(WS_URL, {
      transports: ['websocket', 'polling'],
      auth: { token: localStorage.getItem('raksha_token') },
    });
    this.socket.on('connect', () => console.log('[WS] Connected:', this.socket?.id));
    this.socket.on('disconnect', (reason) => console.log('[WS] Disconnected:', reason));
    return this.socket;
  }

  on(event: string, cb: (data: any) => void) { this.socket?.on(event, cb); }
  off(event: string, cb?: (data: any) => void) { this.socket?.off(event, cb); }

  disconnect() { this.socket?.disconnect(); this.socket = null; }

  get isConnected() { return this.socket?.connected ?? false; }
}

export const socketService = new SocketService();
export default socketService;
