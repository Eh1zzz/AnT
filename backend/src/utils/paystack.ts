import crypto from 'crypto';
import axios from 'axios';
import { env } from '../config/env';
import { AppError } from './AppError';
import { verifyWebhookSignature } from './webhookSignature';

const BASE = 'https://api.paystack.co';

/** Built per call so a missing key is a clean 503, not a crash at import time. */
function client() {
  if (!env.paystack.secretKey) throw new AppError('Payments are not configured on this server', 503);
  return axios.create({
    baseURL: BASE,
    timeout: 15_000,
    headers: { Authorization: `Bearer ${env.paystack.secretKey}`, 'Content-Type': 'application/json' },
  });
}

export interface PaystackInitPayload {
  email: string;
  amount: number;            // kobo (₦ × 100)
  currency: 'NGN';
  reference: string;
  callback_url: string;
  metadata?: Record<string, unknown>;
}
export interface PaystackInitResponse { authorization_url: string; access_code: string; reference: string }

/** Initialize a Paystack transaction and return the hosted-checkout URL. */
export async function initializePayment(payload: PaystackInitPayload): Promise<PaystackInitResponse> {
  const { data } = await client().post('/transaction/initialize', payload);
  if (!data?.status || !data?.data?.authorization_url) throw new Error(data?.message ?? 'Paystack init failed');
  return data.data as PaystackInitResponse;
}

/** Server-to-server lookup of a transaction (the source of truth for "was it paid, and for how much"). */
export async function fetchTransaction(reference: string): Promise<{ status: string; amount: number; currency: string }> {
  const { data } = await client().get(`/transaction/verify/${encodeURIComponent(reference)}`);
  const t = data?.data;
  if (!data?.status || !t || typeof t.status !== 'string' || typeof t.amount !== 'number' || typeof t.currency !== 'string')
    throw new Error('Unexpected response from Paystack verify');
  return { status: t.status, amount: t.amount, currency: t.currency };
}

/** `raw` must be the unparsed request body (Buffer from express.raw). */
export const validateWebhookSignature = (raw: Buffer, signature: string | undefined) =>
  verifyWebhookSignature(raw, signature, env.paystack.secretKey);

/** Unguessable, unique order reference. */
export const generateReference = (prefix = 'ANT') =>
  `${prefix}-${Date.now()}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
