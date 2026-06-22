import { Router } from 'express';
import type { Db } from 'mongodb';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import sgMail from '@sendgrid/mail';
import type { User } from '../contract';
import { HttpError } from '../middleware/error';

/**
 * POST /api/auth/login  — request a one-time sign-in code via email
 * POST /api/auth/verify — verify the code and receive a JWT + user object
 */
export function createAuthRouter(db: Db): Router {
  const router = Router();

  const users = db.collection<User & { _id?: unknown }>('users');
  const otpCodes = db.collection('otp_codes');

  // ── POST /api/auth/login ─────────────────────────────────────────────────
  // Body: { email: string }
  // Response: { success: boolean }
  router.post('/login', async (req, res): Promise<void> => {
    const { email } = req.body as { email?: string };

    if (!email || typeof email !== 'string' || !email.includes('@')) {
      throw new HttpError(400, 'A valid email address is required.');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const now = new Date().toISOString();

    // Upsert user — create the record on first sign-in
    const existing = await users.findOne({ email: normalizedEmail });
    if (!existing) {
      await users.insertOne({
        email: normalizedEmail,
        createdAt: now,
      } as User & { _id?: unknown });
    }

    // Generate a 6-digit numeric code, valid for 10 minutes
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    // Replace any existing code for this address
    await otpCodes.deleteMany({ email: normalizedEmail });
    await otpCodes.insertOne({
      email: normalizedEmail,
      code,
      expiresAt,
      createdAt: now,
    });

    // Send the code via SendGrid
    const apiKey = process.env.EMAIL_API_KEY;
    const fromEmail = process.env.EMAIL_FROM;

    if (!apiKey || !fromEmail) {
      throw new HttpError(500, 'Could not send the code, please try again.');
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
      throw new HttpError(500, 'Could not send the code, please try again.');
    }

    res.json({ success: true });
  });

  // ── POST /api/auth/verify ────────────────────────────────────────────────
  // Body: { email: string; code: string }
  // Response: { token: string; user: any }
  router.post('/verify', async (req, res): Promise<void> => {
    const { email, code } = req.body as { email?: string; code?: string };

    if (!email || typeof email !== 'string') {
      throw new HttpError(400, 'Email is required.');
    }
    if (!code || typeof code !== 'string') {
      throw new HttpError(400, 'Code is required.');
    }

    const normalizedEmail = email.trim().toLowerCase();

    const record = await otpCodes.findOne({ email: normalizedEmail });

    if (!record) {
      throw new HttpError(400, 'No code found for this email. Please request a new one.');
    }

    if (new Date(record.expiresAt as string) < new Date()) {
      await otpCodes.deleteOne({ email: normalizedEmail });
      throw new HttpError(400, 'Code has expired. Please request a new one.');
    }

    if (record.code !== code.trim()) {
      throw new HttpError(400, 'Incorrect code. Please try again.');
    }

    // Invalidate the used code
    await otpCodes.deleteOne({ email: normalizedEmail });

    // Fetch (or create) the user document
    let userDoc = await users.findOne({ email: normalizedEmail });
    if (!userDoc) {
      const nowIso = new Date().toISOString();
      await users.insertOne({
        email: normalizedEmail,
        createdAt: nowIso,
      } as User & { _id?: unknown });
      userDoc = await users.findOne({ email: normalizedEmail });
    }

    if (!userDoc) {
      throw new HttpError(500, 'Internal server error. Please try again.');
    }

    // Sign a JWT keyed on the MongoDB _id
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      throw new HttpError(500, 'Server misconfiguration.');
    }

    const token = jwt.sign(
      { userId: userDoc._id!.toString(), email: userDoc.email },
      secret,
      { expiresIn: '30d' }
    );

    const user: User = {
      email: userDoc.email,
      createdAt: userDoc.createdAt,
    };

    res.json({ token, user });
  });

  return router;
}
