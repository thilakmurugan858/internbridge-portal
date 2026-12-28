import type { Request, Response } from 'express';
import { createApp } from '../src/app.js';
import { connectDB } from '../src/config/db.js';

const app = createApp();

export default async function handler(req: Request, res: Response) {
  const connected = await connectDB();
  if (!connected) {
    return res.status(503).json({
      success: false,
      message: 'Database connection unavailable. Please try again shortly.',
    });
  }

  return app(req, res);
}
