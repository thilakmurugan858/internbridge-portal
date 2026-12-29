'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { translateApiError } from '../../lib/i18n';
import { getFirebaseAuth, isFirebaseConfigured } from '../../lib/firebase';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { GoogleSignInButton } from '../../components/GoogleSignInButton';
import { GraduationCap, Lock, Mail, AlertCircle, ArrowRight, Sparkles } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const { t, language } = useLanguage();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [otpChallengeId, setOtpChallengeId] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpEmailMasked, setOtpEmailMasked] = useState('');
  const [otpInfoMsg, setOtpInfoMsg] = useState('');

  const completeLoginRedirect = (token: string, user: any) => {
    login(token, user);
    if (user.mustChangePassword) {
      router.push('/change-password');
    } else if (user.role === 'employer') {
      router.push('/employer');
    } else if (user.role === 'admin') {
      router.push('/admin');
    } else {
      router.push('/student');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setOtpInfoMsg('');
    setIsLoading(true);

    try {
      const fbAuth = isFirebaseConfigured() ? getFirebaseAuth() : null;
      let res: any;

      if (fbAuth) {
        try {
          const cred = await signInWithEmailAndPassword(fbAuth, email.trim(), password);
          if (!cred.user.emailVerified) {
            setErrorMessage('Please verify your email address before signing in. Check your inbox for the verification link.');
            setIsLoading(false);
            return;
          }
          const idToken = await cred.user.getIdToken();
          res = await api.firebaseAuth({ idToken });
        } catch (fbErr: any) {
          // Legacy MongoDB users not yet in Firebase fall back to /auth/login
          if (fbErr?.code === 'auth/user-not-found' || fbErr?.code === 'auth/invalid-credential') {
            res = await api.login({ email: email.trim(), password });
          } else {
            throw fbErr;
          }
        }
      } else {
        res = await api.login({ email: email.trim(), password });
      }

      if (res.success && res.data?.requiresOtp && res.data?.challengeId) {
        setOtpChallengeId(res.data.challengeId);
        setOtpEmailMasked(res.data.emailMasked || email);
        setOtpInfoMsg('Chrome browser detected. Enter the 6-digit verification code sent to your email.');
      } else if (res.success && res.data?.token && res.data?.user) {
        completeLoginRedirect(res.data.token, res.data.user);
      } else {
        setErrorMessage(translateApiError(language, res.message));
      }
    } catch (err: any) {
      setErrorMessage(translateApiError(language, err.message));
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setIsLoading(true);
    try {
      const res = await api.verifyLoginOtp(otpChallengeId, otpCode.trim());
      if (res.success && res.data?.token && res.data?.user) {
        completeLoginRedirect(res.data.token, res.data.user);
      } else {
        setErrorMessage(res.message || 'Invalid verification code.');
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to verify OTP.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendOtp = async () => {
    setErrorMessage('');
    setOtpInfoMsg('');
    try {
      const res = await api.resendLoginOtp(otpChallengeId);
      if (res.success) {
        setOtpInfoMsg('A new verification code has been sent to your email.');
      } else {
        setErrorMessage(res.message || 'Could not resend code.');
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Could not resend code.');
    }
  };

  const setDemoCredentials = (demoEmail: string, demoPass: string) => {
    setEmail(demoEmail);
    setPassword(demoPass);
    setErrorMessage('');
  };

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4 py-12">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-3xl p-8 shadow-xl shadow-slate-200/50 space-y-6">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-primary-100 text-primary-700 flex items-center justify-center mx-auto shadow-sm">
            <GraduationCap className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-bold text-navy-950">{t('auth.welcomeBack')}</h1>
          <p className="text-xs text-slate-500">{t('auth.signInSubtitle')}</p>
        </div>

        {errorMessage && (
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {otpChallengeId ? (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            {otpInfoMsg && (
              <div className="p-3 rounded-xl bg-primary-50 border border-primary-200 text-primary-800 text-xs">
                {otpInfoMsg} ({otpEmailMasked})
              </div>
            )}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-navy-900">6-Digit Email OTP</label>
              <input
                type="text"
                required
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder="Enter 6-digit code"
                className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 tracking-widest text-center font-mono"
              />
            </div>
            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-2.5 rounded-xl bg-primary-600 hover:bg-primary-700 text-white font-semibold text-sm transition disabled:opacity-50"
            >
              {isLoading ? 'Verifying...' : 'Verify & Sign In'}
            </button>
            <div className="flex justify-between text-xs">
              <button
                type="button"
                onClick={handleResendOtp}
                className="text-primary-600 font-semibold hover:underline"
              >
                Resend Code
              </button>
              <button
                type="button"
                onClick={() => {
                  setOtpChallengeId('');
                  setOtpCode('');
                }}
                className="text-slate-500 hover:underline"
              >
                Back to Login
              </button>
            </div>
          </form>
        ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-navy-900">{t('auth.emailLabel')}</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between items-center text-xs">
              <label className="font-semibold text-navy-900">{t('auth.passwordLabel')}</label>
              <Link
                href="/forgot-password"
                className="font-semibold text-primary-600 hover:text-primary-700 hover:underline"
              >
                {t('auth.forgotPassword')}
              </Link>
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-3 rounded-xl bg-primary-600 hover:bg-primary-700 text-white font-bold text-sm shadow transition disabled:opacity-50"
          >
            {isLoading ? t('auth.signingIn') : t('auth.signInBtn')}
          </button>
        </form>
        )}

        <div className="relative flex py-1 items-center">
          <div className="flex-grow border-t border-slate-200" />
          <span className="flex-shrink mx-3 text-[11px] font-semibold text-slate-400 uppercase">{t('auth.or')}</span>
          <div className="flex-grow border-t border-slate-200" />
        </div>

        <GoogleSignInButton
          onError={setErrorMessage}
          onOtpRequired={({ challengeId, emailMasked }) => {
            setOtpChallengeId(challengeId);
            setOtpEmailMasked(emailMasked || '');
            setOtpInfoMsg('Chrome browser detected. Enter the 6-digit verification code sent to your email.');
          }}
          text="signin_with"
        />

        {/* Demo Account Presets */}
        <div className="pt-4 border-t border-slate-100 space-y-2">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block text-center">
            {t('auth.demoHeader')}
          </span>
          <div className="grid grid-cols-3 gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => setDemoCredentials('student@internbridge.dev', 'DemoPassword123!')}
              className="py-1.5 px-2 bg-slate-50 hover:bg-primary-50 hover:text-primary-700 border border-slate-200 rounded-lg text-slate-700 font-medium transition"
            >
              🎓 {t('auth.demoStudent')}
            </button>
            <button
              type="button"
              onClick={() => setDemoCredentials('employer@internbridge.dev', 'DemoPassword123!')}
              className="py-1.5 px-2 bg-slate-50 hover:bg-primary-50 hover:text-primary-700 border border-slate-200 rounded-lg text-slate-700 font-medium transition"
            >
              💼 {t('auth.demoEmployer')}
            </button>
            <button
              type="button"
              onClick={() => setDemoCredentials('admin@internbridge.dev', 'DemoPassword123!')}
              className="py-1.5 px-2 bg-slate-50 hover:bg-purple-50 hover:text-purple-700 border border-slate-200 rounded-lg text-slate-700 font-medium transition"
            >
              🛡️ {t('auth.demoAdmin')}
            </button>
          </div>
        </div>

        <div className="text-center text-xs text-slate-500 pt-2">
          {t('auth.noAccount')}{' '}
          <Link href="/register" className="font-semibold text-primary-600 hover:underline">
            {t('auth.registerFree')}
          </Link>
        </div>
      </div>
    </div>
  );
}
