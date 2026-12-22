import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { env } from '../config/env';
import { User } from '../models/User';
import { ROLES } from '../utils/constants';

/** Makes the first admin: ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run create-admin */
async function createAdmin() {
  const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password, ADMIN_NAME: name = 'Admin' } = process.env;
  if (!email || !password || password.length < 8) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 8 characters)');
  }
  await mongoose.connect(env.MONGO_URI);
  if (await User.exists({ email })) throw new Error('This email is already registered');
  await User.create({ email, name, password: await bcrypt.hash(password, 12), role: ROLES.ADMIN });
  console.log(`Admin created: ${email}`);
  process.exit(0);
}

createAdmin().catch((err) => { console.error('Failed:', err.message); process.exit(1); });
