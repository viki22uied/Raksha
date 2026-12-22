import os from 'os';
import mongoose from 'mongoose';
import { env } from '../../src/config/env';
import { authService } from '../../src/services/auth.service';

export async function openDB(): Promise<void> {
  // Jest cannot run the driver's own import('os'), so pass it in.
  await mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 5000, runtimeAdapters: { os } });
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((model) => model.syncIndexes()));
}

export async function closeDB(): Promise<void> {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}

let count = 0;
export async function makeUser(role: 'tourist' | 'responder' | 'admin') {
  const user = await authService.createUser({
    email: `${role}${++count}@example.com`, password: 'password123', name: `${role} ${count}`, role, nationality: 'Indian',
  });
  const token = authService.generateToken(user);
  return { id: user._id.toString(), email: user.email, token, auth: { Authorization: `Bearer ${token}` } };
}

export type TestUser = Awaited<ReturnType<typeof makeUser>>;

export async function waitFor<T>(check: () => Promise<T | null | undefined | false>, ms = 5000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error('Timed out');
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
}
