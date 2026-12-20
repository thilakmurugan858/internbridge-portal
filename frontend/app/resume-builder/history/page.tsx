'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '../../../services/api';
import { Download, Star, Trash2, ArrowLeft, FileText } from 'lucide-react';

export default function ResumeHistoryPage() {
  const [versions, setVersions] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const res = await api.getResumeHistory();
    if (res.success && res.data) {
      setVersions(res.data.versions || []);
      setRequests(res.data.requests || []);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const handleSetDefault = async (id: string) => {
    await api.setDefaultResumeVersion(id);
    await load();
  };

  const handleDelete = async (id: string) => {
    await api.deleteResumeVersion(id);
    await load();
  };

  const apiBase = process.env.NEXT_PUBLIC_API_URL || '/api';

  return (
    <div className="max-w-5xl mx-auto px-4 py-10 space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <Link href="/resume-builder" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-navy-900 mb-2">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Resume Builder
          </Link>
          <h1 className="text-2xl font-bold text-navy-950">Resume Versions &amp; Payment History</h1>
        </div>
        <Link href="/resume-builder/create" className="px-4 py-2 rounded-xl bg-primary-600 text-white text-xs font-bold">
          Create New Version
        </Link>
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Loading history...</p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
            <h2 className="font-bold text-navy-950 flex items-center gap-2">
              <FileText className="w-4 h-4 text-primary-600" /> Generated Resume Versions
            </h2>
            {versions.length === 0 ? (
              <p className="text-xs text-slate-500">No generated resume versions yet.</p>
            ) : (
              <div className="space-y-3">
                {versions.map((v) => (
                  <div key={v._id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <p className="font-bold text-navy-900">{v.versionName}</p>
                      <p className="text-slate-500">Template: {v.template}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {v.isDefault ? (
                        <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 font-bold">Default</span>
                      ) : (
                        <button
                          onClick={() => handleSetDefault(v._id)}
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-white text-slate-600"
                          title="Set as Default"
                        >
                          <Star className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <a
                        href={`${apiBase}/resume-builder/versions/${v._id}/download`}
                        target="_blank"
                        rel="noreferrer"
                        className="p-1.5 rounded-lg bg-primary-600 text-white hover:bg-primary-700"
                        title="Download PDF"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                      <button
                        onClick={() => handleDelete(v._id)}
                        className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
            <h2 className="font-bold text-navy-950">Generation &amp; Payment Requests (₹50)</h2>
            {requests.length === 0 ? (
              <p className="text-xs text-slate-500">No generation requests yet.</p>
            ) : (
              <div className="space-y-3">
                {requests.map((r) => (
                  <div key={r._id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs flex justify-between">
                    <div>
                      <p className="font-bold text-navy-900">Template: {r.template} — ₹{r.amountInr}</p>
                      <p className="text-slate-500">{new Date(r.createdAt).toLocaleString()}</p>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-white border border-slate-200 font-semibold h-fit">
                      {r.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
