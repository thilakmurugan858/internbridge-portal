'use client';

import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import {
  FileText,
  Download,
  CheckCircle2,
  Clock,
  XCircle,
  AlertTriangle,
  Building2,
  Calendar,
  IndianRupee,
  Eye,
} from 'lucide-react';

interface DemoOfferLetter {
  id: string;
  companyName: string;
  companyInitials: string;
  role: string;
  candidateName: string;
  startDate: string;
  endDate: string;
  duration: string;
  stipend: string;
  issuedDate: string;
  status: 'Pending' | 'Accepted' | 'Rejected' | 'Expired';
  isDemo: boolean;
}

const DEMO_OFFERS: DemoOfferLetter[] = [
  {
    id: 'DEMO-OFF-2026-001',
    companyName: 'Apex Digital Labs',
    companyInitials: 'AD',
    role: 'Full Stack Development Intern',
    candidateName: 'Aarav Sharma (Demo Student)',
    startDate: '01 Jun 2026',
    endDate: '31 Aug 2026',
    duration: '3 Months (12 Weeks)',
    stipend: '₹25,000 / month',
    issuedDate: '15 May 2026',
    status: 'Pending',
    isDemo: true,
  },
  {
    id: 'DEMO-OFF-2026-002',
    companyName: 'NovaCloud Systems',
    companyInitials: 'NC',
    role: 'Cloud & DevOps Intern',
    candidateName: 'Aarav Sharma (Demo Student)',
    startDate: '10 May 2026',
    endDate: '10 Aug 2026',
    duration: '3 Months (12 Weeks)',
    stipend: '₹20,000 / month',
    issuedDate: '02 May 2026',
    status: 'Accepted',
    isDemo: true,
  },
  {
    id: 'DEMO-OFF-2026-003',
    companyName: 'FinPulse Analytics',
    companyInitials: 'FP',
    role: 'AI / ML Engineering Intern',
    candidateName: 'Aarav Sharma (Demo Student)',
    startDate: '01 Apr 2026',
    endDate: '30 Jun 2026',
    duration: '3 Months (12 Weeks)',
    stipend: '₹30,000 / month',
    issuedDate: '15 Mar 2026',
    status: 'Expired',
    isDemo: true,
  },
];

export default function OfferLettersPage() {
  const { user } = useAuth();
  const [offers, setOffers] = useState<DemoOfferLetter[]>(DEMO_OFFERS);
  const [selectedOffer, setSelectedOffer] = useState<DemoOfferLetter | null>(DEMO_OFFERS[0]);

  useEffect(() => {
    if (user?.name) {
      setOffers((prev) => prev.map((o) => ({ ...o, candidateName: user.name })));
      setSelectedOffer((prev) => (prev ? { ...prev, candidateName: user.name } : null));
    }
  }, [user]);

  const handleStatusChange = (id: string, newStatus: 'Accepted' | 'Rejected') => {
    setOffers((prev) => prev.map((o) => (o.id === id ? { ...o, status: newStatus } : o)));
    if (selectedOffer?.id === id) {
      setSelectedOffer({ ...selectedOffer, status: newStatus });
    }
  };

  const handleDownloadPrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  const statusBadge = (status: DemoOfferLetter['status']) => {
    switch (status) {
      case 'Accepted':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="w-3.5 h-3.5" /> Accepted
          </span>
        );
      case 'Pending':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-700">
            <Clock className="w-3.5 h-3.5" /> Pending
          </span>
        );
      case 'Rejected':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-700">
            <XCircle className="w-3.5 h-3.5" /> Rejected
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-600">
            <AlertTriangle className="w-3.5 h-3.5" /> Expired
          </span>
        );
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-10 space-y-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary-50 text-primary-700 text-xs font-semibold mb-2">
            <FileText className="w-3.5 h-3.5" />
            Offer Letter Dashboard
          </div>
          <h1 className="text-3xl font-bold text-navy-950">Received Offer Letters</h1>
          <p className="text-sm text-slate-600">
            Preview, accept, or download your internship offer letters. Sample offers are clearly marked as DEMO.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left List */}
        <div className="lg:col-span-5 space-y-4">
          {offers.map((offer) => (
            <div
              key={offer.id}
              onClick={() => setSelectedOffer(offer)}
              className={`p-5 rounded-2xl border cursor-pointer transition bg-white ${
                selectedOffer?.id === offer.id
                  ? 'border-primary-500 ring-2 ring-primary-500/20 shadow-md'
                  : 'border-slate-200 hover:border-primary-300'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-primary-100 text-primary-700 font-bold flex items-center justify-center text-sm">
                    {offer.companyInitials}
                  </div>
                  <div>
                    <h3 className="font-bold text-navy-950 text-sm">{offer.role}</h3>
                    <p className="text-xs text-slate-500 flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5" /> {offer.companyName}
                    </p>
                  </div>
                </div>
                {statusBadge(offer.status)}
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold text-[10px]">
                  DEMO / SAMPLE
                </span>
                <span className="flex items-center gap-1 font-semibold text-primary-600">
                  <Eye className="w-3.5 h-3.5" /> Preview
                </span>
              </div>
            </div>
          ))}
        </div>

        {/* Right Preview */}
        <div className="lg:col-span-7">
          {selectedOffer ? (
            <div className="bg-white border border-slate-200 rounded-3xl p-8 shadow-sm space-y-6">
              <div className="flex items-start justify-between border-b border-slate-100 pb-6">
                <div className="space-y-1">
                  <span className="px-2.5 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                    DEMO / SAMPLE OFFER LETTER
                  </span>
                  <h2 className="text-2xl font-bold text-navy-950 pt-2">{selectedOffer.companyName}</h2>
                  <p className="text-xs text-slate-500">Reference ID: {selectedOffer.id}</p>
                </div>
                {statusBadge(selectedOffer.status)}
              </div>

              <div className="space-y-4 text-sm text-slate-700 leading-relaxed">
                <p>
                  Dear <strong>{selectedOffer.candidateName}</strong>,
                </p>
                <p>
                  We are pleased to offer you the position of <strong>{selectedOffer.role}</strong> at{' '}
                  <strong>{selectedOffer.companyName}</strong>. Below are the key terms of your internship:
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-100 text-xs">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-primary-600" />
                    <span>
                      <strong>Start Date:</strong> {selectedOffer.startDate}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-primary-600" />
                    <span>
                      <strong>End Date:</strong> {selectedOffer.endDate}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-primary-600" />
                    <span>
                      <strong>Duration:</strong> {selectedOffer.duration}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <IndianRupee className="w-4 h-4 text-primary-600" />
                    <span>
                      <strong>Stipend:</strong> {selectedOffer.stipend}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-500">Issued on: {selectedOffer.issuedDate}</p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
                <div className="flex items-center gap-2">
                  {selectedOffer.status === 'Pending' && (
                    <>
                      <button
                        onClick={() => handleStatusChange(selectedOffer.id, 'Accepted')}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition"
                      >
                        Accept Offer
                      </button>
                      <button
                        onClick={() => handleStatusChange(selectedOffer.id, 'Rejected')}
                        className="px-4 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-bold transition"
                      >
                        Decline
                      </button>
                    </>
                  )}
                </div>

                <button
                  onClick={handleDownloadPrint}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary-600 hover:bg-primary-700 text-white text-xs font-bold shadow transition"
                >
                  <Download className="w-4 h-4" />
                  Download / Print PDF
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-3xl p-12 text-center text-sm text-slate-500">
              Select an offer letter to preview its details.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
