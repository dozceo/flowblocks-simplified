import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { startSubscription } from '../services/billingService.js';
import { PLAN_PRICE_INR, TRIAL_MS } from '../features/entitlements.js';
import Button from '../components/ui/Button.jsx';
import Toolbar from '../components/ui/Toolbar.jsx';
import Logo from '../components/ui/Logo.jsx';

const TIER_LABEL = { pro: 'Pro', max: 'Max' };

function formatLocal(ms) {
  return new Date(ms).toLocaleString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
}

export default function TrialConfirmPage() {
  const { state } = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const tier = state?.tier;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Shown before the real Razorpay subscription exists — computed the same way the server will
  // (now + 7 days) so the customer sees this exact value before it's sent to Razorpay.
  const [predictedStartAt] = useState(() => Date.now() + TRIAL_MS);

  if (!tier || !TIER_LABEL[tier]) {
    return <main className="sub-page">
      <Toolbar left={<Link to="/plans"><Logo /></Link>} right={null} />
      <div className="sub-content sub-content--narrow"><p>Choose a plan first.</p><Button as={Link} to="/plans" variant="primary">View plans</Button></div>
    </main>;
  }

  async function confirm() {
    setBusy(true); setError('');
    try {
      const result = await startSubscription(tier, true);
      navigate('/billing/pay', { state: { tier, trial: true, subscriptionId: result.subscriptionId, keyId: result.keyId, startAt: result.startAt } });
    } catch (err) {
      setError(err.message || 'Could not start the trial. Try again.');
      setBusy(false);
    }
  }

  return (
    <main className="sub-page">
      <Toolbar left={<Link to="/plans"><Logo /></Link>} right={<Button as={Link} to="/plans" variant="plain">Change plan</Button>} />
      <div className="sub-content sub-content--narrow">
        <div className="flow-card">
          <h1>Confirm your {TIER_LABEL[tier]} trial</h1>
          <p className="sub-lede" style={{ marginBottom: 0 }}>Seven days of {TIER_LABEL[tier]}, on us. Nothing is charged until day eight.</p>

          <dl className="flow-summary">
            <div className="flow-summary__row"><dt>Plan</dt><dd>{TIER_LABEL[tier]}</dd></div>
            <div className="flow-summary__row"><dt>Charge today</dt><dd className="flow-summary__highlight">₹0</dd></div>
            <div className="flow-summary__row"><dt>First charge amount</dt><dd>₹{PLAN_PRICE_INR[tier]}.00</dd></div>
            <div className="flow-summary__row"><dt>First charge date &amp; time</dt><dd>{formatLocal(predictedStartAt)}</dd></div>
            <div className="flow-summary__row"><dt>Then renews</dt><dd>Monthly, same date</dd></div>
            <div className="flow-summary__row"><dt>Account</dt><dd>{user?.email}</dd></div>
          </dl>

          <p className="flow-note">This is the exact date and time that will be sent to Razorpay as the subscription's start date, shown in your local time zone. On the next step you'll authorize the payment method with Razorpay — no charge happens at authorization. You can cancel from Billing any time before the date above and pay nothing.</p>

          {error && <p className="notice error" role="alert">{error}</p>}
          <div className="flow-actions">
            <Button type="button" variant="primary" onClick={confirm} loading={busy}>{busy ? 'Setting up…' : 'Confirm and continue'}</Button>
            <Button as={Link} to="/plans" variant="plain">Cancel</Button>
          </div>
        </div>
      </div>
    </main>
  );
}
