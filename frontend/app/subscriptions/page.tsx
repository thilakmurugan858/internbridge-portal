'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  CreditCard,
  CheckCircle2,
  Clock,
  AlertCircle,
  Download,
  Sparkles,
  ShieldCheck,
  Calendar,
  ArrowUpRight,
} from 'lucide-react';

declare global {
  interface Window {
    Razorpay: any;
  }
}

export default function SubscriptionsPage() {
  const { user, isLoading: authLoading } = useAuth();
  const { t } = useLanguage();

  const [plans, setPlans] = useState<any[]>([]);
  const [paymentWindow, setPaymentWindow] = useState<any>(null);
  const [currentSub, setCurrentSub] = useState<any>(null);
  const [payments, setPayments] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const loadData = async () => {
    setIsLoading(true);
    try {
      const plansRes = await api.getSubscriptionPlans();
      if (plansRes.success && plansRes.data) {
        setPlans(plansRes.data.plans || []);
        setPaymentWindow(plansRes.data.paymentWindow || null);
      }

      if (user) {
        const [subRes, payRes, histRes, invRes] = await Promise.all([
          api.getCurrentSubscription(),
          api.getPaymentHistory(),
          api.getSubscriptionHistory(),
          api.getInvoices(),
        ]);

        if (subRes.success && subRes.data?.subscription) setCurrentSub(subRes.data.subscription);
        if (payRes.success && payRes.data?.payments) setPayments(payRes.data.payments);
        if (histRes.success && histRes.data?.history) setHistory(histRes.data.history);
        if (invRes.success && invRes.data?.invoices) setInvoices(invRes.data.invoices);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to load subscription details.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!authLoading) {
      loadData();
    }
  }, [user, authLoading]);

  const loadRazorpayScript = (): Promise<boolean> => {
    return new Promise((resolve) => {
      if (typeof window !== 'undefined' && window.Razorpay) {
        resolve(true);
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  };

  const handleCheckout = async (planKey: string, actionType: 'PURCHASE' | 'UPGRADE' | 'RENEW') => {
    setErrorMessage('');
    setSuccessMessage('');
    setActionLoading(planKey);

    try {
      const res = await api.initiateSubscriptionCheckout(planKey, actionType);
      if (!res.success || !res.data) {
        setErrorMessage(res.message || 'Unable to initiate payment.');
        setActionLoading(null);
        return;
      }

      const { orderId, amountPaise, currency, planName, razorpayKeyId, isSimulated } = res.data;

      if (isSimulated) {
        setErrorMessage(
          `Order ${orderId} created in simulated dev mode. Configure RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend/.env for live Razorpay Test Mode Checkout.`
        );
        setActionLoading(null);
        return;
      }

      const scriptLoaded = await loadRazorpayScript();
      if (!scriptLoaded) {
        setErrorMessage('Failed to load Razorpay Checkout SDK. Please check your internet connection.');
        setActionLoading(null);
        return;
      }

      const options = {
        key: razorpayKeyId,
        amount: amountPaise,
        currency,
        name: 'InternBridge',
        description: `${planName} Plan (1 Month)`,
        order_id: orderId,
        prefill: {
          name: user?.name || '',
          email: user?.email || '',
        },
        theme: { color: '#4f46e5' },
        handler: async (response: any) => {
          const verifyRes = await api.verifySubscriptionPayment({
            razorpayOrderId: response.razorpay_order_id,
            razorpayPaymentId: response.razorpay_payment_id,
            razorpaySignature: response.razorpay_signature,
          });
          if (verifyRes.success) {
            setSuccessMessage(verifyRes.message || `${planName} plan activated!`);
            await loadData();
          } else {
            setErrorMessage(verifyRes.message || 'Payment verification failed.');
          }
          setActionLoading(null);
        },
        modal: {
          ondismiss: () => {
            setActionLoading(null);
          },
        },
      };

      const rzp = new window.Razorpay(options);
      rzp.open();
    } catch (err: any) {
      setErrorMessage(err.message || 'Checkout failed.');
      setActionLoading(null);
    }
  };

  const handleDowngrade = async (planKey: string) => {
    setErrorMessage('');
    setSuccessMessage('');
    setActionLoading(planKey);
    try {
      const res = await api.scheduleSubscriptionDowngrade(planKey);
      if (res.success) {
        setSuccessMessage(res.message || 'Downgrade scheduled for next billing cycle.');
        await loadData();
      } else {
        setErrorMessage(res.message || 'Failed to schedule downgrade.');
      }
    } finally {
      setActionLoading(null);
    }
  };

  const handleCancel = async () => {
    setErrorMessage('');
    setSuccessMessage('');
    setActionLoading('CANCEL');
    try {
      const res = await api.cancelSubscription();
      if (res.success) {
        setSuccessMessage(res.message || 'Subscription cancelled.');
        await loadData();
      } else {
        setErrorMessage(res.message || 'Failed to cancel subscription.');
      }
    } finally {
      setActionLoading(null);
    }
  };

  const formatIST = (dateStr: string) => {
    if (!dateStr) return '-';
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(dateStr));
  };

  const apiBase = process.env.NEXT_PUBLIC_API_URL || '/api';

  return (
    <div className="max-w-6xl mx-auto px-4 py-10 space-y-10">
      {/* Header */}
      <div className="text-center space-y-3 max-w-2xl mx-auto">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-50 text-primary-700 text-xs font-semibold">
          <Sparkles className="w-3.5 h-3.5" />
          InternBridge Membership Plans
        </div>
        <h1 className="text-3xl font-bold text-navy-950">{t('sub.title')}</h1>
        <p className="text-sm text-slate-600">
          {t('sub.subtitle')}
        </p>
      </div>

      {/* Payment Window Banner */}
      {paymentWindow && (
        <div
          className={`flex flex-col sm:flex-row items-center justify-between gap-3 p-4 rounded-2xl border text-xs ${
            paymentWindow.currentlyOpen
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 shrink-0" />
            <span>
              <strong>Payment Window (IST):</strong> Payments are permitted only between{' '}
              <strong>5:00 AM and 11:45 AM IST</strong>. Current time:{' '}
              <span className="font-mono font-semibold">{paymentWindow.currentTimeIST}</span>
            </span>
          </div>
          <span className="font-bold uppercase tracking-wider px-2.5 py-1 rounded-lg bg-white/70">
            {paymentWindow.currentlyOpen ? 'Window Open' : 'Window Closed'}
          </span>
        </div>
      )}

      {errorMessage && (
        <div className="flex items-start gap-2.5 p-4 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div className="flex items-start gap-2.5 p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm">
          <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Current Subscription Summary */}
      {user && currentSub && (
        <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Current Plan</span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-primary-100 text-primary-700">
                  {currentSub.planName}
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700">
                  {currentSub.status}
                </span>
              </div>
              <p className="text-sm text-slate-600 flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-slate-400" />
                Renewal / Cycle End: <strong>{formatIST(currentSub.cycleEnd)}</strong>
              </p>
              {currentSub.scheduledDowngradePlan && (
                <p className="text-xs text-amber-700 font-medium">
                  Scheduled change: Will transition to <strong>{currentSub.scheduledDowngradePlan}</strong> at cycle end.
                </p>
              )}
            </div>

            <div className="flex items-center gap-6">
              <div className="text-right">
                <span className="text-xs text-slate-500 block">Monthly Application Quota</span>
                <span className="text-xl font-bold text-navy-950">
                  {currentSub.isUnlimited
                    ? `${currentSub.applicationsUsed} used (Unlimited)`
                    : `${currentSub.applicationsUsed} / ${currentSub.applicationLimit} used`}
                </span>
                {!currentSub.isUnlimited && (
                  <span className="text-xs text-primary-600 font-semibold block">
                    {currentSub.remainingApplications} remaining
                  </span>
                )}
              </div>

              {currentSub.plan !== 'FREE' && !currentSub.cancelAtPeriodEnd && (
                <button
                  onClick={handleCancel}
                  disabled={actionLoading === 'CANCEL'}
                  className="px-4 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold transition"
                >
                  {actionLoading === 'CANCEL' ? 'Cancelling...' : 'Cancel Renewal'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Plan Comparison Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {plans.map((plan) => {
          const isCurrent = currentSub?.plan === plan.key;
          const currentRank = plans.find((p) => p.key === currentSub?.plan)?.tierRank ?? 0;
          const isUpgrade = user && currentSub && plan.tierRank > currentRank;
          const isDowngrade = user && currentSub && plan.tierRank < currentRank;

          return (
            <div
              key={plan.key}
              className={`bg-white rounded-3xl p-6 border flex flex-col justify-between space-y-6 transition ${
                isCurrent
                  ? 'border-primary-500 ring-2 ring-primary-500/20 shadow-lg'
                  : 'border-slate-200 shadow-sm hover:shadow-md'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold text-navy-950">{plan.name}</h2>
                  {isCurrent && (
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-primary-600 text-white">
                      Active
                    </span>
                  )}
                </div>

                <div>
                  <span className="text-3xl font-extrabold text-navy-950">₹{plan.priceInr}</span>
                  <span className="text-xs text-slate-500"> / month</span>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">{plan.description}</p>

                <ul className="space-y-2 pt-2 border-t border-slate-100">
                  {plan.benefits.map((b: string, idx: number) => (
                    <li key={idx} className="flex items-start gap-2 text-xs text-slate-700">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                {!user ? (
                  <Link
                    href="/login"
                    className="block w-full text-center py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-navy-900 font-semibold text-xs transition"
                  >
                    Sign in to Subscribe
                  </Link>
                ) : isCurrent && plan.key !== 'FREE' ? (
                  <button
                    onClick={() => handleCheckout(plan.key, 'RENEW')}
                    disabled={actionLoading === plan.key}
                    className="w-full py-2.5 rounded-xl bg-primary-50 hover:bg-primary-100 text-primary-700 font-bold text-xs transition"
                  >
                    {actionLoading === plan.key ? 'Processing...' : 'Renew Plan'}
                  </button>
                ) : isUpgrade ? (
                  <button
                    onClick={() => handleCheckout(plan.key, 'UPGRADE')}
                    disabled={actionLoading === plan.key}
                    className="w-full py-2.5 rounded-xl bg-primary-600 hover:bg-primary-700 text-white font-bold text-xs shadow transition flex items-center justify-center gap-1"
                  >
                    {actionLoading === plan.key ? 'Processing...' : 'Upgrade Now'}
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                ) : isDowngrade ? (
                  <button
                    onClick={() => handleDowngrade(plan.key)}
                    disabled={actionLoading === plan.key}
                    className="w-full py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-xs transition"
                  >
                    {actionLoading === plan.key ? 'Scheduling...' : 'Schedule Downgrade'}
                  </button>
                ) : (
                  <button
                    disabled
                    className="w-full py-2.5 rounded-xl bg-slate-100 text-slate-400 font-semibold text-xs cursor-not-allowed"
                  >
                    Current Plan
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Billing & Cancellation Policy */}
      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 text-xs text-slate-600 space-y-1.5">
        <div className="flex items-center gap-1.5 font-bold text-navy-900">
          <ShieldCheck className="w-4 h-4 text-primary-600" />
          Billing Cycle &amp; Cancellation Policy
        </div>
        <p>
          All paid plans run for one calendar month from activation. Upgrades take effect immediately with a fresh monthly quota.
          Downgrades and cancellations preserve your current paid benefits until the end of the active billing cycle, after which your account transitions to the selected or Free plan.
        </p>
      </div>

      {/* Invoices & Payment History */}
      {user && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
            <h3 className="text-base font-bold text-navy-950 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-primary-600" />
              Payment &amp; Invoice History
            </h3>
            {payments.length === 0 ? (
              <p className="text-xs text-slate-500">No payment transactions recorded yet.</p>
            ) : (
              <div className="space-y-3">
                {payments.map((p) => (
                  <div
                    key={p._id}
                    className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs"
                  >
                    <div>
                      <p className="font-bold text-navy-900">
                        {p.plan} Plan — ₹{p.amountInr}
                      </p>
                      <p className="text-slate-500">{formatIST(p.createdAt)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-semibold">
                        {p.status}
                      </span>
                      {p.invoiceId?._id && (
                        <a
                          href={`${apiBase}/subscriptions/invoices/${p.invoiceId._id}/download`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary-600 text-white font-semibold hover:bg-primary-700"
                        >
                          <Download className="w-3 h-3" />
                          PDF
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
            <h3 className="text-base font-bold text-navy-950">Subscription History</h3>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500">No subscription events recorded yet.</p>
            ) : (
              <div className="space-y-3">
                {history.map((h) => (
                  <div
                    key={h._id}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs space-y-1"
                  >
                    <div className="flex justify-between font-bold text-navy-900">
                      <span>{h.eventType}</span>
                      <span>
                        {h.previousPlan ? `${h.previousPlan} → ` : ''}
                        {h.newPlan}
                      </span>
                    </div>
                    <p className="text-slate-500">{h.note}</p>
                    <p className="text-[11px] text-slate-400">{formatIST(h.createdAt)}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
