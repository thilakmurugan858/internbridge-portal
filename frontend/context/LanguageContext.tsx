'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { SupportedLang, translate } from '../lib/i18n';
import { api } from '../services/api';
import { useAuth } from './AuthContext';

interface LanguageContextType {
  language: SupportedLang;
  t: (key: string) => string;
  selectLanguage: (lang: SupportedLang) => Promise<void>;
  pendingFrenchRequestId: string | null;
  pendingEmailMasked: string;
  frenchOtpError: string;
  isUpdating: boolean;
  verifyFrenchOtp: (otp: string) => Promise<boolean>;
  cancelFrenchOtp: () => void;
}

const LanguageContext = createContext<LanguageContextType>({
  language: 'en',
  t: (key) => key,
  selectLanguage: async () => {},
  pendingFrenchRequestId: null,
  pendingEmailMasked: '',
  frenchOtpError: '',
  isUpdating: false,
  verifyFrenchOtp: async () => false,
  cancelFrenchOtp: () => {},
});

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [language, setLanguage] = useState<SupportedLang>('en');
  const [pendingFrenchRequestId, setPendingFrenchRequestId] = useState<string | null>(null);
  const [pendingEmailMasked, setPendingEmailMasked] = useState('');
  const [frenchOtpError, setFrenchOtpError] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);

  // Sync language preference on login/logout
  useEffect(() => {
    if (user) {
      api.getLanguagePreference().then((res) => {
        if (res.success && res.data?.preferredLanguage) {
          const pref = res.data.preferredLanguage as SupportedLang;
          setLanguage(pref);
          if (typeof window !== 'undefined') {
            localStorage.setItem('internbridge_lang', pref);
          }
        }
      });
    } else if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('internbridge_lang') as SupportedLang | null;
      if (saved && saved !== 'fr') {
        setLanguage(saved);
      } else {
        setLanguage('en');
      }
    }
  }, [user]);

  const t = (key: string) => translate(language, key);

  const selectLanguage = async (lang: SupportedLang) => {
    if (isUpdating || lang === language) return;
    setFrenchOtpError('');

    if (!user) {
      if (lang === 'fr') {
        setFrenchOtpError('Please sign in to verify your email before switching to French.');
        return;
      }
      setLanguage(lang);
      if (typeof window !== 'undefined') localStorage.setItem('internbridge_lang', lang);
      return;
    }

    setIsUpdating(true);
    try {
      const res = await api.requestLanguageChange(lang);
      if (res.success && res.data) {
        if (res.data.requiresOtp && res.data.requestId) {
          setPendingFrenchRequestId(res.data.requestId);
          setPendingEmailMasked(res.data.emailMasked || '');
        } else {
          setLanguage(lang);
          if (typeof window !== 'undefined') localStorage.setItem('internbridge_lang', lang);
        }
      } else {
        setFrenchOtpError(res.message || 'Failed to update language.');
      }
    } finally {
      setIsUpdating(false);
    }
  };

  const verifyFrenchOtp = async (otp: string): Promise<boolean> => {
    if (!pendingFrenchRequestId) return false;
    setFrenchOtpError('');
    setIsUpdating(true);
    try {
      const res = await api.verifyFrenchOtp(pendingFrenchRequestId, otp);
      if (res.success) {
        setLanguage('fr');
        if (typeof window !== 'undefined') localStorage.setItem('internbridge_lang', 'fr');
        setPendingFrenchRequestId(null);
        return true;
      }
      setFrenchOtpError(res.message || 'Invalid or expired OTP.');
      return false;
    } finally {
      setIsUpdating(false);
    }
  };

  const cancelFrenchOtp = () => {
    setPendingFrenchRequestId(null);
    setFrenchOtpError('');
  };

  return (
    <LanguageContext.Provider
      value={{
        language,
        t,
        selectLanguage,
        pendingFrenchRequestId,
        pendingEmailMasked,
        frenchOtpError,
        isUpdating,
        verifyFrenchOtp,
        cancelFrenchOtp,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => useContext(LanguageContext);
