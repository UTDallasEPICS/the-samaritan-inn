'use client';

import { useEffect, useState } from 'react';
import DecisionPanel from './DecisionPanel';
import { formatPickedDate } from '@/lib/dates';

interface Props {
  id: string;
  onClose: () => void;
  onUpdate: () => void;
}

interface ExtendedCurfewRequest {
  id: string;
  residentName: string;
  todayDate: string;
  datesNeeded: string;
  expectedReturnTime: string;
  isOngoing: boolean;
  reason: string;
  choreCoveredById: string | null;
  choreCoverageSignature: string | null;
  residentSignature: string;
  status: string;
  adminName: string | null;
  commentsNotes: string | null;
  decisionDate: string | null;
  submittedAt: string;
}

const fieldLabel = 'block text-sm font-semibold text-gray-700 mb-1';
const fieldValue =
  'text-sm text-gray-900 bg-gray-50 border border-gray-200 rounded px-3 py-2 w-full';

export default function ExtendedCurfewDetailModal({ id, onClose, onUpdate }: Props) {
  const [record, setRecord] = useState<ExtendedCurfewRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/pass/extended-curfew/${id}`)
      .then(r => {
        // A refusal (not found / not allowed) must show the error, not render as a form.
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then(data => setRecord(data))
      .catch(() => setError('Failed to load form data.'))
      .finally(() => setLoading(false));
  }, [id]);

  const handleSubmitted = () => {
    onUpdate();
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-4xl mx-4 max-h-[90vh] overflow-y-auto relative">
        <div className="flex bg-primary text-white rounded-t-lg items-stretch">
          <div className="flex-1 px-6 py-4 text-xl font-bold">Extended Curfew Request Form</div>
          <div className="hidden md:block flex-1 px-6 py-4 text-xl font-bold border-l border-white/30">
            Your Decision
          </div>
          <button
            onClick={onClose}
            className="px-5 text-2xl font-bold hover:opacity-75"
            aria-label="Close"
          >
            &times;
          </button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="animate-spin rounded-full h-10 w-10 border-4 border-secondary border-t-transparent" />
          </div>
        ) : !record || error ? (
          <div className="p-8 text-center text-red-600">
            {error ?? 'Failed to load form data.'}
          </div>
        ) : (
          <div className="flex flex-col md:flex-row md:divide-x divide-gray-200">
            <div className="flex-1 min-w-0 p-4 md:p-6 space-y-4">
              <div>
                <div className={fieldLabel}>Resident Name</div>
                <div className={fieldValue}>{record.residentName}</div>
              </div>
              <div>
                <div className={fieldLabel}>Date Submitted</div>
                <div className={fieldValue}>
                  {new Date(record.submittedAt).toLocaleDateString()}
                </div>
              </div>
              <div>
                <div className={fieldLabel}>Today&apos;s Date (on form)</div>
                <div className={fieldValue}>
                  {formatPickedDate(record.todayDate)}
                </div>
              </div>
              <div>
                <div className={fieldLabel}>Date(s) Needed for Extended Curfew</div>
                <div className={fieldValue}>{record.datesNeeded}</div>
              </div>
              <div>
                <div className={fieldLabel}>Expected Time of Return</div>
                <div className={fieldValue}>{record.expectedReturnTime}</div>
              </div>
              <div>
                <div className={fieldLabel}>On-going Need?</div>
                <div className={fieldValue}>{record.isOngoing ? 'Yes' : 'No'}</div>
              </div>
              <div>
                <div className={fieldLabel}>Reason for Request</div>
                <div className={`${fieldValue} whitespace-pre-wrap min-h-[80px]`}>
                  {record.reason}
                </div>
              </div>
              {record.choreCoverageSignature && (
                <div>
                  <div className={fieldLabel}>Chore Coverage Signature</div>
                  <div className={fieldValue}>{record.choreCoverageSignature}</div>
                </div>
              )}
              <div>
                <div className={fieldLabel}>Resident Signature</div>
                <div className={fieldValue}>{record.residentSignature}</div>
              </div>
            </div>

            <div className="flex-1 min-w-0 flex flex-col border-t border-gray-200 md:border-t-0">
              <h3 className="md:hidden px-4 pt-4 text-lg font-bold text-primary">Your Decision</h3>
              <DecisionPanel
                formId={record.id}
                formType="extended-curfew"
                currentStatus={record.status}
                initialComments={record.commentsNotes}
                onSubmitted={handleSubmitted}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
