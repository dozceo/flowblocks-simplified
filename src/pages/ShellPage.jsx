import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { httpsCallable } from 'firebase/functions';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { entitlementsFor } from '../features/entitlements.js';
import { functions } from '../firebase/config.js';
import Button from '../components/ui/Button.jsx';
import Panel from '../components/ui/Panel.jsx';
import Toolbar from '../components/ui/Toolbar.jsx';
import Logo from '../components/ui/Logo.jsx';

const RAZORPAY_KEY_ID = import.meta.env.VITE_RAZORPAY_KEY_ID || '';
const CHECKOUT_SCRIPT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';

const SIGN_IN_METHOD_LABEL = { 'google.com': 'Signed in with Google', password: 'Signed in with email' };
function signInMethodLabel(user) {
  const providerId = user?.providerData?.[0]?.providerId;
  return SIGN_IN_METHOD_LABEL[providerId] || 'Signed in';
}

function loadRazorpayScript() {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${CHECKOUT_SCRIPT_SRC}"]`);
    if (existing) { existing.addEventListener('load', () => resolve()); return; }
    const script = document.createElement('script');
    script.src = CHECKOUT_SCRIPT_SRC;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Could not load Razorpay checkout.'));
    document.body.appendChild(script);
  });
}

export default function ShellPage({ page }) {
  const { user, profile, logout, retrySetup } = useAuth();
  const plan = profile?.plan || 'free';
  const entitlements = entitlementsFor(plan);
  const [checkoutBusy, setCheckoutBusy] = useState(null);
  const [checkoutError, setCheckoutError] = useState('');
  const [supportIdCopied, setSupportIdCopied] = useState(false);

  async function copySupportId() {
    try {
      await navigator.clipboard.writeText(profile?.personalWorkspaceId || '');
      setSupportIdCopied(true);
      setTimeout(() => setSupportIdCopied(false), 2000);
    } catch (_) { /* clipboard unavailable */ }
  }

  async function upgrade(targetPlan) {
    if (!functions) { setCheckoutError('Billing is unavailable right now.'); return; }
    setCheckoutError('');
    setCheckoutBusy(targetPlan);
    try {
      await loadRazorpayScript();
      const createOrder = httpsCallable(functions, 'createBillingOrder');
      const { data: order } = await createOrder({ plan: targetPlan });

      const razorpay = new window.Razorpay({
        key: RAZORPAY_KEY_ID,
        amount: order.amount,
        currency: order.currency,
        order_id: order.orderId,
        name: 'FlowBlocks',
        description: `Upgrade to ${targetPlan.toUpperCase()} plan`,
        prefill: { email: user?.email || '', name: user?.displayName || '' },
        notes: { plan: targetPlan },
        theme: { color: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#0071e3' },
        handler: async (response) => {
          try {
            const verify = httpsCallable(functions, 'verifyPayment');
            const { data: result } = await verify({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature
            });
            if (result?.verified) {
              await retrySetup();
            } else {
              setCheckoutError('Payment received but verification failed. Contact support.');
            }
          } catch (err) {
            setCheckoutError(err.message || 'Payment verification failed.');
          } finally {
            setCheckoutBusy(null);
          }
        },
        modal: {
          ondismiss: () => setCheckoutBusy(null)
        }
      });
      razorpay.on('payment.failed', (response) => {
        setCheckoutError(response?.error?.description || 'Payment failed.');
        setCheckoutBusy(null);
      });
      razorpay.open();
    } catch (err) {
      setCheckoutError(err.message || 'Could not start checkout.');
      setCheckoutBusy(null);
    }
  }

  const canUpgradeToPro = plan !== 'pro' && plan !== 'max';
  const canUpgradeToMax = plan !== 'max';
  const hasUpgradeAction = canUpgradeToPro || canUpgradeToMax;

  return (
    <main className="shell-page">
      <Toolbar
        left={<Link to="/"><Logo /></Link>}
        right={<Button as={Link} to="/app" variant="plain">Workspace</Button>}
      />
      <div className="shell-content">
        <Panel>
          {page === 'settings' && (
            <>
              <h1>Account settings</h1>
              <p>{signInMethodLabel(user)}. Editor preferences remain available inside the workspace.</p>
              <dl className="info-list">
                <div><dt>Email</dt><dd>{user?.email}</dd></div>
                <div><dt>Active plan</dt><dd><strong>{plan.toUpperCase()}</strong></dd></div>
              </dl>
              <div className="shell-actions">
                <Button as={Link} to="/app" variant="primary">Open workspace</Button>
                <Button type="button" variant="plain" onClick={logout}>Log out</Button>
              </div>
              <p className="support-id-row">
                Contacting support? <button type="button" className="support-id-link" onClick={copySupportId}>{supportIdCopied ? 'Copied' : 'Copy support ID'}</button>
              </p>
            </>
          )}

          {page === 'billing' && (
            <>
              <h1>Plan and usage</h1>
              <p>Manage your FlowBlocks subscription and view feature entitlements.</p>
              <dl className="info-list">
                <div><dt>Current plan</dt><dd><strong>{plan.toUpperCase()}</strong></dd></div>
                <div><dt>Projects</dt><dd>{entitlements.projectLimit == null ? 'Unlimited' : `${entitlements.projectLimit} max`}</dd></div>
                <div><dt>Blocks per project</dt><dd>{entitlements.nodeLimit == null ? 'Unlimited' : `${entitlements.nodeLimit} max`}</dd></div>
                <div><dt>Modules per project</dt><dd>{entitlements.moduleLimit == null ? 'Unlimited' : `${entitlements.moduleLimit} max`}</dd></div>
                <div><dt>AI features</dt><dd>{entitlements.ai ? 'Included — Ask, Plan and Build modes, no per-request limit' : 'Not included — upgrade to Pro or Max to use AI'}</dd></div>
                <div><dt>3D depth view</dt><dd>Included on every plan</dd></div>
              </dl>
              {checkoutError && <p className="notice error" role="alert">{checkoutError}</p>}
              {hasUpgradeAction && (
                <div className="upgrade-row">
                  {canUpgradeToPro && (
                    <Button type="button" variant="plain" onClick={() => upgrade('pro')} disabled={checkoutBusy !== null}>
                      {checkoutBusy === 'pro' ? 'Opening checkout…' : 'Upgrade to Pro — ₹999'}
                    </Button>
                  )}
                  {canUpgradeToMax && (
                    <Button type="button" variant="primary" onClick={() => upgrade('max')} disabled={checkoutBusy !== null}>
                      {checkoutBusy === 'max' ? 'Opening checkout…' : 'Upgrade to Max — ₹2,499'}
                    </Button>
                  )}
                </div>
              )}
              <div className="shell-actions">
                <Button as={Link} to="/app" variant={hasUpgradeAction ? 'plain' : 'primary'}>Return to workspace</Button>
              </div>
            </>
          )}
        </Panel>
      </div>
    </main>
  );
}
