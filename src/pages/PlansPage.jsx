import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { trialInfo } from '../features/entitlements.js';
import Button from '../components/ui/Button.jsx';
import Toolbar from '../components/ui/Toolbar.jsx';
import Logo from '../components/ui/Logo.jsx';

const PLANS = [
  {
    id: 'free', name: 'Free', price: '₹0',
    outcome: 'Create and refine a system, understand its structure, and keep a portable copy.',
    features: ['3 editable local projects', '100 blocks per project', '10 AI requests per month', 'Named versions (7 per project)', '3D depth view preview', 'Mermaid, GraphIR JSON, SVG, PNG export']
  },
  {
    id: 'pro', name: 'Pro', price: '₹99', featured: true, badge: '7-day free trial',
    outcome: 'Grow projects to 6,000 blocks and connections, use 100 AI requests each month, keep every milestone, and share polished views.',
    features: ['Unlimited projects', '6,000 blocks and connections per project', '100 AI requests per month', 'Unlimited named versions', 'Full 3D controls and guided tour', 'Portable modules and 3D PNG snapshot']
  },
  {
    id: 'max', name: 'Max', price: '₹999',
    outcome: 'Work without a system-size limit, use AI without a routine request cap, and export a complete 3D model for reviews and presentations.',
    features: ['Everything in Pro', 'No project-size limit', 'AI without a routine numeric cap, subject to fair use', 'GLB 3D model export', 'Full 3D controls and guided tour']
  }
];

function ctaFor(plan, profilePlan, trial, navigate) {
  if (plan.id === 'free') {
    return { label: profilePlan === 'free' ? 'Continue free' : 'Back to Free features', onClick: () => navigate('/app') };
  }
  if (profilePlan === plan.id) {
    return { label: 'Current plan', disabled: true, onClick: () => {} };
  }
  if (!trial.trialUsed) {
    return { label: `Try ${plan.name} for 7 days`, onClick: () => navigate('/plans/confirm', { state: { tier: plan.id } }) };
  }
  return { label: `Get ${plan.name} — ${plan.price}/month`, onClick: () => navigate('/billing/pay', { state: { tier: plan.id, trial: false } }) };
}

export default function PlansPage() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const plan = profile?.plan || 'free';
  const trial = trialInfo(profile);

  return (
    <main className="sub-page">
      <Toolbar left={<Link to="/"><Logo /></Link>} right={<Button as={Link} to="/app" variant="plain">Workspace</Button>} />
      <div className="sub-content">
        <h1>Choose how far you want to take your system.</h1>
        <p className="sub-lede">Map a system once, then explore it as an editable canvas, Mermaid source, and 3D model. Ask AI about the system, plan changes, and build from the same authoritative model.</p>

        <div className="plan-grid">
          {PLANS.map((p) => {
            const cta = ctaFor(p, plan, trial, navigate);
            return (
              <div key={p.id} className={`plan-card${p.featured ? ' featured' : ''}`}>
                {p.badge && <span className="plan-card__badge">{p.badge}</span>}
                <h2>{p.name}</h2>
                <div className="plan-card__price">{p.price}<small>{p.id === 'free' ? '' : ' /month'}</small></div>
                <p className="plan-card__outcome">{p.outcome}</p>
                <ul className="plan-card__features">{p.features.map((f) => <li key={f}>{f}</li>)}</ul>
                <div className="plan-card__cta">
                  <Button type="button" variant={p.featured ? 'primary' : 'default'} className="block" onClick={cta.onClick} disabled={cta.disabled}>{cta.label}</Button>
                </div>
                {p.id !== 'free' && !trial.trialUsed && (
                  <p className="plan-card__terms">₹0 today. Your first payment is exactly seven days after you confirm, unless you cancel before then. Renews monthly. Cancel anytime from Billing.</p>
                )}
              </div>
            );
          })}
        </div>

        <div className="plans-links">
          <details>
            <summary style={{ cursor: 'pointer', color: 'var(--accent)', fontSize: '13.5px' }}>Compare all features</summary>
            <div className="compare-table-wrap" style={{ marginTop: 12 }}>
              <table className="compare-table">
                <thead><tr><th>Feature</th><th>Free</th><th>Pro</th><th>Max</th></tr></thead>
                <tbody>
                  <tr><td>Projects</td><td>3</td><td>Unlimited</td><td>Unlimited</td></tr>
                  <tr><td>Blocks and connections</td><td>100 blocks</td><td>6,000 combined</td><td>Unlimited</td></tr>
                  <tr><td>AI Ask, Plan, Build</td><td>10 / month</td><td>100 / month</td><td>Unlimited, fair use</td></tr>
                  <tr><td>Named versions</td><td>7</td><td>Unlimited</td><td>Unlimited</td></tr>
                  <tr><td>3D depth view</td><td>Preview</td><td>Full controls</td><td>Full controls</td></tr>
                  <tr><td>3D PNG snapshot</td><td>—</td><td>✓</td><td>✓</td></tr>
                  <tr><td>Portable modules</td><td>—</td><td>✓</td><td>✓</td></tr>
                  <tr><td>GLB 3D export</td><td>—</td><td>—</td><td>✓</td></tr>
                </tbody>
              </table>
            </div>
          </details>
          <details>
            <summary style={{ cursor: 'pointer', color: 'var(--accent)', fontSize: '13.5px' }}>How trial and cancellation work</summary>
            <div className="terms-block" style={{ marginTop: 12 }}>
              <h3>Seven-day trial</h3>
              <p>Choosing a Pro or Max trial unlocks that plan's benefits immediately for seven consecutive 24-hour periods. ₹0 is charged during days 1–7. The first charge — ₹99 for Pro or ₹999 for Max — is billed on day 8, at the exact date and time shown before you confirm. Renewals follow monthly from that date.</p>
              <h3 style={{ marginTop: 12 }}>Cancelling</h3>
              <p>Cancel from Billing any time before day 8 and you will never be charged. One trial is available per account; switching between Pro and Max during the trial does not restart the seven days. Cancelling an active paid plan keeps your access until the end of the period you already paid for. Cancelling or a failed payment never deletes projects, versions, or exports — your work stays readable and GraphIR JSON export remains available on Free.</p>
            </div>
          </details>
        </div>
      </div>
    </main>
  );
}
