import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { watchSubscription } from '../services/billingService.js';
import Button from '../components/ui/Button.jsx';
import Toolbar from '../components/ui/Toolbar.jsx';
import Logo from '../components/ui/Logo.jsx';
import Spinner from '../components/ui/Spinner.jsx';

const TIER_LABEL = { pro: 'Pro', max: 'Max' };

/**
 * We never grant access from the Razorpay Checkout success callback alone — that only means the
 * browser saw a success screen. Real entitlement comes from Razorpay's server-to-server webhook
 * landing in Firestore (functions/webhooks.js), which this page waits for by watching the
 * subscription document directly, reconciling with the server rather than trusting the client.
 */
export default function PaymentProcessingPage() {
  const { state } = useLocation();
  const navigate = useNavigate();
  const { user, retrySetup } = useAuth();
  const tier = state?.tier;
  const [slow, setSlow] = useState(false);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    if (!user) return;
    const unsubscribe = watchSubscription(user.uid, async (sub) => {
      if (!sub) return;
      if (['authenticated', 'active'].includes(sub.status)) {
        await retrySetup();
        navigate('/billing/success', { state: { tier: sub.tier, trial: sub.trial } });
      } else if (sub.status === 'cancelled' || sub.status === 'halted') {
        navigate('/billing/error/unknown-status');
      }
    });
    return unsubscribe;
  }, [user, navigate, retrySetup]);

  useEffect(() => {
    const slowTimer = setTimeout(() => setSlow(true), 12000);
    const stuckTimer = setTimeout(() => setStuck(true), 45000);
    return () => { clearTimeout(slowTimer); clearTimeout(stuckTimer); };
  }, []);

  return (
    <main className="sub-page">
      <Toolbar left={<Link to="/app"><Logo /></Link>} right={null} />
      <div className="sub-content sub-content--narrow">
        <div className="flow-card" style={{ textAlign: 'center' }}>
          <div className="processing-spin" role="status"><Spinner size={36} label="Verifying" /></div>
          <h1>Verifying your {tier && TIER_LABEL[tier] ? TIER_LABEL[tier] : ''} subscription</h1>
          <p className="sub-lede" style={{ margin: '0 auto 8px', maxWidth: '46ch' }}>
            Razorpay authorized the payment method. We're confirming the result with Razorpay before turning on your new plan — this usually takes a few seconds.
          </p>
          {slow && !stuck && <p className="flow-note">Still confirming — this can occasionally take a little longer. No charge has been missed; feel free to keep waiting.</p>}
          {stuck && (
            <>
              <p className="flow-note">This is taking longer than expected. Your authorization with Razorpay is safe — the confirmation notification is just delayed.</p>
              <div className="flow-actions" style={{ justifyContent: 'center' }}>
                <Button as={Link} to="/billing" variant="primary">Check Billing</Button>
                <Button as={Link} to="/billing/error/webhook-delay" variant="plain">What's happening?</Button>
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
