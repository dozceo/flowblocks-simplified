/**
 * Razorpay Invoices for subscriptions. We deliberately never call `invoices.create()` ourselves —
 * Razorpay's Subscriptions product already generates and collects one invoice per billing cycle
 * automatically. Calling the Invoices API to create a second one for the same charge would risk
 * a duplicate payable collection request, which the product spec explicitly forbids. Instead we
 * mirror the invoice entity Razorpay attaches to the `invoice.paid` webhook into our own
 * `invoices/{id}` collection, so Billing can list/download without another Razorpay API round trip.
 *
 * GST: we do not compute or guess any tax figures here. Razorpay computes CGST/SGST/IGST itself
 * from the merchant's GSTIN configured in the Razorpay Dashboard (Settings -> GST Details) plus
 * the customer's billing address, and stamps the result onto the invoice entity/PDF. If that
 * dashboard field is unset (see functions/billingConfig `gst` doc, unconfirmed by default), the
 * invoice Razorpay returns simply won't carry a tax breakdown yet — we surface that state as-is
 * rather than fabricate numbers. VERIFY IN TEST MODE: the exact field names below (`tax_amount`,
 * `short_url` etc.) match Razorpay's documented Invoice entity as of this writing, but must be
 * confirmed against one real `invoice.paid` test-mode payload before this is trusted in production.
 */
export async function recordInvoiceFromWebhook(db, invoiceEntity) {
  if (!invoiceEntity?.id) return null;
  const ref = db.collection('invoices').doc(invoiceEntity.id);
  const existing = await ref.get();
  if (existing.exists) return existing.id; // invoice.paid can be redelivered; nothing new to do

  const subSnap = await db.collection('subscriptions')
    .where('razorpaySubscriptionId', '==', invoiceEntity.subscription_id || null)
    .limit(1).get();
  const sub = subSnap.empty ? null : subSnap.docs[0].data();
  if (!sub) return null; // invoice for a subscription we don't recognize (different environment/test run)

  const hasTaxBreakdown = typeof invoiceEntity.tax_amount === 'number' && invoiceEntity.tax_amount > 0;

  await ref.set({
    uid: sub.uid,
    subscriptionId: invoiceEntity.subscription_id,
    razorpayInvoiceId: invoiceEntity.id,
    razorpayPaymentId: invoiceEntity.payment_id || null,
    tier: sub.tier,
    amountPaise: invoiceEntity.amount ?? sub.amountPaise,
    currency: invoiceEntity.currency || 'INR',
    status: invoiceEntity.status || 'paid',
    periodStart: invoiceEntity.billing_start ? invoiceEntity.billing_start * 1000 : sub.currentStart,
    periodEnd: invoiceEntity.billing_end ? invoiceEntity.billing_end * 1000 : sub.currentEnd,
    pdfUrl: invoiceEntity.short_url || null,
    invoiceNumber: invoiceEntity.invoice_number || null,
    taxAmountPaise: hasTaxBreakdown ? invoiceEntity.tax_amount : null,
    gstStatus: hasTaxBreakdown ? 'applied' : 'pending_gst_configuration',
    emailedByRazorpay: true, // customer_notify:1 at subscription creation — Razorpay sends exactly one receipt email; we never send a second
    createdAt: invoiceEntity.created_at ? invoiceEntity.created_at * 1000 : Date.now()
  });
  return ref.id;
}
