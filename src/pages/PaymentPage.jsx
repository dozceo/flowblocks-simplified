import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { PLAN_PRICE_INR } from '../features/entitlements.js';
import { loadRazorpayCheckout, openSubscriptionCheckout, startSubscription } from '../services/billingService.js';
import Button from '../components/ui/Button.jsx';
import Toolbar from '../components/ui/Toolbar.jsx';
import Logo from '../components/ui/Logo.jsx';
import { LoadingRow } from '../components/ui/Spinner.jsx';

const TIER_LABEL = { pro: 'Pro', max: 'Max' };

function formatLocal(ms) {
  return new Date(ms).toLocaleString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
}

export default function PaymentPage() {
  const { state } = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const tier = state?.tier;
  const trial = !!state?.trial;
  const [sub, setSub] = useState(state?.subscriptionId ? { subscriptionId: state.subscriptionId, keyId: state.keyId, startAt: state.startAt } : null);
  const [loading, setLoading] = useState(!state?.subscriptionId);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!tier || !TIER_LABEL[tier] || sub) return;
    // Reached directly from Plans (no trial confirmation step) — create/reuse the subscription
    // now. startSubscription is idempotent, so a refresh here never creates a duplicate.
    startSubscription(tier, trial)
      .then((result) => { setSub({ subscriptionId: result.subscriptionId, keyId: result.keyId, startAt: result.startAt }); setLoading(false); })
      .catch((err) => { setError(err.message || 'Could not prepare checkout.'); setLoading(false); });
  }, [tier, trial, sub]);

  if (!tier || !TIER_LABEL[tier]) {
    return <main className="sub-page">
      <Toolbar left={<Link to="/plans"><Logo /></Link>} right={null} />
      <div className="sub-content sub-content--narrow"><p>Choose a plan first.</p><Button as={Link} to="/plans" variant="primary">View plans</Button></div>
    </main>;
  }

  async function pay() {
    setOpening(true); setError('');
    try {
      await loadRazorpayCheckout();
      openSubscriptionCheckout({
        keyId: sub.keyId,
        subscriptionId: sub.subscriptionId,
        tier,
        user,
        onSuccess: () => navigate('/billing/processing', { state: { subscriptionId: sub.subscriptionId, tier } }),
        onFailure: (err) => navigate('/billing/error/payment-failed', { state: { detail: err.description } }),
        // UPI app-switch (leaving the browser to approve in GPay/PhonePe/etc.) frequently kills or
        // reloads the Checkout tab on return, so `handler` never fires even when the mandate was
        // approved — Razorpay just reports the modal as dismissed. Never treat dismiss as "the user
        // cancelled": always go confirm the real status against the webhook-verified subscription
        // doc (PaymentProcessingPage), the same way onSuccess does.
        onDismiss: () => navigate('/billing/processing', { state: { subscriptionId: sub.subscriptionId, tier } })
      });
    } catch (err) {
      navigate('/billing/error/network-outage');
    }
  }

  return (
    <main className="sub-page">
      <Toolbar left={<Link to="/plans"><Logo /></Link>} right={<Button as={Link} to="/plans" variant="plain">Change plan</Button>} />
      <div className="sub-content sub-content--narrow">
        <div className="flow-card">
          <h1>{TIER_LABEL[tier]} — authorize your payment method</h1>
          <p className="sub-lede" style={{ marginBottom: 0 }}>FlowBlocks never sees your card, UPI, or bank details. The next step opens Razorpay's own secure checkout.</p>

          {loading ? <LoadingRow center>Preparing checkout…</LoadingRow> : (
            <>
              <dl className="flow-summary">
                <div className="flow-summary__row"><dt>Plan</dt><dd>{TIER_LABEL[tier]}</dd></div>
                <div className="flow-summary__row"><dt>Amount</dt><dd>₹{PLAN_PRICE_INR[tier]}.00 / month</dd></div>
                <div className="flow-summary__row"><dt>Billing schedule</dt><dd>Monthly, auto-renews</dd></div>
                <div className="flow-summary__row"><dt>{trial ? 'Charged today' : 'Charged now'}</dt><dd className={trial ? 'flow-summary__highlight' : ''}>{trial ? '₹0' : `₹${PLAN_PRICE_INR[tier]}.00`}</dd></div>
                {trial && sub?.startAt && <div className="flow-summary__row"><dt>First charge</dt><dd>{formatLocal(sub.startAt)}</dd></div>}
                <div className="flow-summary__row"><dt>Cancellation</dt><dd>Anytime from Billing</dd></div>
              </dl>
              <p className="flow-note">Cancelling {trial ? 'before the first charge date above prevents that charge entirely' : 'keeps access until the end of your current paid period'}. Downgrading or cancelling never deletes projects, versions, or exports.</p>
              {error && <p className="notice error" role="alert">{error}</p>}
              <div className="flow-actions">
                <Button type="button" variant="primary" onClick={pay} loading={opening} disabled={!sub}>{opening ? 'Opening Razorpay…' : 'Authorize with Razorpay'}</Button>
                <Button as={Link} to="/plans" variant="plain">Cancel</Button>
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
