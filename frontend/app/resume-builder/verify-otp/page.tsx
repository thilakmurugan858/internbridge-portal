'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { api } from '../../../services/api';
import { KeyRound, Clock, AlertCircle, ArrowLeft } from 'lucide-react';

function VerifyOtpForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestId = searchParams.get('requestId') || '';

  const [otp, setOtp] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(300);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const t = setInterval(() => setSecondsLeft((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, []);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    const res = await api.verifyResumeOtp(requestId, otp.trim());
    if (res.success) {
      router.push(`/resume-builder/payment?requestId=${requestId}`);
    } else {
      setError(res.message || 'Invalid or expired OTP.');
    }
    setLoading(false);
  };

  return (
    <div className="min-h-[75vh] flex items-center justify-center px-4 py-12">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-3xl p-8 shadow-sm space-y-5">
        <div className="text-center space-y-1">
          <KeyRound className="w-8 h-8 text-primary-600 mx-auto" />
          <h1 className="text-xl font-bold text-navy-950">Verify Email OTP</h1>
          <p className="text-xs text-slate-500">Enter the 6-digit code sent to your registered email to unlock ₹50 payment.</p>
        </div>

        <div className="flex items-center justify-center gap-1.5 text-xs font-mono text-primary-700 font-bold">
          <Clock className="w-3.5 h-3.5" />
          Expires in {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
        </div>

        {error && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0" /> {error}
          </div>
        )}

        <form onSubmit={handleVerify} className="space-y-4">
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            required
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
            placeholder="123456"
            className="w-full px-4 py-2.5 text-center text-lg font-mono font-bold tracking-[0.4em] border border-slate-200 rounded-xl"
          />
          <button
            type="submit"
            disabled={loading || secondsLeft === 0 || !requestId}
            className="w-full py-3 rounded-xl bg-primary-600 hover:bg-primary-700 text-white font-bold text-sm disabled:opacity-50"
          >
            {loading ? 'Verifying...' : 'Verify OTP & Continue to Payment'}
          </button>
        </form>

        <Link href="/resume-builder/create" className="flex items-center justify-center gap-1 text-xs text-slate-500 hover:text-navy-900">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Editor
        </Link>
      </div>
    </div>
  );
}

export default function ResumeVerifyOtpPage() {
  return (
    <Suspense fallback={<div className="text-center py-16 text-sm text-slate-400">Loading...</div>}>
      <VerifyOtpForm />
    </Suspense>
  );
}
