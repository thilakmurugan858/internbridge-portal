
'use client';

import React, { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { translateApiError } from '../../lib/i18n';
import { getFirebaseAuth, isFirebaseConfigured } from '../../lib/firebase';
import { createUserWithEmailAndPassword, sendEmailVerification, signOut, updateProfile } from 'firebase/auth';
import { GoogleSignInButton } from '../../components/GoogleSignInButton';
import {
  GraduationCap,
  Briefcase,
  Mail,
  Lock,
  User,
  Building,
  AlertCircle,
} from 'lucide-react';

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login } = useAuth();
  const { t, language } = useLanguage();

  const initialRole =
    searchParams.get('role') === 'employer' ? 'employer' : 'student';

  const [role, setRole] = useState<'student' | 'employer'>(initialRole);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [designation, setDesignation] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [verificationSentMsg, setVerificationSentMsg] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [otpChallengeId, setOtpChallengeId] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpEmailMasked, setOtpEmailMasked] = useState('');
  const [otpInfoMsg, setOtpInfoMsg] = useState('');

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setIsLoading(true);
    try {
      const res = await api.verifyLoginOtp(otpChallengeId, otpCode.trim());
      if (res.success && res.data?.token && res.data?.user) {
        login(res.data.token, res.data.user);
        if (res.data.user.mustChangePassword) router.push('/change-password');
        else if (res.data.user.role === 'employer') router.push('/employer');
        else if (res.data.user.role === 'admin') router.push('/admin');
        else router.push('/student');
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    if (!/^[^\s@]+@gmail\.com$/i.test(email.trim())) {
      setErrorMessage('Please use a Gmail address ending in @gmail.com.');
      return;
    }
    setIsLoading(true);

    try {
      const payload: any = {
        name: name.trim(),
        email: email.trim(),
        password,
        role,
      };

      if (role === 'employer') {
        if (!companyName.trim()) {
          setErrorMessage(t('auth.companyRequired'));
          setIsLoading(false);
          return;
        }

        payload.companyName = companyName.trim();
        payload.designation = designation.trim() || 'Hiring Manager';
      }

      const fbAuth = isFirebaseConfigured() ? getFirebaseAuth() : null;
      if (fbAuth) {
        const cred = await createUserWithEmailAndPassword(fbAuth, email.trim(), password);
        await updateProfile(cred.user, { displayName: name.trim() });
        await sendEmailVerification(cred.user);
        await signOut(fbAuth);
        setVerificationSentMsg('Verification email sent! Please check your inbox and verify your email before logging in.');
        setIsLoading(false);
        return;
      }

      const res = await api.register(payload);

      if (res.success && res.data?.token && res.data?.user) {
        login(res.data.token, res.data.user);

        if (role === 'employer') {
          router.push('/employer');
        } else {
          router.push('/student');
        }
      } else {
        setErrorMessage(
          res.message?.startsWith('Email verification is required')
            ? res.message
            : translateApiError(language, res.message)
        );
      }
    } catch (err: any) {
      setErrorMessage(translateApiError(language, err.message));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-[85vh] flex items-center justify-center px-4 py-12">
      <div className="max-w-lg w-full bg-white border border-slate-200 rounded-3xl p-8 shadow-xl shadow-slate-200/50 space-y-6">

        {/* Page Heading */}
        <div className="text-center space-y-2">
          <h1 className="text-2xl font-bold text-navy-950">
            {t('auth.createAccount')}
          </h1>
          <p className="text-xs text-slate-500">
            {t('auth.registerSubtitle')}
          </p>
        </div>

        {/* Role Toggle Selector */}
        <div className="grid grid-cols-2 gap-2 p-1.5 bg-slate-100 rounded-2xl">
          <button
            type="button"
            onClick={() => setRole('student')}
            className={`flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold transition ${
              role === 'student'
                ? 'bg-white text-primary-700 shadow-sm'
                : 'text-slate-600 hover:text-navy-900'
            }`}
          >
            <GraduationCap className="w-4 h-4" />
            {t('auth.studentRole')}
          </button>

          <button
            type="button"
            onClick={() => setRole('employer')}
            className={`flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold transition ${
              role === 'employer'
                ? 'bg-white text-primary-700 shadow-sm'
                : 'text-slate-600 hover:text-navy-900'
            }`}
          >
            <Briefcase className="w-4 h-4" />
            {t('auth.employerRole')}
          </button>
        </div>

        {/* Error Message */}
        {verificationSentMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs">
            {verificationSentMsg}
          </div>
        )}

        {errorMessage && (
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Registration Form or OTP Verification */}
        {otpChallengeId ? (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            {otpInfoMsg && (
              <div className="p-3 rounded-xl bg-primary-50 border border-primary-200 text-primary-800 text-xs">
                {otpInfoMsg} {otpEmailMasked ? `(${otpEmailMasked})` : ''}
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
              {isLoading ? 'Verifying...' : 'Verify & Continue'}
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
                  setOtpInfoMsg('');
                }}
                className="text-slate-500 hover:underline"
              >
                Back to Register
              </button>
            </div>
          </form>
        ) : (
        <form onSubmit={handleSubmit} className="space-y-4">

          {/* Full Name */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-navy-900">
              {t('auth.fullName')}
            </label>

            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />

              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('auth.fullNamePlaceholder')}
                className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
              />
            </div>
          </div>

          {/* Email */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-navy-900">
              {t('auth.emailLabel')}
            </label>

            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />

              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@gmail.com"
                className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
              />
            </div>
            <p className="text-[11px] text-slate-400">Use a Gmail address to create your account.</p>
          </div>

          {/* Employer Fields */}
          {role === 'employer' && (
            <>
              {/* Company Name */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-navy-900">
                  {t('auth.companyName')}
                </label>

                <div className="relative">
                  <Building className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />

                  <input
                    type="text"
                    required
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder={t('auth.companyNamePlaceholder')}
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
                  />
                </div>
              </div>

              {/* Designation */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-navy-900">
                  {t('auth.designation')}
                </label>

                <input
                  type="text"
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                  placeholder={t('auth.designationPlaceholder')}
                  className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
                />
              </div>
            </>
          )}

          {/* Password */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-navy-900">
              {t('auth.passwordLabel')}
            </label>

            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />

              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('auth.passwordPlaceholder')}
                className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
              />
            </div>
          </div>

          {/* Submit */}
          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-3 rounded-xl bg-primary-600 hover:bg-primary-700 text-white font-bold text-sm shadow transition disabled:opacity-50"
          >
            {isLoading
              ? t('auth.creatingAccount')
              : role === 'employer'
                ? t('auth.employerRole')
                : t('auth.studentRole')}
          </button>
        </form>
        )}

        {/* Divider */}
        <div className="relative flex py-1 items-center">
          <div className="flex-grow border-t border-slate-200" />

          <span className="flex-shrink mx-3 text-[11px] font-semibold text-slate-400 uppercase">
            {t('auth.or')}
          </span>

          <div className="flex-grow border-t border-slate-200" />
        </div>

        {/* Google Sign In */}
        <GoogleSignInButton
          role={role}
          companyName={role === 'employer' ? companyName : undefined}
          designation={role === 'employer' ? designation : undefined}
          onError={setErrorMessage}
          onOtpRequired={({ challengeId, emailMasked, message }) => {
            setErrorMessage('');
            setOtpChallengeId(challengeId);
            setOtpEmailMasked(emailMasked || '');
            setOtpInfoMsg(
              message || 'Enter the 6-digit verification code sent to your email.'
            );
          }}
          text="signup_with"
        />

        {/* Login Link */}
        <div className="text-center text-xs text-slate-500 pt-2">
          {t('auth.alreadyRegistered')}{' '}

          <Link
            href="/login"
            className="font-semibold text-primary-600 hover:underline"
          >
            {t('auth.loginHere')}
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  const { } = {};

  return (
    <Suspense
      fallback={
        <div className="text-center py-16 text-slate-400">
          Loading registration...
        </div>
      }
    >
      <RegisterForm />
    </Suspense>
  );
}
