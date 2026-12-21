'use client';

import React, { useState, useEffect, useRef } from 'react';
import { 
  X, Check, ShieldCheck, Lock, Loader2, 
  AlertCircle, CheckCircle2, ArrowRight, Download, RefreshCw
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/contexts/ToastContext';
import { SITE_CONTACT } from '@/lib/constants';
import { getReceiptGrowthSlogan } from '@/lib/branding/slogans';
import type { ReceiptData } from '@/lib/pdf/receiptGenerator';
import { safeParseResponse } from '@/lib/api/safeResponse';
import { sessionHeaders } from '@/lib/api/sessionHeaders';
import { loadRazorpayScript } from '@/lib/razorpayCheckout';

export interface PlanDetails {
  name: string;
  slug: string;
  price: number;
  dailyEquivalent?: number;
  monthlyEquivalent?: number;
  period?: string;
  features?: string[];
  badge?: string;
}

interface PaymentCheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  plan: PlanDetails;
  companyId?: string;
  companyName?: string;
  companyAddress?: string;
  companyPhone?: string;
  companyGst?: string;
  company?: any;
  onSuccess?: () => void;
}

interface PaymentConfirmation {
  success?: boolean;
  status?: string;
  receiptData?: ReceiptData;
  activationStatus?: string;
  error?: string;
}

