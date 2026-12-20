'use client';

import React, { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { api } from '../../../services/api';
import { useAuth } from '../../../context/AuthContext';
import { CreditCard, AlertCircle, CheckCircle2, ArrowLeft } from 'lucide-react';

declare global {
  interface Window {
    Razorpay: any;
  }
}

function ResumePaymentForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const requestId = searchParams.get('requestId') || '';

  const [versionName, setVersionName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadRazorpay = (): Promise<boolean> =>
    new Promise((resolve) => {
      if (window.Razorpay) return resolve(true);
      const s = document.createElement('script');
      s.src = 'https://checkout.razorpay.com/v1/checkout.js';
      s.onload = () => resolve(true);
      s.onerror = () => resolve(false);
      document.body.appendChild(s);
    });

  const handlePay = async () => {
    setError('');
    setLoading(true);

    const orderRes = await api.createResumeOrder(requestId);
    if (!orderRes.success || !orderRes.data) {
      setError(orderRes.message || 'Unable to create payment order.');
      setLoading(false);
      return;
    }

    const { orderId, amountPaise, currency, razorpayKeyId, isSimulated } = orderRes.data;
    if (isSimulated) {
      setError('Simulated dev order created. Configure RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend/.env for live Checkout.');
      setLoading(false);
      return;
    }

    const loaded = await loadRazorpay();
    if (!loaded) {
      setError('Failed to load Razorpay Checkout.');
      setLoading(false);
      return;
    }

    const rzp = new window.Razorpay({
      key: razorpayKeyId,
      amount: amountPaise,
      currency,
      name: 'InternBridge',
      description: 'Premium Resume PDF Generation (₹50)',
      order_id: orderId,
      prefill: { name: user?.name || '', email: user?.email || '' },
      theme: { color: '#4f46e5' },
      handler: async (resp: any) => {
        const verifyRes = await api.verifyResumePayment({
          requestId,
          razorpayOrderId: resp.razorpay_order_id,
          razorpayPaymentId: resp.razorpay_payment_id,
          razorpaySignature: resp.razorpay_signature,
          versionName: versionName.trim() || undefined,
        });
        if (verifyRes.success) {
          setSuccess('Payment verified and resume PDF generated!');
          setTimeout(() => router.push('/resume-builder/history'), 1200);
        } else {
          setError(verifyRes.message || 'Payment verification failed.');
        }
        setLoading(false);
      },
      modal: { ondismiss: () => setLoading(false) },
    });
    rzp.open();
  };

  return (
    <div className="min-h-[75vh] flex items-center justify-center px-4 py-12">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-3xl p-8 shadow-sm space-y-5">
        <div className="text-center space-y-1">
          <CreditCard className="w-8 h-8 text-primary-600 mx-auto" />
          <h1 className="text-xl font-bold text-navy-950">Pay ₹50 &amp; Generate PDF</h1>
          <p className="text-xs text-slate-500">One-time ₹50 fee per generated resume version. Unlimited re-downloads included.</p>
        </div>

        {error && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0" /> {error}
          </div>
        )}
        {success && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {success}
          </div>
        )}

        <input
          type="text"
          placeholder="Optional version name (e.g. Full Stack v1)"
          value={versionName}
          onChange={(e) => setVersionName(e.target.value)}
          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
        />

        <button
          onClick={handlePay}
          disabled={loading || !requestId}
          className="w-full py-3 rounded-xl bg-primary-600 hover:bg-primary-700 text-white font-bold text-sm disabled:opacity-50"
        >
          {loading ? 'Processing...' : 'Pay ₹50 with Razorpay'}
        </button>

        <Link href="/resume-builder/create" className="flex items-center justify-center gap-1 text-xs text-slate-500 hover:text-navy-900">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Editor
        </Link>
      </div>
    </div>
  );
}

export default function ResumePaymentPage() {
  return (
    <Suspense fallback={<div className="text-center py-16 text-sm text-slate-400">Loading...</div>}>
      <ResumePaymentForm />
    </Suspense>
  );
}
