import { Router, type Response } from 'express';
import type { Db } from 'mongodb';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import sgMail from '@sendgrid/mail';
import type { User } from '../contract';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth';

export function createAuthRouter(db: Db): Router {
  const router = Router();

  const users = db.collection<Omit<User, 'id'> & { _id?: unknown }>('users');
  const otpCodes = db.collection('otp_codes');

  // POST /api/auth/request-code
  router.post('/request-code', async (req, res): Promise<void> => {
    const { email } = req.body as { email?: string };

    if (!email || typeof email !== 'string' || !email.includes('@')) {
      res.status(400).json({ error: 'A valid email address is required.' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Upsert the user record so it exists
    const now = new Date().toISOString();
    const existingUser = await users.findOne({ email: normalizedEmail });
    if (!existingUser) {
      const userId = crypto.randomUUID();
      await users.insertOne({
        id: userId,
        email: normalizedEmail,
        createdAt: now,
      } as any);
    }

    // Generate a 6-digit code
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    // Delete any existing codes for this email before inserting a new one
    await otpCodes.deleteMany({ email: normalizedEmail });

    await otpCodes.insertOne({
      id: crypto.randomUUID(),
      email: normalizedEmail,
      code,
      expiresAt,
      createdAt: now,
    });

    // Send the code via SendGrid
    const apiKey = process.env.EMAIL_API_KEY;
    const fromEmail = process.env.EMAIL_FROM;

    if (!apiKey || !fromEmail) {
      res.status(500).json({ error: 'Could not send the code, please try again.' });
      return;
    }

    sgMail.setApiKey(apiKey);

    try {
      const sendPromise = sgMail.send({
        to: normalizedEmail,
        from: fromEmail,
        subject: 'Your AppForge sign-in code',
        text: `Your AppForge sign-in code is: ${code}\n\nThis code expires in 10 minutes.`,
        html: `<p>Your <strong>AppForge</strong> sign-in code is:</p><h2>${code}</h2><p>This code expires in 10 minutes.</p>`,
      });

      const timeout = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Email send timeout')), 8000)
      );

      await Promise.race([sendPromise, timeout]);
    } catch (err) {
      console.error('SendGrid error:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Could not send the code, please try again.' });
      return;
    }

    res.json({ ok: true });
  });

  // POST /api/auth/verify-code
  router.post('/verify-code', async (req, res): Promise<void> => {
    const { email, code } = req.body as { email?: string; code?: string };

    if (!email || typeof email !== 'string') {
      res.status(400).json({ error: 'Email is required.' });
      return;
    }
    if (!code || typeof code !== 'string') {
      res.status(400).json({ error: 'Code is required.' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();

    const record = await otpCodes.findOne({ email: normalizedEmail });

    if (!record) {
      res.status(400).json({ error: 'No code found for this email. Please request a new one.' });
      return;
    }

    if (new Date(record.expiresAt as string) < new Date()) {
      await otpCodes.deleteOne({ email: normalizedEmail });
      res.status(400).json({ error: 'Code has expired. Please request a new one.' });
      return;
    }

    if (record.code !== code.trim()) {
      res.status(400).json({ error: 'Incorrect code. Please try again.' });
      return;
    }

    // Invalidate the code
    await otpCodes.deleteOne({ email: normalizedEmail });

    // Fetch or create the user
    let userDoc = await users.findOne({ email: normalizedEmail });
    const nowIso = new Date().toISOString();

    if (!userDoc) {
      const userId = crypto.randomUUID();
      await users.insertOne({
        id: userId,
        email: normalizedEmail,
        createdAt: nowIso,
      } as any);
      userDoc = await users.findOne({ email: normalizedEmail });
    }

    if (!userDoc) {
      res.status(500).json({ error: 'Internal server error. Please try again.' });
      return;
    }

    const secret = process.env.JWT_SECRET;
    if (!secret) {
      res.status(500).json({ error: 'Server misconfiguration.' });
      return;
    }

    const user: User = {
      id: userDoc.id as string,
      email: userDoc.email as string,
      createdAt: userDoc.createdAt as string,
    };

    const token = jwt.sign(
      { userId: user.id, email: user.email },
      secret,
      { expiresIn: '30d' }
    );

    res.json({ token, user });
  });

  // GET /api/auth/me — protected
  router.get('/me', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const userId = req.userId;

    if (!userId) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }

    const userDoc = await users.findOne({ id: userId });

    if (!userDoc) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const user: User = {
      id: userDoc.id as string,
      email: userDoc.email as string,
      createdAt: userDoc.createdAt as string,
    };

    res.json(user);
  });

  return router;
}
