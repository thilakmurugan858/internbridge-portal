'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '../../../services/api';
import { ArrowLeft, Edit3 } from 'lucide-react';

export default function ResumePreviewPage() {
  const [resume, setResume] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.getResumeDraft().then((res) => {
      if (res.success && res.data?.resume) setResume(res.data.resume);
      setLoading(false);
    });
  }, []);

  if (loading) {
    return <div className="max-w-3xl mx-auto px-4 py-16 text-center text-sm text-slate-500">Loading preview...</div>;
  }

  if (!resume) {
    return <div className="max-w-3xl mx-auto px-4 py-16 text-center text-sm text-slate-500">No resume draft found.</div>;
  }

  const accent = resume.accentColor || '#4f46e5';

  return (
    <div className="max-w-4xl mx-auto px-4 py-10 space-y-6">
      <div className="flex items-center justify-between">
        <Link href="/resume-builder" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-navy-900">
          <ArrowLeft className="w-3.5 h-3.5" /> Back
        </Link>
        <Link href="/resume-builder/create" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary-600 text-white text-xs font-bold">
          <Edit3 className="w-3.5 h-3.5" /> Edit Resume
        </Link>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-10 shadow-sm space-y-6">
        <div className="border-b-2 pb-4" style={{ borderColor: accent }}>
          <h1 className="text-2xl font-bold" style={{ color: accent }}>
            {resume.personalInfo?.fullName || 'Your Name'}
          </h1>
          <p className="text-xs text-slate-600 mt-1">
            {[resume.personalInfo?.email, resume.personalInfo?.phone, resume.personalInfo?.location].filter(Boolean).join('  |  ')}
          </p>
        </div>

        {resume.summary && (
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider mb-1" style={{ color: accent }}>
              Professional Summary
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">{resume.summary}</p>
          </div>
        )}

        {resume.technicalSkills?.length > 0 && (
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider mb-1" style={{ color: accent }}>
              Technical Skills
            </h2>
            <p className="text-sm text-slate-700">{resume.technicalSkills.join(', ')}</p>
          </div>
        )}

        {resume.education?.length > 0 && (
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider mb-2" style={{ color: accent }}>
              Education
            </h2>
            <div className="space-y-2">
              {resume.education.map((e: any, i: number) => (
                <div key={i} className="text-sm">
                  <p className="font-semibold text-navy-950">{e.degree} — {e.institution}</p>
                  {e.score && <p className="text-xs text-slate-500">Score: {e.score}</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        {resume.projects?.length > 0 && (
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider mb-2" style={{ color: accent }}>
              Projects
            </h2>
            <div className="space-y-2">
              {resume.projects.map((p: any, i: number) => (
                <div key={i} className="text-sm">
                  <p className="font-semibold text-navy-950">{p.title}</p>
                  <p className="text-xs text-slate-600">{p.description}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
