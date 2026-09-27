import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { trialInfo } from '../features/entitlements.js';
import Button from '../components/ui/Button.jsx';
import Toolbar from '../components/ui/Toolbar.jsx';
import Logo from '../components/ui/Logo.jsx';

const TIER_LABEL = { pro: 'Pro', max: 'Max' };

function formatLocal(ms) {
  return new Date(ms).toLocaleString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
}

export default function PaymentSuccessPage() {
  const { state } = useLocation();
  const { profile } = useAuth();
  const tier = state?.tier || profile?.plan;
  const trial = trialInfo(profile);

  return (
    <main className="sub-page">
      <Toolbar left={<Link to="/app"><Logo /></Link>} right={<Button as={Link} to="/billing" variant="plain">Billing</Button>} />
      <div className="sub-content sub-content--narrow">
        <div className="flow-card" style={{ textAlign: 'center' }}>
          <div className="status-icon ok" style={{ margin: '0 auto 18px' }} aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M4 12l5 5L20 6" pathLength="1" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </div>
          <h1>You're on {TIER_LABEL[tier] || 'a paid plan'}</h1>
          <dl className="flow-summary" style={{ textAlign: 'left' }}>
            <div className="flow-summary__row"><dt>Active plan</dt><dd>{TIER_LABEL[tier] || tier}</dd></div>
            {trial.trialing ? (
              <div className="flow-summary__row"><dt>Trial ends / first charge</dt><dd>{trial.endsAt ? formatLocal(trial.endsAt) : 'See Billing'}</dd></div>
            ) : (
              <div className="flow-summary__row"><dt>Next renewal</dt><dd>See Billing for the exact date</dd></div>
            )}
            <div className="flow-summary__row"><dt>Current access</dt><dd>All {TIER_LABEL[tier] || ''} features unlocked now</dd></div>
          </dl>
          <p className="flow-note">A receipt is emailed to you by Razorpay after each charge. You can review invoices, usage, and cancel any time from Billing.</p>
          <div className="flow-actions" style={{ justifyContent: 'center' }}>
            <Button as={Link} to="/app" variant="primary">Back to workspace</Button>
            <Button as={Link} to="/billing" variant="plain">View Billing</Button>
          </div>
        </div>
      </div>
    </main>
  );
}
