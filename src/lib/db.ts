import { PrismaClient } from '@prisma/client';
const globalDB = globalThis as unknown as { pulseopsDB?: PrismaClient };
export const db = globalDB.pulseopsDB ?? new PrismaClient();
if (process.env.NODE_ENV !== 'production') globalDB.pulseopsDB = db;
