'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { FileText, Lock, Sparkles, Edit3, Eye, History, ArrowRight } from 'lucide-react';

export default function ResumeBuilderHubPage() {
  const { user, isLoading: authLoading } = useAuth();
  const { t } = useLanguage();
  const [eligible, setEligible] = useState(false);
  const [currentPlan, setCurrentPlan] = useState('FREE');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      if (!user) {
        setLoading(false);
        return;
      }
      const res = await api.getResumeEligibility();
      if (res.success && res.data) {
        setEligible(res.data.eligible);
        setCurrentPlan(res.data.currentPlan);
      }
      setLoading(false);
    };
    if (!authLoading) load();
  }, [user, authLoading]);

  if (loading || authLoading) {
    return <div className="max-w-4xl mx-auto px-4 py-16 text-center text-sm text-slate-500">Loading Resume Builder...</div>;
  }

  if (!user || user.role !== 'student') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <Lock className="w-10 h-10 text-slate-400 mx-auto" />
        <h1 className="text-2xl font-bold text-navy-950">Student Access Only</h1>
        <p className="text-sm text-slate-600">Sign in with a Student account to access the Premium Resume Builder.</p>
        <Link href="/login" className="inline-block px-5 py-2.5 rounded-xl bg-primary-600 text-white text-xs font-bold">
          Sign In
        </Link>
      </div>
    );
  }

  if (!eligible) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16">
        <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center space-y-5 shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
            <Lock className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-bold text-navy-950">{t('rb.lockedTitle')}</h1>
          <p className="text-sm text-slate-600">
            Your current plan is <strong>{currentPlan}</strong>. Upgrade to <strong>Bronze, Silver, or Gold</strong> to unlock ATS-friendly resume templates, live preview, and PDF generation (₹50 per generated version).
          </p>
          <Link
            href="/subscriptions"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-primary-600 hover:bg-primary-700 text-white font-bold text-sm shadow transition"
          >
            {t('rb.upgradeBtn')} <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-10 space-y-8">
      <div className="space-y-2">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-50 text-primary-700 text-xs font-semibold">
          <Sparkles className="w-3.5 h-3.5" />
          Premium Resume Builder ({currentPlan} Plan)
        </div>
        <h1 className="text-3xl font-bold text-navy-950">{t('rb.title')}</h1>
        <p className="text-sm text-slate-600">
          Create drafts, preview 4 ATS-friendly templates, verify via Email OTP, and generate downloadable PDFs for ₹50/version.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Link href="/resume-builder/create" className="p-6 bg-white border border-slate-200 rounded-3xl hover:border-primary-400 transition space-y-3">
          <Edit3 className="w-7 h-7 text-primary-600" />
          <h2 className="font-bold text-navy-950">Create / Edit Resume</h2>
          <p className="text-xs text-slate-600">Fill in personal info, education, skills, projects, and customize your template.</p>
        </Link>

        <Link href="/resume-builder/preview" className="p-6 bg-white border border-slate-200 rounded-3xl hover:border-primary-400 transition space-y-3">
          <Eye className="w-7 h-7 text-indigo-600" />
          <h2 className="font-bold text-navy-950">Live Resume Preview</h2>
          <p className="text-xs text-slate-600">Inspect your single-column ATS layout before requesting OTP &amp; generating PDF.</p>
        </Link>

        <Link href="/resume-builder/history" className="p-6 bg-white border border-slate-200 rounded-3xl hover:border-primary-400 transition space-y-3">
          <History className="w-7 h-7 text-emerald-600" />
          <h2 className="font-bold text-navy-950">Versions &amp; History</h2>
          <p className="text-xs text-slate-600">Download paid PDFs, set your default internship resume, and view payment history.</p>
        </Link>
      </div>
    </div>
  );
}
