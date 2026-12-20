'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { api } from '../../services/api';
import { useLanguage } from '../../context/LanguageContext';
import { translateApiError } from '../../lib/i18n';
import {
  ShieldCheck,
  Mail,
  Smartphone,
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  Clock,
} from 'lucide-react';

type Step = 'identify' | 'verify' | 'completed';
type RecoveryMethod = 'email' | 'mobile';

export default function ForgotPasswordPage() {
  const { t, language } = useLanguage();
  const [step, setStep] = useState<Step>('identify');
  const [method, setMethod] = useState<RecoveryMethod>('email');
  const [identifier, setIdentifier] = useState('');

  // Challenge state
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [identifierMasked, setIdentifierMasked] = useState('');
  const [otp, setOtp] = useState('');
  const [expirySeconds, setExpirySeconds] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [deliveryStatus, setDeliveryStatus] = useState<string>('');

  // UI state
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [infoMessage, setInfoMessage] = useState('');

  // Countdown timers
  useEffect(() => {
    if (step !== 'verify') return;
    const timer = setInterval(() => {
      setExpirySeconds((prev) => (prev > 0 ? prev - 1 : 0));
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [step]);

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setInfoMessage('');

    const trimmed = identifier.trim();
    if (!trimmed) {
      setErrorMessage(method === 'email' ? 'Please enter your registered email address.' : 'Please enter your registered mobile number.');
      return;
    }

    if (method === 'email' && !/^\S+@\S+\.\S+$/.test(trimmed)) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }

    if (method === 'mobile' && !/^\+?[0-9\s-]{8,16}$/.test(trimmed)) {
      setErrorMessage('Please enter a valid mobile number (e.g., +91 9876543210).');
      return;
    }

    setIsLoading(true);
    try {
      const res = await api.requestRecoveryOtp(method, trimmed);
      if (res.success && res.data) {
        setChallengeId(res.data.challengeId);
        setIdentifierMasked(res.data.identifierMasked || trimmed);
        setExpirySeconds(res.data.expiresInSeconds || 300);
        setResendCooldown(res.data.resendCooldownSeconds || 60);
        setInfoMessage(res.message || 'Verification code dispatched.');
        setStep('verify');
      } else {
        setErrorMessage(translateApiError(language, res.message));
      }
    } catch (err: any) {
      setErrorMessage(translateApiError(language, err.message));
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyAndComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setInfoMessage('');

    if (!challengeId) {
      setErrorMessage('No active recovery session. Please request a new code.');
      return;
    }

    if (!/^\d{6}$/.test(otp.trim())) {
      setErrorMessage('Please enter the 6-digit numeric verification code.');
      return;
    }

    setIsLoading(true);
    try {
      // Step 2a: Verify OTP
      const verifyRes = await api.verifyRecoveryOtp(challengeId, otp.trim());
      if (!verifyRes.success || !verifyRes.data?.resetToken) {
        setErrorMessage(verifyRes.message || 'Invalid or expired verification code.');
        setIsLoading(false);
        return;
      }

      // Step 2b: Complete Reset (generates & delivers temporary password)
      const resetRes = await api.completePasswordReset(verifyRes.data.resetToken);
      if (resetRes.success) {
        setDeliveryStatus(resetRes.data?.deliveryStatus || 'success');
        setInfoMessage(resetRes.message || 'Temporary password dispatched.');
        setStep('completed');
      } else {
        setErrorMessage(resetRes.message || 'Failed to complete password reset.');
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Verification failed. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (!challengeId || resendCooldown > 0 || isLoading) return;
    setErrorMessage('');
    setInfoMessage('');
    setIsLoading(true);

    try {
      const res = await api.resendRecoveryOtp(challengeId);
      if (res.success) {
        setResendCooldown(res.data?.resendCooldownSeconds || 60);
        setExpirySeconds(300);
        setInfoMessage('A new 6-digit verification code has been sent.');
      } else {
        setErrorMessage(res.message || 'Could not resend verification code.');
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to resend code.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-[82vh] flex items-center justify-center px-4 py-12">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-3xl p-8 shadow-xl shadow-slate-200/50 space-y-6">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-primary-100 text-primary-700 flex items-center justify-center mx-auto shadow-sm">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-bold text-navy-950">{t('auth.recoveryTitle')}</h1>
          <p className="text-xs text-slate-500">
            {step === 'identify' && 'Verify your identity to receive a temporary login password'}
            {step === 'verify' && 'Enter the 6-digit verification code sent to your contact'}
            {step === 'completed' && 'Identity verified and temporary password dispatched'}
          </p>
        </div>

        {errorMessage && (
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {infoMessage && step !== 'completed' && (
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 text-xs">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{infoMessage}</span>
          </div>
        )}

        {/* STEP 1: IDENTIFY ACCOUNT */}
        {step === 'identify' && (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setMethod('email');
                  setIdentifier('');
                  setErrorMessage('');
                }}
                className={`flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg transition ${
                  method === 'email'
                    ? 'bg-white text-primary-700 shadow-sm'
                    : 'text-slate-600 hover:text-navy-900'
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                Email Address
              </button>
              <button
                type="button"
                onClick={() => {
                  setMethod('mobile');
                  setIdentifier('');
                  setErrorMessage('');
                }}
                className={`flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg transition ${
                  method === 'mobile'
                    ? 'bg-white text-primary-700 shadow-sm'
                    : 'text-slate-600 hover:text-navy-900'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                Mobile Number
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-navy-900">
                {method === 'email' ? 'Registered Email Address' : 'Registered Mobile Number'}
              </label>
              <div className="relative">
                {method === 'email' ? (
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                ) : (
                  <Smartphone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                )}
                <input
                  type={method === 'email' ? 'email' : 'tel'}
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={method === 'email' ? 'you@example.com' : '+91 9876543210'}
                  className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
                />
              </div>
              <p className="text-[11px] text-slate-400">
                Note: Account recovery can only be requested once every 24 hours.
              </p>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3 rounded-xl bg-primary-600 hover:bg-primary-700 text-white font-bold text-sm shadow transition disabled:opacity-50"
            >
              {isLoading ? t('auth.sendingCode') : t('auth.sendCode')}
            </button>
          </form>
        )}

        {/* STEP 2: VERIFY OTP */}
        {step === 'verify' && (
          <form onSubmit={handleVerifyAndComplete} className="space-y-4">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 flex items-center justify-between">
              <span>
                Sent via <strong className="uppercase">{method}</strong> to{' '}
                <strong className="text-navy-900">{identifierMasked}</strong>
              </span>
              <span className="flex items-center gap-1 font-mono text-primary-700 font-semibold">
                <Clock className="w-3.5 h-3.5" />
                {formatTime(expirySeconds)}
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-navy-900">{t('auth.otpLabel')}</label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  className="w-full pl-9 pr-3 py-2.5 text-sm tracking-[0.35em] font-mono font-bold border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading || expirySeconds === 0}
              className="w-full py-3 rounded-xl bg-primary-600 hover:bg-primary-700 text-white font-bold text-sm shadow transition disabled:opacity-50"
            >
              {isLoading ? 'Verifying...' : 'Verify & Send Temporary Password'}
            </button>

            <div className="flex items-center justify-between pt-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setStep('identify');
                  setOtp('');
                  setErrorMessage('');
                }}
                className="text-slate-500 hover:text-navy-900 font-medium"
              >
                Change {method}
              </button>
              <button
                type="button"
                onClick={handleResendOtp}
                disabled={resendCooldown > 0 || isLoading}
                className="flex items-center gap-1 font-semibold text-primary-600 hover:text-primary-700 disabled:text-slate-400"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {resendCooldown > 0 ? `${t('auth.resendCode')} (${resendCooldown}s)` : t('auth.resendCode')}
              </button>
            </div>
          </form>
        )}

        {/* STEP 3: TEMPORARY PASSWORD DISPATCHED */}
        {step === 'completed' && (
          <div className="space-y-4 text-center">
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
              <h2 className="text-sm font-bold">Temporary Password Dispatched</h2>
              <p className="text-xs leading-relaxed">
                A secure alphabetic temporary password has been sent to{' '}
                <strong>{identifierMasked}</strong> via <strong>{method}</strong>.
              </p>
              {deliveryStatus === 'dev_fallback' && (
                <p className="text-[11px] bg-white/70 rounded-lg p-2 text-emerald-900 border border-emerald-200">
                  Development Mode: Check your backend server console logs for the dispatched temporary password.
                </p>
              )}
            </div>

            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs text-left">
              <strong>Important:</strong> After logging in with your temporary password, you will be required to set a new permanent password before accessing the platform.
            </div>

            <Link
              href="/login"
              className="block w-full py-3 rounded-xl bg-primary-600 hover:bg-primary-700 text-white font-bold text-sm shadow transition"
            >
              {t('auth.backToSignIn')}
            </Link>
          </div>
        )}

        <div className="text-center pt-2 border-t border-slate-100">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-navy-900"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {t('auth.backToSignIn')}
          </Link>
        </div>
      </div>
    </div>
  );
}
