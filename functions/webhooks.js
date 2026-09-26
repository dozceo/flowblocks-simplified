import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import crypto from 'node:crypto';

const RAZORPAY_WEBHOOK_SECRET = defineSecret('RAZORPAY_WEBHOOK_SECRET');

function getSecret(secret, envKey) {
  try {
    const val = secret.value();
    if (val) return val;
  } catch (_) {}
  return process.env[envKey] || '';
}

/**
 * Webhook endpoint for external payment notifications (e.g. Razorpay payment.captured, subscription.charged).
 */
export const razorpayWebhook = onRequest({
  region: 'us-central1',
  cors: false,
  secrets: [RAZORPAY_WEBHOOK_SECRET]
}, async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).send('Method Not Allowed');
    return;
  }

  const webhookSecret = getSecret(RAZORPAY_WEBHOOK_SECRET, 'RAZORPAY_WEBHOOK_SECRET');
  const signature = req.headers['x-razorpay-signature'];

  if (!webhookSecret) {
    res.status(501).json({ error: 'Webhook secret is not configured.' });
    return;
  }

  try {
    const shasum = crypto.createHmac('sha256', webhookSecret);
    shasum.update(JSON.stringify(req.body));
    const digest = shasum.digest('hex');

    if (digest !== signature) {
      res.status(400).json({ error: 'Invalid webhook signature.' });
      return;
    }

    // Process event payload (e.g., payment.captured, order.paid)
    res.status(200).json({ received: true });
  } catch (error) {
    res.status(500).json({ error: 'Webhook processing error.' });
  }
});
