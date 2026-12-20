'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api } from '../../../services/api';
import { Save, Sparkles, Plus, Trash2, AlertCircle, CheckCircle2, ArrowLeft } from 'lucide-react';

export default function ResumeCreatePage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [template, setTemplate] = useState<'classic' | 'modern' | 'technical' | 'fresher'>('classic');
  const [accentColor, setAccentColor] = useState('#4f46e5');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [location, setLocation] = useState('');
  const [summary, setSummary] = useState('');
  const [technicalSkills, setTechnicalSkills] = useState('');
  const [education, setEducation] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);

  useEffect(() => {
    const load = async () => {
      const res = await api.getResumeDraft();
      if (res.success && res.data?.resume) {
        const r = res.data.resume;
        setTemplate(r.template || 'classic');
        setAccentColor(r.accentColor || '#4f46e5');
        setFullName(r.personalInfo?.fullName || '');
        setEmail(r.personalInfo?.email || '');
        setPhone(r.personalInfo?.phone || '');
        setLocation(r.personalInfo?.location || '');
        setSummary(r.summary || '');
        setTechnicalSkills((r.technicalSkills || []).join(', '));
        setEducation(r.education || []);
        setProjects(r.projects || []);
      }
      setLoading(false);
    };
    load();
  }, []);

  const buildPayload = () => ({
    template,
    accentColor,
    personalInfo: { fullName, email, phone, location },
    summary,
    technicalSkills: technicalSkills.split(',').map((s) => s.trim()).filter(Boolean),
    education,
    projects,
  });

  const handleSaveDraft = async () => {
    setError('');
    setSuccess('');
    setSaving(true);
    const res = await api.saveResumeDraft(buildPayload());
    if (res.success) setSuccess('Draft saved successfully.');
    else setError(res.message || 'Failed to save draft.');
    setSaving(false);
  };

  const handleGenerate = async () => {
    setError('');
    setSuccess('');
    setGenerating(true);
    const saveRes = await api.saveResumeDraft(buildPayload());
    if (!saveRes.success) {
      setError(saveRes.message || 'Please save a valid draft first.');
      setGenerating(false);
      return;
    }

    const otpRes = await api.requestResumeOtp();
    if (otpRes.success && otpRes.data?.requestId) {
      router.push(`/resume-builder/verify-otp?requestId=${otpRes.data.requestId}`);
    } else {
      setError(otpRes.message || 'Failed to initiate OTP verification.');
    }
    setGenerating(false);
  };

  if (loading) {
    return <div className="max-w-4xl mx-auto px-4 py-16 text-center text-sm text-slate-500">Loading editor...</div>;
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-10 space-y-6">
      <div className="flex items-center justify-between">
        <Link href="/resume-builder" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-navy-900">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Resume Builder
        </Link>
        <div className="flex items-center gap-2">
          <button
            onClick={handleSaveDraft}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold"
          >
            <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save Draft'}
          </button>
          <button
            onClick={handleGenerate}
            disabled={generating}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold shadow"
          >
            <Sparkles className="w-3.5 h-3.5" /> {generating ? 'Sending OTP...' : 'Generate Resume (₹50)'}
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}
      {success && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {success}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-semibold text-navy-900 block mb-1">ATS Template</label>
            <select
              value={template}
              onChange={(e) => setTemplate(e.target.value as any)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            >
              <option value="classic">Classic Professional</option>
              <option value="modern">Modern Minimal</option>
              <option value="technical">Technical / Software Developer</option>
              <option value="fresher">Fresher / Student</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-navy-900 block mb-1">Accent Color</label>
            <input
              type="color"
              value={accentColor}
              onChange={(e) => setAccentColor(e.target.value)}
              className="h-9 w-20 rounded border border-slate-200"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <input
            type="text"
            placeholder="Full Name *"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-xl"
          />
          <input
            type="email"
            placeholder="Email Address *"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-xl"
          />
          <input
            type="text"
            placeholder="Mobile Number"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-xl"
          />
          <input
            type="text"
            placeholder="Current Location"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-200 rounded-xl"
          />
        </div>

        <textarea
          rows={3}
          placeholder="Career Objective / Professional Summary"
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
        />

        <input
          type="text"
          placeholder="Technical Skills (comma-separated, e.g. TypeScript, React, Node.js, MongoDB)"
          value={technicalSkills}
          onChange={(e) => setTechnicalSkills(e.target.value)}
          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
        />

        {/* Education */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-navy-950">Education</h3>
            <button
              type="button"
              onClick={() =>
                setEducation([...education, { institution: '', degree: '', department: '', startYear: '', graduationYear: '', score: '' }])
              }
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary-600"
            >
              <Plus className="w-3.5 h-3.5" /> Add Education
            </button>
          </div>
          {education.map((edu, idx) => (
            <div key={idx} className="p-3 bg-slate-50 rounded-xl grid grid-cols-1 md:grid-cols-3 gap-2 relative">
              <input
                placeholder="Institution"
                value={edu.institution}
                onChange={(e) => {
                  const copy = [...education];
                  copy[idx].institution = e.target.value;
                  setEducation(copy);
                }}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              />
              <input
                placeholder="Degree (e.g. B.Tech)"
                value={edu.degree}
                onChange={(e) => {
                  const copy = [...education];
                  copy[idx].degree = e.target.value;
                  setEducation(copy);
                }}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              />
              <div className="flex gap-2">
                <input
                  placeholder="CGPA / %"
                  value={edu.score || ''}
                  onChange={(e) => {
                    const copy = [...education];
                    copy[idx].score = e.target.value;
                    setEducation(copy);
                  }}
                  className="flex-1 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                />
                <button
                  type="button"
                  onClick={() => setEducation(education.filter((_, i) => i !== idx))}
                  className="text-red-500 p-1"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Projects */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-navy-950">Projects</h3>
            <button
              type="button"
              onClick={() => setProjects([...projects, { title: '', description: '', technologies: [], link: '' }])}
              className="inline-flex items-center gap-1 text-xs font-semibold text-primary-600"
            >
              <Plus className="w-3.5 h-3.5" /> Add Project
            </button>
          </div>
          {projects.map((proj, idx) => (
            <div key={idx} className="p-3 bg-slate-50 rounded-xl space-y-2">
              <div className="flex gap-2">
                <input
                  placeholder="Project Title"
                  value={proj.title}
                  onChange={(e) => {
                    const copy = [...projects];
                    copy[idx].title = e.target.value;
                    setProjects(copy);
                  }}
                  className="flex-1 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                />
                <button
                  type="button"
                  onClick={() => setProjects(projects.filter((_, i) => i !== idx))}
                  className="text-red-500 p-1"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <textarea
                rows={2}
                placeholder="Project Description"
                value={proj.description}
                onChange={(e) => {
                  const copy = [...projects];
                  copy[idx].description = e.target.value;
                  setProjects(copy);
                }}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
