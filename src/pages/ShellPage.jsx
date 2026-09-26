import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { httpsCallable } from 'firebase/functions';
import { useAuth } from '../features/auth/AuthContext.jsx';
import { entitlementsFor } from '../features/entitlements.js';
import { functions } from '../firebase/config.js';

const RAZORPAY_KEY_ID = import.meta.env.VITE_RAZORPAY_KEY_ID || '';
const CHECKOUT_SCRIPT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';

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
        theme: { color: '#0071e3' },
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

  return (
    <main className="shell-page">
      <nav>
        <Link className="brand" to="/">FlowBlocks</Link>
        <Link to="/app">Workspace</Link>
      </nav>
      <section>
        {page === 'settings' && (
          <>
            <h1>Account settings</h1>
            <p>Your account is connected. Editor preferences remain available inside the workspace.</p>
            <div style={{ margin: '20px 0', padding: '16px', background: '#f5f5f7', borderRadius: '10px' }}>
              <p style={{ margin: '0 0 8px', fontWeight: 600 }}>Email: {user?.email}</p>
              <p style={{ margin: '0 0 8px' }}>Workspace: <code>{profile?.personalWorkspaceId}</code></p>
              <p style={{ margin: 0 }}>Active Plan: <strong>{plan.toUpperCase()}</strong></p>
            </div>
            <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
              <button onClick={logout}>Log out</button>
              <Link className="primary-link" to="/app">Open workspace</Link>
            </div>
          </>
        )}

        {page === 'billing' && (
          <>
            <h1>Plan and usage</h1>
            <p>Manage your FlowBlocks subscription and view feature entitlements.</p>
            <div style={{ margin: '20px 0', padding: '16px', background: '#f5f5f7', borderRadius: '10px' }}>
              <p style={{ margin: '0 0 8px' }}>Current Plan: <strong>{plan.toUpperCase()}</strong></p>
              <p style={{ margin: '0 0 8px' }}>AI Entitlement: <strong>{entitlements.ai ? `Enabled (${entitlements.aiUsageTier})` : 'Disabled (Free Tier)'}</strong></p>
              <p style={{ margin: 0 }}>3D WebGL Engine: <strong>Enabled</strong></p>
            </div>
            {checkoutError && <p className="notice error" role="alert">{checkoutError}</p>}
            {plan !== 'max' && (
              <div style={{ display: 'flex', gap: '12px', margin: '0 0 20px' }}>
                {plan !== 'pro' && (
                  <button onClick={() => upgrade('pro')} disabled={checkoutBusy !== null}>
                    {checkoutBusy === 'pro' ? 'Opening checkout…' : 'Upgrade to Pro — ₹999'}
                  </button>
                )}
                <button onClick={() => upgrade('max')} disabled={checkoutBusy !== null}>
                  {checkoutBusy === 'max' ? 'Opening checkout…' : 'Upgrade to Max — ₹2,499'}
                </button>
              </div>
            )}
            <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
              <Link className="primary-link" to="/app">Return to workspace</Link>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