export default function PaymentCheckoutModal({
  isOpen,
  onClose,
  plan,
  companyId,
  companyName,
  onSuccess,
}: PaymentCheckoutModalProps) {
  const { user } = useAuth();
  const toast = useToast();
  const receiptRef = useRef<HTMLDivElement>(null);
  const autoDownloadedRef = useRef<string | null | undefined>(null);
  const submitting = useRef(false);

  const [loading, setLoading] = useState(false);
  const [paymentState, setPaymentState] = useState<'ready' | 'processing' | 'reconciling' | 'reconciling_manual' | 'success' | 'failed'>('ready');
  const [errorMessage, setErrorMessage] = useState('');
  const [transactionDetails, setTransactionDetails] = useState<ReceiptData | null>(null);
  const [pendingIdentifiers, setPendingIdentifiers] = useState<{ orderId: string; paymentId: string } | null>(null);
  const [reconcileAttemptCount, setReconcileAttemptCount] = useState(0);
  const [activationStatus, setActivationStatus] = useState('');
  const planPeriod = ['seeker_pro', 'seeker-premium'].includes(plan.slug) ? '3 months' : '1 year';

  useEffect(() => {
    if (isOpen) {
      setPaymentState('ready');
      setErrorMessage('');
      setTransactionDetails(null);
      setPendingIdentifiers(null);
      setReconcileAttemptCount(0);
      autoDownloadedRef.current = null;
      loadRazorpayScript();
    }
  }, [isOpen, plan.slug, companyId]);

  /**
   * Automatic Receipt Download:
   * When backend confirms payment and transactionDetails is set, automatically trigger the browser
   * PDF download without forcing the user to click another button (where browser policies allow).
   */
  useEffect(() => {
    if (paymentState === 'success' && transactionDetails && autoDownloadedRef.current !== transactionDetails.paymentId) {
      autoDownloadedRef.current = transactionDetails.paymentId;
      // Trigger automatic PDF generation and browser download
      import('@/lib/pdf/receiptGenerator').then(({ generatePaymentReceiptPDF }) => generatePaymentReceiptPDF(transactionDetails))
        .then((pdf) => {
          pdf.save(`THENIJOBS_Receipt_${transactionDetails.receiptNo}.pdf`);
          toast.success('🎉 Official Receipt Downloaded Automatically!');
        })
        .catch((pdfErr) => {
          console.warn('[Payment Modal] Auto-download PDF blocked/failed (manual button available):', pdfErr);
        });
    }
  }, [paymentState, transactionDetails, toast]);

  if (!isOpen) return null;

  const showReceipt = (data: PaymentConfirmation): boolean => {
    if (!data.success || !data.receiptData) return false;
    setTransactionDetails(data.receiptData);
    setActivationStatus(data.activationStatus || 'active');
    setPaymentState('success');
    toast.success('Payment confirmed', data.activationStatus === 'active' ? 'Your subscription was updated.' : 'Activation is awaiting review.');
    onSuccess?.();
    return true;
  };

  /**
   * Auto-polls the reconciliation endpoint when server-side database synchronization is in-flight.
   */
  const pollReconciliation = async (orderId: string, paymentId: string, maxAttempts = 6): Promise<boolean> => {
    setLoading(true);
    setPaymentState('reconciling');
    setPendingIdentifiers({ orderId, paymentId });

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      setReconcileAttemptCount(attempt);
      try {
        const res = await fetch('/api/payment/reconcile', {
          method: 'POST',
          cache: 'no-store',
          headers: await sessionHeaders(),
          body: JSON.stringify({ orderId, paymentId }),
          signal: AbortSignal.timeout(12_000),
        });
        const parsed = await safeParseResponse<PaymentConfirmation>(res);
        if (parsed.ok && parsed.data && showReceipt(parsed.data)) {
          setLoading(false);
          return true;
        }
        if (parsed.data?.status === 'failed') {
          setErrorMessage(parsed.error || 'The gateway reported that payment failed.');
          setPendingIdentifiers(null);
          setPaymentState('failed');
          setLoading(false);
          return false;
        }
        if ([401, 403, 404, 409].includes(res.status)) break;
      } catch (pollErr) {
        console.warn(`[Payment Modal] Reconcile poll attempt ${attempt} warning:`, pollErr);
      }

      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 2500));
      }
    }

    setLoading(false);
    setPaymentState('reconciling_manual');
    return false;
  };

  const handleLaunchRazorpay = async () => {
    if (submitting.current || loading) return;
    if (!user) {
      toast.warning('Please login to activate your subscription.');
      return;
    }

    submitting.current = true;
    setLoading(true);
    setPaymentState('processing');
    setErrorMessage('');

    try {
      if (!await loadRazorpayScript()) throw new Error('The Razorpay checkout window could not be loaded.');
      const orderRes = await fetch('/api/payment/create-order', {
        method: 'POST',
        headers: await sessionHeaders(),
        body: JSON.stringify({
          planSlug: plan.slug,
          amount: plan.price,
          companyId: companyId || '',
        }),
        signal: AbortSignal.timeout(15_000),
      });

      const parsedOrder = await safeParseResponse<{ success?: boolean; error?: string; key: string; orderId: string; amountPaise: number; currency: string }>(orderRes);
      const orderData = parsedOrder.data;
      if (!parsedOrder.ok || !orderData?.success || !orderData.orderId) {
        throw new Error(orderData?.error || parsedOrder.error || 'Failed to initiate payment order with gateway.');
      }
      const orderId = orderData.orderId;

      if ((window as any).Razorpay) {
        let confirmationStarted = false;
        const options = {
          key: orderData.key,
          amount: orderData.amountPaise,
          currency: orderData.currency,
          name: 'THENIJOBS',
          description: `${plan.name} subscription (${planPeriod})`,
          image: '/logo.png',
          order_id: orderData.orderId,
          prefill: {
            name: user.displayName || companyName || 'THENIJOBS Customer',
            email: user.email || '',
            contact: user.phone || '',
          },
          theme: {
            color: '#2563EB',
            backdrop_color: 'rgba(15, 23, 42, 0.75)',
          },
          modal: {
            ondismiss: function () {
              if (confirmationStarted) return;
              submitting.current = false;
              setLoading(false);
              setErrorMessage('Checkout was closed. If money was debited, contact support before retrying.');
              setPaymentState('failed');
            },
          },
          handler: async function (response: any) {
            if (confirmationStarted) return;
            confirmationStarted = true;
            if (!response?.razorpay_payment_id) {
              submitting.current = false;
              setLoading(false);
              setPaymentState('failed');
              setErrorMessage(
                'The gateway returned an incomplete confirmation. If money was debited, contact support with your order id — do not pay again.',
              );
              return;
            }

            setPendingIdentifiers({
              orderId,
              paymentId: response.razorpay_payment_id,
            });

          await handleVerifyPayment(
              orderId,
              response.razorpay_payment_id,
              response.razorpay_signature || '',
            );
          },
        };

        const rzp = new (window as any).Razorpay(options);
        rzp.on('payment.failed', function (response: any) {
          if (!confirmationStarted) setErrorMessage(response.error?.description || 'The bank declined the payment.');
        });
        rzp.open();
      } else {
        throw new Error('The secure payment window could not be opened.');
      }
    } catch (err: any) {
      console.error('Payment checkout error:', err);
      submitting.current = false;
      setLoading(false);
      setPaymentState('failed');
      const rawMsg = err.message || '';
      const displayMsg = rawMsg.includes('Server returned empty response') || rawMsg.includes('HTTP 500')
        ? 'Payment gateway is currently synchronizing or server configuration is updating. Please retry in a moment — no money has been debited.'
        : rawMsg || 'Payment initiation failed. Please check your internet connection.';
      setErrorMessage(displayMsg);
    }
  };

  const handleVerifyPayment = async (orderId: string, paymentId: string, signature: string) => {
    try {
      setLoading(true);
      setPaymentState('processing');

      const verifyRes = await fetch('/api/payment/verify', {
        method: 'POST',
        headers: await sessionHeaders(),
        body: JSON.stringify({ orderId, paymentId, signature }),
        signal: AbortSignal.timeout(12_000),
      });

      const parsedVerify = await safeParseResponse<PaymentConfirmation>(verifyRes);
      const verifyData = parsedVerify.data;
      if (parsedVerify.ok && verifyData && showReceipt(verifyData)) return;
      if (verifyData?.status === 'failed') {
        setErrorMessage(parsedVerify.error || 'The gateway reported that payment failed.');
        setPendingIdentifiers(null);
        setPaymentState('failed');
        return;
      }
      await pollReconciliation(orderId, paymentId);
    } catch (err) {
      console.error('Verification error:', err);
      await pollReconciliation(orderId, paymentId);
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  };

  /** Direct Vector jsPDF Invoice Generator (100% Reliable across all mobile & desktop browsers) */
  const generateVectorReceiptPDF = async () => {
    if (!transactionDetails) return;
    try {
      const { generatePaymentReceiptPDF } = await import('@/lib/pdf/receiptGenerator');
      const pdf = await generatePaymentReceiptPDF(transactionDetails);
      pdf.save(`THENIJOBS_Receipt_${transactionDetails.receiptNo}.pdf`);
    } catch {
      toast.error('Could not download the receipt. Please try again.');
    }
  };

  /** Multi-Layer PDF Download */
  const handleDownloadReceiptPDF = async () => {
    generateVectorReceiptPDF();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/75 backdrop-blur-xs font-outfit" onClick={loading ? undefined : onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Subscription checkout"
        className="bg-white rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl border border-gray-200 animate-fade-in max-h-[92vh] flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-gray-50/80">
          <div className="flex items-center gap-2">
            <span className="font-black text-base text-slate-900 tracking-tight">
              THENI<span className="text-blue-600">JOBS</span>
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10px] font-extrabold uppercase tracking-wide">
              Direct Checkout
            </span>
          </div>
          <button
            onClick={onClose}
            disabled={loading}
            aria-label="Close checkout"
            className="p-1.5 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-200 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
          {/* STATE 1: READY / DIRECT SUMMARY */}
          {paymentState === 'ready' && (
            <div className="space-y-4">
              {/* Plan Card */}
              <div className="p-5 rounded-3xl bg-gradient-to-br from-blue-50 via-indigo-50/40 to-white border-2 border-blue-200 space-y-3 shadow-xs">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-700">Selected Subscription</span>
                    <h3 className="text-2xl font-black text-gray-900 leading-tight">{plan.name}</h3>
                  </div>
                  <div className="text-right">
                    <span className="text-2xl font-black text-blue-700">₹{plan.price.toLocaleString('en-IN')}</span>
                    <span className="text-xs text-gray-500 font-semibold block">/ {planPeriod}</span>
                  </div>
                </div>

                {plan.dailyEquivalent && (
                  <p className="text-xs font-bold text-emerald-800 bg-emerald-100/70 px-3 py-1 rounded-xl border border-emerald-200">
                    ⚡ Just ~₹{plan.dailyEquivalent}/day ({plan.monthlyEquivalent ? `₹${plan.monthlyEquivalent}/mo` : 'Super Affordable'})
                  </p>
                )}

                {/* Features Highlights */}
                {plan.features && plan.features.length > 0 && (
                  <div className="pt-2 border-t border-blue-100 space-y-1.5">
                    <p className="text-[11px] font-bold text-gray-700 uppercase tracking-wider">Includes:</p>
                    <ul className="space-y-1 text-xs text-gray-700">
                      {plan.features.slice(0, 4).map((f, i) => (
                        <li key={i} className="flex items-center gap-1.5">
                          <Check size={14} className="text-emerald-600 shrink-0" />
                          <span className="truncate">{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Secure Razorpay Direct Guarantee */}
              <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0 shadow-xs">
                  <ShieldCheck size={22} />
                </div>
                <div className="text-xs">
                  <p className="font-bold text-gray-900">Direct Razorpay 256-Bit SSL Gateway</p>
                  <p className="text-gray-500 text-[11px] mt-0.5">Pay securely via UPI (GPay, PhonePe, Paytm), Netbanking, Debit/Credit Card, or Wallets.</p>
                </div>
              </div>

              {/* Direct Launch Button */}
              <button
                onClick={handleLaunchRazorpay}
                disabled={loading}
                className="w-full py-4 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition-all shadow-md cursor-pointer disabled:opacity-50"
              >
                {loading ? <Loader2 size={18} className="animate-spin" /> : <Lock size={16} />}
                <span>Proceed to Razorpay Checkout (₹{plan.price.toLocaleString('en-IN')})</span>
                <ArrowRight size={16} />
              </button>
            </div>
          )}

          {/* STATE 2: PROCESSING */}
          {paymentState === 'processing' && (
            <div className="py-12 text-center space-y-4">
              <div className="w-16 h-16 rounded-3xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto shadow-sm animate-pulse">
                <Loader2 size={32} className="animate-spin" />
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-900">Connecting to Razorpay Secure Gateway...</h3>
                <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                  Complete payment in Razorpay. Your receipt is available once payment is confirmed.
                </p>
              </div>
            </div>
          )}

          {/* STATE 2B: RECONCILING (Payment received, confirming DB records) */}
          {paymentState === 'reconciling' && (
            <div className="py-10 text-center space-y-4 animate-fade-in">
              <div className="w-16 h-16 rounded-3xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto shadow-sm">
                <Loader2 size={32} className="animate-spin text-blue-600" />
              </div>
              <div>
                 <h3 className="text-base font-bold text-gray-900">Checking Payment Status…</h3>
                <p className="text-xs text-gray-600 mt-1 max-w-sm mx-auto">
                   Waiting for payment confirmation. This may take a moment.
                  {reconcileAttemptCount > 0 && ` (Attempt ${reconcileAttemptCount}/6)`}
                </p>
              </div>

              {pendingIdentifiers && (
                <div className="p-3 bg-gray-50 rounded-2xl border border-gray-200 text-left text-xs space-y-1 max-w-md mx-auto">
                  <div className="flex justify-between text-gray-600">
                    <span>Order ID:</span>
                    <strong className="font-mono text-gray-900">{pendingIdentifiers.orderId}</strong>
                  </div>
                  <div className="flex justify-between text-gray-600">
                    <span>Payment ID:</span>
                    <strong className="font-mono text-blue-700">{pendingIdentifiers.paymentId}</strong>
                  </div>
                </div>
              )}

              <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-3 py-2 rounded-xl max-w-md mx-auto">
                 If money was debited, do not pay again while confirmation is pending.
              </p>
            </div>
          )}

          {/* STATE 2C: RECONCILING MANUAL FALLBACK */}
          {paymentState === 'reconciling_manual' && (
            <div className="p-6 rounded-3xl bg-blue-50/70 border border-blue-200 text-center space-y-4 animate-fade-in">
              <div className="w-14 h-14 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center mx-auto">
                <ShieldCheck size={28} />
              </div>
              <div>
                <h3 className="text-base font-bold text-blue-950">Payment Confirmation In Progress</h3>
                <p className="text-xs text-blue-900 mt-1 max-w-sm mx-auto">
                   We could not confirm the payment yet. <strong>If money was debited, do not pay again.</strong>
                </p>
              </div>

              {pendingIdentifiers && (
                <div className="p-3 bg-white rounded-2xl border border-blue-100 text-left text-xs space-y-1">
                  <div className="flex justify-between text-gray-600">
                    <span>Order ID:</span>
                    <strong className="font-mono text-gray-900">{pendingIdentifiers.orderId}</strong>
                  </div>
                  <div className="flex justify-between text-gray-600">
                    <span>Payment ID:</span>
                    <strong className="font-mono text-blue-700">{pendingIdentifiers.paymentId}</strong>
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2 pt-2">
                <button
                  onClick={() => pendingIdentifiers && pollReconciliation(pendingIdentifiers.orderId, pendingIdentifiers.paymentId)}
                  disabled={loading}
                  className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Check Status Now
                </button>
                <a
                  href={`https://wa.me/${SITE_CONTACT.whatsapp}?text=${encodeURIComponent(
                     `Hello THENIJOBS Support, please check my payment (Order ID: ${pendingIdentifiers?.orderId}, Payment ID: ${pendingIdentifiers?.paymentId}).`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs"
                >
                  WhatsApp Support
                </a>
              </div>
            </div>
          )}

          {/* STATE 3: FAILED / CANCELLED */}
          {paymentState === 'failed' && (
            <div className="p-6 rounded-3xl bg-red-50 border border-red-200 text-center space-y-4 animate-fade-in">
              <div className="w-14 h-14 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto">
                <AlertCircle size={28} />
              </div>
              <div>
                <h3 className="text-base font-bold text-red-950">
                  {pendingIdentifiers?.paymentId ? 'Payment Verification Incomplete' : 'Payment Incomplete or Cancelled'}
                </h3>
                <p className="text-xs text-red-800 mt-1 max-w-sm mx-auto leading-relaxed">
                  {errorMessage || (
                    pendingIdentifiers?.paymentId
                      ? 'The payment could not be confirmed immediately. If money was debited, quote your order ID and payment ID to support — do not pay again.'
                       : 'Payment was not confirmed. Check with your bank if you see a debit.'
                  )}
                </p>
              </div>

              {pendingIdentifiers && (
                <div className="p-3 bg-white rounded-2xl border border-red-100 text-left text-xs space-y-1">
                  <div className="flex justify-between text-gray-600">
                    <span>Order ID:</span>
                    <strong className="font-mono text-gray-900">{pendingIdentifiers.orderId}</strong>
                  </div>
                  {pendingIdentifiers.paymentId && (
                    <div className="flex justify-between text-gray-600">
                      <span>Payment ID:</span>
                      <strong className="font-mono text-red-700">{pendingIdentifiers.paymentId}</strong>
                    </div>
                  )}
                </div>
              )}

              <div className="flex gap-2 pt-2">
                <button
                  onClick={onClose}
                  className="flex-1 py-2.5 rounded-xl bg-white border border-red-200 text-red-800 text-xs font-bold hover:bg-red-100 transition-colors"
                >
                  Close
                </button>
                {pendingIdentifiers?.paymentId ? (
                  <button
                    onClick={() => pollReconciliation(pendingIdentifiers.orderId, pendingIdentifiers.paymentId)}
                    className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    <RefreshCw size={14} /> Recheck Status
                  </button>
                ) : (
                  <button
                    onClick={handleLaunchRazorpay}
                    className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    <RefreshCw size={14} /> Retry Payment
                  </button>
                )}
              </div>
            </div>
          )}

          {/* STATE 4: SUCCESS SLIP / OFFICIAL TAX INVOICE */}
          {paymentState === 'success' && transactionDetails && (
            <div className="space-y-4 animate-fade-in">
              {/* Printable Slip Container */}
              <div
                ref={receiptRef}
                className="bg-white border-2 border-emerald-300 rounded-3xl p-5 text-gray-900 space-y-4 font-outfit shadow-sm text-xs"
              >
                {/* Header */}
                <div className="flex items-start justify-between border-b border-gray-200 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 font-black text-sm flex items-center justify-center border border-blue-200 shrink-0">
                      TJ
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-black text-base text-slate-900">THENI<span className="text-blue-600">JOBS</span></span>
                        <CheckCircle2 size={16} className="text-emerald-600" />
                      </div>
                       <p className="text-[10px] text-gray-500">Payment Receipt</p>
                      <p className="text-[9px] text-gray-400 mt-0.5">North Street, A.M. Patty, Uthamapalayam, Theni District, Tamil Nadu - 625533</p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-[10px] font-extrabold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-md border border-emerald-200">
                       {transactionDetails.status}
                    </span>
                    <p className="text-[10px] text-gray-600 font-mono mt-1 font-bold">{transactionDetails.receiptNo}</p>
                    <p className="text-[9px] text-gray-400 mt-0.5">{transactionDetails.date}</p>
                  </div>
                </div>

                {/* Details Grid: Billed To vs Dates */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-gray-50 rounded-2xl border border-gray-200 text-xs">
                  <div>
                     <span className="text-[10px] text-gray-500 block font-bold uppercase tracking-wider">Billed To:</span>
                    <p className="font-bold text-gray-900 text-sm mt-0.5">{transactionDetails.billedTo}</p>
                    <p className="text-[11px] text-gray-600 mt-0.5">{transactionDetails.address}</p>
                    {transactionDetails.email && <p className="text-[10px] text-gray-500 mt-0.5">Email: {transactionDetails.email}</p>}
                    {transactionDetails.phone && <p className="text-[10px] text-gray-500">Phone: {transactionDetails.phone}</p>}
                  </div>

                  <div className="space-y-1 sm:text-right border-t sm:border-t-0 pt-2 sm:pt-0 border-gray-200">
                    <div>
                      <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">Subscription Validity:</span>
                       <p className="font-bold text-blue-700 text-xs mt-0.5">{transactionDetails.planName} ({planPeriod})</p>
                    </div>
                    <div className="flex sm:justify-end gap-2 text-[11px]">
                      <span className="text-gray-500">Start Date:</span>
                       <strong className="text-gray-900">{transactionDetails.startDate || 'Pending review'}</strong>
                    </div>
                    <div className="flex sm:justify-end gap-2 text-[11px]">
                      <span className="text-gray-500">Ending Date:</span>
                       <strong className="text-red-600">{transactionDetails.expiryDate || 'Pending review'}</strong>
                    </div>
                     {activationStatus !== 'active' && <p className="text-[10px] text-amber-800 font-semibold">Activation awaiting review</p>}
                  </div>
                </div>

                {/* Plan Line Items Table */}
                <div className="rounded-2xl bg-white border border-gray-200 p-3.5 space-y-2 text-xs">
                  <div className="flex justify-between font-bold text-gray-700 border-b border-gray-200 pb-1.5 text-[11px]">
                    <span>Item &amp; Description</span>
                    <span>Amount</span>
                  </div>
                  <div className="flex justify-between font-semibold text-gray-900">
                    <div>
                       <p>{transactionDetails.planName} subscription</p>
                    </div>
                    <span>₹{transactionDetails.amount.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-gray-200 font-black text-sm text-slate-900">
                    <span>Total Amount Paid</span>
                    <span className="text-emerald-700 font-black text-base">₹{transactionDetails.amount.toLocaleString('en-IN')}</span>
                  </div>
                </div>

                {/* Dynamic Unique Slogan */}
                <div className="p-3 rounded-2xl bg-blue-50/70 border border-blue-200 text-center space-y-1">
                  <p className="text-xs sm:text-sm font-bold text-blue-900 italic font-sans leading-relaxed">
                    &ldquo;{transactionDetails.sloganText || getReceiptGrowthSlogan(plan.slug, transactionDetails.receiptNo)}&rdquo;
                  </p>
                  <p className="text-[10px] text-slate-500 font-medium">
                    Thank you for choosing THENIJOBS.
                  </p>
                </div>

                {/* Payment Reference & Support */}
                <div className="text-[10px] text-gray-500 pt-1 border-t border-gray-100 flex items-center justify-between flex-wrap gap-2">
                  <span>Payment Ref: <strong className="font-mono text-gray-800">{transactionDetails.paymentId}</strong></span>
                  <span>Support: <strong>{SITE_CONTACT.phone1}</strong></span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  onClick={handleDownloadReceiptPDF}
                  className="py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer"
                >
                  <Download size={14} /> Download Receipt (PDF)
                </button>
                <button
                  onClick={onClose}
                  className="py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer"
                >
                  <Check size={14} /> Go to Dashboard
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
