import React from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import Button from '../components/ui/Button.jsx';

/**
 * One page per failure mode so each gets plain-language wording and the ONE safe next step that
 * actually applies — never a generic "something went wrong," and never a claim that a payment
 * failed when its status is genuinely still unknown (see 'webhook-delay' / 'unknown-status').
 */
const CASES = {
  'authorization-failed': {
    title: "Razorpay couldn't authorize that payment method",
    body: 'Your bank or card issuer declined the authorization request. No subscription was created and nothing was charged.',
    action: { label: 'Try a different payment method', to: '/plans' }
  },
  'payment-failed': {
    title: 'That payment attempt failed',
    body: 'Razorpay reported the payment as failed before completing authorization. No subscription is active and nothing was charged.',
    action: { label: 'Try again', to: '/plans' }
  },
  'checkout-expired': {
    title: 'That checkout session expired',
    body: "Razorpay's checkout window timed out before you finished. Nothing was charged, and no subscription was created.",
    action: { label: 'Start again', to: '/plans' }
  },
  'checkout-cancelled': {
    title: 'Checkout was closed',
    body: 'You closed the Razorpay checkout window before authorizing. Nothing was charged, and no subscription was created — your plan is unchanged.',
    action: { label: 'Back to plans', to: '/plans' }
  },
  'subscription-halted': {
    title: 'Your subscription was halted',
    body: 'Razorpay could not collect a recurring charge after several attempts and stopped trying. Your account has moved to Free. Nothing in your projects, versions, or exports was affected.',
    action: { label: 'Check Billing', to: '/billing' }
  },
  'webhook-delay': {
    title: "Confirmation is taking longer than usual — nothing is wrong yet",
    body: "Razorpay authorized your payment method. We're still waiting on their confirmation notification to finish activating the plan. This is a delay, not a failure — your authorization is not lost, and you have not been charged twice or incorrectly.",
    action: { label: 'Check Billing', to: '/billing' }
  },
  'invoice-unavailable': {
    title: 'This invoice PDF is temporarily unavailable',
    body: "The charge itself succeeded — only the downloadable invoice hasn't finished generating on Razorpay's side yet. It will appear in Billing shortly.",
    action: { label: 'Back to Billing', to: '/billing' }
  },
  'network-outage': {
    title: 'Could not reach the payment service',
    body: 'Your connection or Razorpay is temporarily unreachable. Nothing was charged, and no subscription was created.',
    action: { label: 'Retry', to: '/plans' }
  },
  'unknown-status': {
    title: "We can't confirm the current status yet",
    body: "Something interrupted the usual confirmation flow. We don't yet know whether your subscription is active — please don't retry payment, since a duplicate subscription is exactly what we want to avoid. Check Billing for the authoritative, server-verified status before doing anything else.",
    action: { label: 'Check Billing', to: '/billing' }
  }
};

export default function BillingErrorPage() {
  const { kind } = useParams();
  const { state } = useLocation();
  const info = CASES[kind] || CASES['unknown-status'];

  return (
    <main className="error-page">
      <div className="error-card">
        <div className="status-icon warn" aria-hidden="true">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M12 8v5M12 16.5h.01M4.5 19h15a1 1 0 0 0 .87-1.5l-7.5-13a1 1 0 0 0-1.74 0l-7.5 13A1 1 0 0 0 4.5 19Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></svg>
        </div>
        <h1>{info.title}</h1>
        <p>{info.body}</p>
        {state?.detail && <p style={{ fontSize: 13, color: 'var(--label-3)' }}>Detail: {state.detail}</p>}
        <div className="shell-actions">
          <Button as={Link} to={info.action.to} variant="primary">{info.action.label}</Button>
          <Button as={Link} to="/app" variant="plain">Return to workspace</Button>
        </div>
        <p style={{ marginTop: 22, fontSize: 12.5, color: 'var(--label-3)' }}>
          Still stuck? Contact support with your account email and the approximate time this happened.
        </p>
      </div>
    </main>
  );
}
