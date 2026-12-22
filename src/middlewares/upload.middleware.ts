import multer from 'multer';
import { AppError } from './error.middleware';

const TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

/** One PDF, JPEG or PNG, up to 10 MB. */
export const documentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, done) =>
    TYPES.includes(file.mimetype) ? done(null, true) : done(new AppError('Only PDF, JPEG and PNG files are allowed', 400)),
}).single('document');
