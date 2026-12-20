'use client';

import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import {
  ShieldCheck,
  ShieldAlert,
  Monitor,
  Smartphone,
  Tablet,
  Laptop,
  LogOut,
  RefreshCw,
  Clock,
  Globe,
} from 'lucide-react';

interface LoginActivityItem {
  _id: string;
  browserName: string;
  browserVersion: string;
  os: string;
  deviceType: 'desktop' | 'laptop' | 'tablet' | 'mobile';
  deviceModel: string;
  ipAddress: string;
  location: string;
  loginAt: string;
  status: 'success' | 'failed' | 'blocked' | 'otp_pending';
  verificationStatus: 'not_required' | 'pending' | 'verified' | 'failed';
  isTrustedDevice: boolean;
  isSuspicious: boolean;
  authMethod: 'password' | 'google';
}

interface ActiveSessionItem {
  _id: string;
  sessionId: string;
  browserName: string;
  browserVersion: string;
  os: string;
  deviceType: 'desktop' | 'laptop' | 'tablet' | 'mobile';
  deviceModel: string;
  ipAddress: string;
  location: string;
  isTrusted: boolean;
  isCurrent: boolean;
  createdAt: string;
  lastActivityAt: string;
}

const DeviceIcon = ({ type }: { type: string }) => {
  if (type === 'mobile') return <Smartphone className="w-4 h-4 text-slate-500" />;
  if (type === 'tablet') return <Tablet className="w-4 h-4 text-slate-500" />;
  if (type === 'laptop') return <Laptop className="w-4 h-4 text-slate-500" />;
  return <Monitor className="w-4 h-4 text-slate-500" />;
};

export default function LoginSecuritySection() {
  const [history, setHistory] = useState<LoginActivityItem[]>([]);
  const [sessions, setSessions] = useState<ActiveSessionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionMsg, setActionMsg] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [histRes, sessRes] = await Promise.all([
        api.getLoginHistory(),
        api.getActiveSessions(),
      ]);
      if (histRes.success) setHistory(histRes.data?.history || []);
      if (sessRes.success) setSessions(sessRes.data?.sessions || []);
    } catch (err: any) {
      setError(err.message || 'Failed to load login activity and sessions.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleRevokeSession = async (sessionId: string) => {
    try {
      const res = await api.revokeSession(sessionId);
      if (res.success) {
        setActionMsg('Session revoked successfully.');
        await loadData();
      } else {
        setError(res.message || 'Failed to revoke session.');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to revoke session.');
    }
  };

  const handleRevokeOthers = async () => {
    try {
      const res = await api.revokeOtherSessions();
      if (res.success) {
        setActionMsg('Signed out from all other devices.');
        await loadData();
      } else {
        setError(res.message || 'Failed to sign out from other devices.');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to sign out from other devices.');
    }
  };

  return (
    <div className="space-y-6 mt-8">
      {/* Active Sessions */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Active Sessions</h2>
            <p className="text-xs text-slate-500">
              Manage devices currently signed in to your InternBridge account.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
            {sessions.length > 1 && (
              <button
                type="button"
                onClick={handleRevokeOthers}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out Other Devices
              </button>
            )}
          </div>
        </div>

        {actionMsg && (
          <div className="mb-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-700">
            {actionMsg}
          </div>
        )}
        {error && (
          <div className="mb-3 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        {loading ? (
          <p className="text-sm text-slate-500 py-4">Loading active sessions...</p>
        ) : sessions.length === 0 ? (
          <p className="text-sm text-slate-500 py-4">No active sessions found.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {sessions.map((s) => (
              <div key={s._id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="p-2 rounded-lg bg-slate-100 mt-0.5">
                    <DeviceIcon type={s.deviceType} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-slate-900">
                        {s.browserName} {s.browserVersion} on {s.os}
                      </span>
                      {s.isCurrent && (
                        <span className="px-2 py-0.5 rounded-full bg-primary-100 text-primary-700 text-[11px] font-semibold">
                          Current Session
                        </span>
                      )}
                      {s.isTrusted && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[11px] font-semibold">
                          <ShieldCheck className="w-3 h-3" /> Trusted
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-3 mt-1">
                      <span className="inline-flex items-center gap-1">
                        <Globe className="w-3 h-3" /> {s.ipAddress} ({s.location})
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" /> Last active:{' '}
                        {new Date(s.lastActivityAt).toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>
                {!s.isCurrent && (
                  <button
                    type="button"
                    onClick={() => handleRevokeSession(s.sessionId)}
                    className="self-start sm:self-center px-3 py-1.5 rounded-lg border border-red-200 text-xs font-semibold text-red-600 hover:bg-red-50"
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Login History */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <h2 className="text-lg font-bold text-slate-900 mb-1">Login History</h2>
        <p className="text-xs text-slate-500 mb-4">
          Recent sign-in attempts, device environments, and verification statuses.
        </p>

        {loading ? (
          <p className="text-sm text-slate-500 py-4">Loading login history...</p>
        ) : history.length === 0 ? (
          <p className="text-sm text-slate-500 py-4">No login activity recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3 font-semibold">Date & Time</th>
                  <th className="py-2 pr-3 font-semibold">Browser & OS</th>
                  <th className="py-2 pr-3 font-semibold">Device</th>
                  <th className="py-2 pr-3 font-semibold">IP & Location</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 font-semibold">Verification / Trust</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((item) => (
                  <tr key={item._id} className="text-slate-700">
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      {new Date(item.loginAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 pr-3">
                      {item.browserName} {item.browserVersion} / {item.os}
                    </td>
                    <td className="py-2.5 pr-3 capitalize">
                      {item.deviceType}
                      {item.deviceModel ? ` (${item.deviceModel})` : ''}
                    </td>
                    <td className="py-2.5 pr-3">
                      {item.ipAddress} · {item.location}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`px-2 py-0.5 rounded-full font-semibold ${
                          item.status === 'success'
                            ? 'bg-emerald-100 text-emerald-700'
                            : item.status === 'otp_pending'
                            ? 'bg-amber-100 text-amber-700'
                            : 'bg-red-100 text-red-700'
                        }`}
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="py-2.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="capitalize">{item.verificationStatus.replace('_', ' ')}</span>
                        {item.isTrustedDevice ? (
                          <span className="inline-flex items-center gap-0.5 text-emerald-700 font-medium">
                            <ShieldCheck className="w-3.5 h-3.5" /> Trusted
                          </span>
                        ) : item.isSuspicious ? (
                          <span className="inline-flex items-center gap-0.5 text-amber-700 font-medium">
                            <ShieldAlert className="w-3.5 h-3.5" /> New/Untrusted
                          </span>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
