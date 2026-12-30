'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { getFirebaseAuth, googleProvider, isFirebaseConfigured } from '../lib/firebase';
import { signInWithPopup } from 'firebase/auth';

declare global {
  interface Window {
    google?: any;
  }
}

interface GoogleSignInButtonProps {
  role?: 'student' | 'employer';
  companyName?: string;
  designation?: string;
  onError?: (message: string) => void;
  onOtpRequired?: (data: { challengeId: string; emailMasked?: string; message?: string }) => void;
  text?: 'signin_with' | 'signup_with' | 'continue_with';
}

export const GoogleSignInButton: React.FC<GoogleSignInButtonProps> = ({
  role,
  companyName,
  designation,
  onError,
  onOtpRequired,
  text = 'continue_with',
}) => {
  const router = useRouter();
  const { login } = useAuth();
  const firebaseConfigured = isFirebaseConfigured();
  const [fbLoading, setFbLoading] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const buttonContainerRef = useRef<HTMLDivElement>(null);
  const isSubmittingRef = useRef(false);
  const clientId = (process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || '').trim();

  const handleFirebaseGoogleSignIn = async () => {
    const auth = getFirebaseAuth();
    if (!auth) {
      onError?.('Firebase Authentication is configured incompletely. Check the NEXT_PUBLIC_FIREBASE_* environment variables.');
      return;
    }
    setFbLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const idToken = await cred.user.getIdToken();
      const res = await api.firebaseAuth({ idToken, role, companyName, designation });
      if (res.success && res.data?.requiresOtp && res.data?.challengeId) {
        if (onOtpRequired) {
          onOtpRequired({
            challengeId: res.data.challengeId,
            emailMasked: res.data.emailMasked,
            message: res.message,
          });
        } else {
          onError?.('Email OTP verification is required. Please sign in from the Login page.');
        }
      } else if (res.success && res.data?.token && res.data?.user) {
        login(res.data.token, res.data.user);
        if (res.data.user.mustChangePassword) router.push('/change-password');
        else if (res.data.user.role === 'employer') router.push('/employer');
        else if (res.data.user.role === 'admin') router.push('/admin');
        else router.push('/student');
      } else {
        onError?.(res.message || 'Google authentication failed.');
      }
    } catch (err: any) {
      if (err?.code === 'auth/popup-blocked') {
        onError?.('Google sign-in popup was blocked by your browser. Please allow popups and try again.');
      } else if (err?.code === 'auth/unauthorized-domain') {
        onError?.('This domain is not authorized in Firebase Authentication. Add it in Firebase Console.');
      } else if (err?.code === 'auth/popup-closed-by-user') {
        onError?.('Google sign-in was cancelled.');
      } else {
        onError?.(err?.message || 'Google sign-in failed.');
      }
    } finally {
      setFbLoading(false);
    }
  };

  useEffect(() => {
    if (firebaseConfigured || !clientId) return;

    const handleCredentialResponse = async (response: any) => {
      if (isSubmittingRef.current) return;
      if (!response?.credential) {
        onError?.('Google Sign-In was cancelled or did not return credentials.');
        return;
      }

      isSubmittingRef.current = true;
      setIsLoading(true);
      onError?.('');

      try {
        const res = await api.googleAuth({
          idToken: response.credential,
          role,
          companyName: companyName?.trim() || undefined,
          designation: designation?.trim() || undefined,
        });

        if (res.success && res.data?.requiresOtp && res.data?.challengeId) {
          if (onOtpRequired) {
            onOtpRequired({
              challengeId: res.data.challengeId,
              emailMasked: res.data.emailMasked,
              message: res.message,
            });
          } else {
            onError?.('Email OTP verification is required. Please sign in from the Login page.');
          }
        } else if (res.success && res.data?.token && res.data?.user) {
          login(res.data.token, res.data.user);
          if (res.data.user.mustChangePassword) {
            router.push('/change-password');
          } else if (res.data.user.role === 'employer') {
            router.push('/employer');
          } else if (res.data.user.role === 'admin') {
            router.push('/admin');
          } else {
            router.push('/student');
          }
        } else {
          onError?.(res.message || 'Google authentication failed.');
        }
      } catch (err: any) {
        onError?.(err.message || 'Network error during Google authentication.');
      } finally {
        isSubmittingRef.current = false;
        setIsLoading(false);
      }
    };

    const initializeGsi = () => {
      if (!window.google?.accounts?.id || !buttonContainerRef.current) return;

      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: handleCredentialResponse,
      });

      buttonContainerRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(buttonContainerRef.current, {
        theme: 'outline',
        size: 'large',
        width: Math.min(buttonContainerRef.current.clientWidth, 400),
        text,
        shape: 'pill',
      });
    };

    if (window.google?.accounts?.id) {
      initializeGsi();
      return;
    }

    const existingScript = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existingScript) {
      existingScript.addEventListener('load', initializeGsi);
      return () => existingScript.removeEventListener('load', initializeGsi);
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = initializeGsi;
    script.onerror = () => {
      onError?.('Failed to load Google Sign-In script. Please check your internet connection.');
    };
    document.body.appendChild(script);
  }, [firebaseConfigured, clientId, role, companyName, designation, text]);

  if (firebaseConfigured) {
    return (
      <button
        type="button"
        onClick={handleFirebaseGoogleSignIn}
        disabled={fbLoading}
        className="w-full py-2.5 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-sm flex items-center justify-center gap-2.5 transition disabled:opacity-50"
      >
        <span>{fbLoading ? 'Signing in with Google...' : 'Continue with Google'}</span>
      </button>
    );
  }

  if (!clientId) {
    return (
      <button
        type="button"
        onClick={() =>
          onError?.(
            'Google Sign-In requires NEXT_PUBLIC_GOOGLE_CLIENT_ID in frontend/.env.local and GOOGLE_CLIENT_ID in backend/.env.'
          )
        }
        className="w-full py-2.5 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs flex items-center justify-center gap-2 transition"
      >
        <svg className="w-4 h-4" viewBox="0 0 24 24">
          <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
          />
          <path
            fill="#FBBC05"
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
          />
        </svg>
        Continue with Google
      </button>
    );
  }

  return (
    <div className="w-full space-y-1">
      <div ref={buttonContainerRef} className={`w-full flex justify-center ${isLoading ? 'opacity-50 pointer-events-none' : ''}`} />
      {isLoading && (
        <p className="text-[11px] text-center text-slate-500">Verifying Google account...</p>
      )}
    </div>
  );
};
