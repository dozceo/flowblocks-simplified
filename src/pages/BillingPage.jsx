import React, { useEffect, useRef, useState } from 'react';
import { useFocusTrap } from '../components/ui/useFocusTrap.js';
import { Link } from 'react-router-dom';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { entitlementsFor, trialInfo } from '../features/entitlements.js';
import { cancelSubscription, watchAiUsage, watchInvoices, watchSubscription } from '../services/billingService.js';
import Button from '../components/ui/Button.jsx';
import Panel from '../components/ui/Panel.jsx';
import Toolbar from '../components/ui/Toolbar.jsx';
import Logo from '../components/ui/Logo.jsx';

const TIER_LABEL = { free: 'Free', pro: 'Pro', max: 'Max' };
const STATUS_LABEL = { none: 'Free', trialing: 'Trial active', active: 'Active', halted: 'Payment halted', cancelled: 'Cancelled', created: 'Awaiting authorization', authenticated: 'Confirming' };

function formatDate(ms) {
  if (!ms) return '—';
  return new Date(ms).toLocaleString(undefined, { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
}
function formatMoney(paise) {
  return typeof paise === 'number' ? `₹${(paise / 100).toFixed(2)}` : '—';
}

export default function BillingPage() {
  const { user, profile, logout } = useAuth();
  const plan = profile?.plan || 'free';
  const entitlements = entitlementsFor(plan);
  const trial = trialInfo(profile);

  const [sub, setSub] = useState(null);
  const [usage, setUsage] = useState(null);
  const [invoices, setInvoices] = useState([]);
  const [cancelState, setCancelState] = useState('idle'); // idle | confirming | submitting | done
  const cancelRef = useRef(null);
  useFocusTrap(cancelRef, cancelState !== 'idle');
  const [cancelResult, setCancelResult] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    const unsubs = [watchSubscription(user.uid, setSub), watchAiUsage(user.uid, setUsage), watchInvoices(user.uid, setInvoices)];
    return () => unsubs.forEach((fn) => fn());
  }, [user]);

  const aiLimit = entitlements.aiMonthlyLimit;
  const aiCount = usage?.count || 0;
  const aiPct = aiLimit ? Math.min(100, Math.round((aiCount / aiLimit) * 100)) : 0;

  const hasCharged = sub?.status === 'active' && sub?.currentStart && sub.currentStart <= Date.now();
  const effectiveCancelDate = hasCharged ? sub?.currentEnd : Date.now();

  async function confirmCancel() {
    setCancelState('submitting'); setError('');
    try {
      const result = await cancelSubscription();
      setCancelResult(result);
      setCancelState('done');
    } catch (err) {
      setError(err.message || 'Could not cancel. Try again.');
      setCancelState('confirming');
    }
  }

  const canCancel = sub && !['cancelled', 'completed', 'expired'].includes(sub.status);

  return (
    <main className="sub-page">
      <Toolbar left={<Link to="/"><Logo /></Link>} right={<>
        <Button as={Link} to="/app" variant="plain">Workspace</Button>
        <Button as={Link} to="/settings" variant="plain">Settings</Button>
        <Button type="button" variant="plain" onClick={logout}>Log out</Button>
      </>} />
      <div className="sub-content">
        <h1>Billing</h1>
        <p className="sub-lede">Your plan, usage, and payment history for {user?.email}.</p>

        <div className="billing-grid">
          <Panel className="billing-card">
            <h2>Current plan</h2>
            <p className="billing-plan-name">{TIER_LABEL[plan]}</p>
            <span className={`billing-status-pill ${profile?.planStatus || (plan === 'free' ? 'none' : 'active')}`}>
              {STATUS_LABEL[profile?.planStatus] || (plan === 'free' ? 'Free' : 'Active')}
            </span>

            {profile?.compPlan && (
              <p style={{ marginTop: 14, fontSize: 14, color: 'var(--label-2)' }}>
                Complimentary {TIER_LABEL[profile.compPlan] || profile.compPlan} access, granted by FlowBlocks. It isn’t billed and stays in place whatever happens to a paid subscription.
              </p>
            )}

            {trial.trialing && (
              <p style={{ marginTop: 14, fontSize: 14, color: 'var(--label-2)' }}>
                Trial ends and the first charge of {formatMoney(sub?.amountPaise)} happens on <strong>{formatDate(trial.endsAt)}</strong>. Cancel before then to pay nothing.
              </p>
            )}
            {!trial.trialing && plan !== 'free' && sub?.status === 'active' && (
              <p style={{ marginTop: 14, fontSize: 14, color: 'var(--label-2)' }}>
                Next charge of {formatMoney(sub?.amountPaise)} on <strong>{formatDate(sub?.chargeAt)}</strong>.
              </p>
            )}
            {sub?.lastPaymentFailure && sub.status !== 'halted' && (
              <p className="notice" role="status" style={{ marginTop: 14 }}>A recent charge attempt didn't go through. Razorpay will retry automatically — no action needed unless you see this repeatedly.</p>
            )}
            {profile?.planStatus === 'halted' && (
              <p className="notice error" role="alert" style={{ marginTop: 14 }}>Payment could not be collected after several attempts, so your account moved to Free. Your projects and versions are untouched — subscribe again from Plans to restore Pro/Max limits.</p>
            )}

            <dl className="info-list" style={{ marginTop: 20 }}>
              <div><dt>Projects</dt><dd>{entitlements.projectLimit == null ? 'Unlimited' : `${entitlements.projectLimit} max`}</dd></div>
              <div><dt>Blocks &amp; connections per project</dt><dd>{entitlements.nodeEdgeLimit ? `${entitlements.nodeEdgeLimit.toLocaleString()} combined` : entitlements.nodeLimit ? `${entitlements.nodeLimit} blocks` : 'Unlimited'}</dd></div>
              <div><dt>Named versions</dt><dd>{entitlements.versionLimit == null ? 'Unlimited' : `${entitlements.versionLimit} per project`}</dd></div>
              <div><dt>3D controls</dt><dd>{entitlements.threeDFull ? 'Full controls' : 'Preview only'}</dd></div>
              <div><dt>GLB 3D export</dt><dd>{entitlements.glbExport ? 'Included' : 'Max only'}</dd></div>
            </dl>

            <div>
              <p style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.03em', color: 'var(--label-3)', margin: '0 0 4px' }}>AI requests this period</p>
              <div className="usage-bar"><div className="usage-bar__fill" style={{ width: `${aiLimit ? aiPct : 6}%` }} /></div>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--label-2)' }}>{aiCount} used{aiLimit ? ` of ${aiLimit}` : ' — unlimited, subject to fair use'}</p>
            </div>

            <div className="shell-actions" style={{ marginTop: 22 }}>
              {plan !== 'max' && <Button as={Link} to="/plans" variant="primary">{plan === 'free' ? 'Upgrade plan' : 'Change plan'}</Button>}
              {canCancel && <Button type="button" variant="danger" onClick={() => setCancelState('confirming')}>Cancel subscription</Button>}
            </div>
          </Panel>

          <Panel className="billing-card">
            <h2>Invoices</h2>
            {invoices.length === 0 && <p style={{ color: 'var(--label-2)', fontSize: 14 }}>No invoices yet. One appears here after your first charge.</p>}
            {invoices.map((inv) => (
              <div className="invoice-row" key={inv.id}>
                <div>
                  <div>{TIER_LABEL[inv.tier] || inv.tier} — {formatMoney(inv.amountPaise)}</div>
                  <div className="invoice-row__meta">{formatDate(inv.createdAt)}{inv.invoiceNumber ? ` · #${inv.invoiceNumber}` : ''}</div>
                  {inv.gstStatus === 'pending_gst_configuration' && <div className="gst-pending-note">GST breakdown pending account setup</div>}
                </div>
                {inv.pdfUrl ? <Button as="a" href={inv.pdfUrl} target="_blank" rel="noreferrer" variant="plain" size="sm">Download</Button> : <span className="invoice-row__meta">Unavailable</span>}
              </div>
            ))}
          </Panel>
        </div>
      </div>

      {cancelState !== 'idle' && (
        <div className="modal-backdrop" role="presentation">
          <div className="panel confirm-card" ref={cancelRef} role="dialog" aria-modal="true" aria-labelledby="cancel-title">
            {cancelState !== 'done' ? (
              <>
                <h2 id="cancel-title">Cancel your {TIER_LABEL[plan]} subscription?</h2>
                <p>{hasCharged
                  ? <>You'll keep {TIER_LABEL[plan]} access until <strong>{formatDate(effectiveCancelDate)}</strong>, the end of your current paid period. No further charge happens after that. Your projects, versions, and exports are never deleted — over-limit work just stays read-only above Free limits from that date.</>
                  : <>No payment has been collected yet, so cancelling now means <strong>you will not be charged</strong>. Access ends immediately and your account returns to Free. Your projects, versions, and exports stay exactly as they are.</>}
                </p>
                {error && <p className="notice error" role="alert">{error}</p>}
                <div>
                  <Button type="button" onClick={() => setCancelState('idle')} disabled={cancelState === 'submitting'}>Keep subscription</Button>
                  <Button type="button" variant="danger" solid onClick={confirmCancel} disabled={cancelState === 'submitting'}>{cancelState === 'submitting' ? 'Cancelling…' : 'Confirm cancellation'}</Button>
                </div>
              </>
            ) : (
              <>
                <h2 id="cancel-title">Cancellation confirmed</h2>
                <p>{cancelResult?.cancelAtCycleEnd
                  ? <>Your subscription is cancelled. You keep {TIER_LABEL[plan]} access until <strong>{formatDate(cancelResult.effectiveAt)}</strong>, then your account moves to Free automatically. All projects and versions remain intact.</>
                  : <>Your subscription is cancelled effective immediately, and <strong>no charge will occur</strong>. Your account is back on Free — all projects and versions remain intact.</>}
                </p>
                <div><Button type="button" variant="primary" onClick={() => setCancelState('idle')}>Done</Button></div>
              </>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
