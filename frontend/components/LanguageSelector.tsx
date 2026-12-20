'use client';

import React, { useState } from 'react';
import { SUPPORTED_LANGUAGES, SupportedLang } from '../lib/i18n';
import { useLanguage } from '../context/LanguageContext';
import { Globe, KeyRound, X } from 'lucide-react';

export const LanguageSelector: React.FC = () => {
  const {
    language,
    t,
    selectLanguage,
    pendingFrenchRequestId,
    pendingEmailMasked,
    frenchOtpError,
    isUpdating,
    verifyFrenchOtp,
    cancelFrenchOtp,
  } = useLanguage();

  const [otp, setOtp] = useState('');

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await verifyFrenchOtp(otp.trim());
    if (ok) setOtp('');
  };

  return (
    <>
      <div className="relative inline-flex items-center">
        <Globe className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 pointer-events-none" />
        <select
          aria-label="Select Language"
          value={language}
          disabled={isUpdating}
          onChange={(e) => selectLanguage(e.target.value as SupportedLang)}
          className="pl-7 pr-2 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-700 hover:border-primary-400 focus:outline-none"
        >
          {SUPPORTED_LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.native}
            </option>
          ))}
        </select>
      </div>

      {/* French OTP Verification Modal */}
      {pendingFrenchRequestId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-xl space-y-4 relative">
            <button
              onClick={cancelFrenchOtp}
              className="absolute top-4 right-4 text-slate-400 hover:text-slate-600"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="text-center space-y-1">
              <KeyRound className="w-7 h-7 text-primary-600 mx-auto" />
              <h3 className="text-base font-bold text-navy-950">{t('lang.frenchOtpTitle')}</h3>
              <p className="text-xs text-slate-500">
                {t('lang.frenchOtpDesc')} {pendingEmailMasked && `(${pendingEmailMasked})`}
              </p>
            </div>

            {frenchOtpError && (
              <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2">
                {frenchOtpError}
              </p>
            )}

            <form onSubmit={handleVerify} className="space-y-3">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                placeholder="123456"
                className="w-full px-3 py-2 text-center font-mono font-bold tracking-[0.35em] border border-slate-200 rounded-xl"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={cancelFrenchOtp}
                  className="flex-1 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
                >
                  {t('lang.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isUpdating}
                  className="flex-1 py-2 rounded-xl bg-primary-600 text-white text-xs font-bold"
                >
                  {t('lang.verifyBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
