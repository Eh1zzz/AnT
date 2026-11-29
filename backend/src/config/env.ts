import path from 'path';
import dotenv from 'dotenv';
import { buildEnv } from './buildEnv';
import { logger } from '../utils/logger';

// Always load backend/.env, regardless of the directory the process was started from.
// (config/ -> src/ -> backend/  — same depth for ts sources and the compiled dist/ output)
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const built = buildEnv(process.env);
built.warnings.forEach((w) => logger.warn(w));

export const env = built.env;
