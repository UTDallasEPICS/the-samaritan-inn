'use client';

import { useCallback, useEffect, useState } from 'react';
import DecisionPanel from './DecisionPanel';
import { formatPickedDate } from '@/lib/dates';

interface Props {
  id: string;
  onClose: () => void;
  onUpdate: () => void;
}

interface WorkScheduleDay {
  id: string;
  dayOfWeek: string;
  date: string | null;
  startTime: string | null;
  endTime: string | null;
}

interface WorkSchedule {
  id: string;
  residentName: string;
  room: string;
  employmentStatus: string;
  employerName: string | null;
  employerLocation: string | null;
  weekOf: string;
  transportation: string;
  estimatedTravelTime: string;
  residentSignature: string;
  signatureDate: string;
  status: string;
  adminName: string | null;
  commentsNotes: string | null;
  decisionDate: string | null;
  submittedAt: string;
  days: WorkScheduleDay[];
  residentSalesforceLinked: boolean;
  assignedCaseworker: AssignedCaseworker | 'missing' | null;
}

interface AssignedCaseworker {
  id: string;
  name: string;
}

interface CaseworkerOption {
  id: string;
  name: string;
}

const fieldLabel = 'block text-sm font-semibold text-gray-700 mb-1';
const fieldValue =
  'text-sm text-gray-900 bg-gray-50 border border-gray-200 rounded px-3 py-2 w-full';

const DAY_ORDER = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

export default function WorkScheduleDetailModal({ id, onClose, onUpdate }: Props) {
  const [record, setRecord] = useState<WorkSchedule | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRecord = useCallback(
    () =>
      fetch(`/api/pass/work-schedule/${id}`)
        .then(r => {
          // A refusal (not found / not allowed) must show the error, not render as a form.
          if (!r.ok) throw new Error();
          return r.json();
        })
        .then(data => setRecord(data))
        .catch(() => setError('Failed to load form data.'))
        .finally(() => setLoading(false)),
    [id]
  );

  useEffect(() => {
    loadRecord();
  }, [loadRecord]);

  const [caseworkers, setCaseworkers] = useState<CaseworkerOption[]>([]);
  const [selectedCaseworkerId, setSelectedCaseworkerId] = useState('');
  const [reassigning, setReassigning] = useState(false);
  const [reassignError, setReassignError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/users/caseworkers')
      .then(r => (r.ok ? r.json() : []))
      .then(setCaseworkers)
      .catch(() => setCaseworkers([]));
  }, []);

  useEffect(() => {
    const current = record?.assignedCaseworker;
    setSelectedCaseworkerId(current && current !== 'missing' ? current.id : '');
  }, [record?.assignedCaseworker]);

  const handleReassign = async () => {
    if (!selectedCaseworkerId) {
      setReassignError('Choose a caseworker.');
      return;
    }
    setReassigning(true);
    setReassignError(null);
    try {
      const res = await fetch(`/api/pass/work-schedule/${id}/assign`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignedCaseworkerId: selectedCaseworkerId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to reassign caseworker.');
      setRecord(prev => (prev ? { ...prev, assignedCaseworker: data.assignedCaseworker } : prev));
      onUpdate();
    } catch (err) {
      setReassignError(err instanceof Error ? err.message : 'Failed to reassign caseworker.');
    } finally {
      setReassigning(false);
    }
  };

  const handleSubmitted = () => {
    onUpdate();
    onClose();
  };

  const assigned = record?.assignedCaseworker;
  const assignedChanged =
    selectedCaseworkerId !== (assigned && assigned !== 'missing' ? assigned.id : '');

  const sortedDays = record
    ? [...record.days].sort(
        (a, b) => DAY_ORDER.indexOf(a.dayOfWeek) - DAY_ORDER.indexOf(b.dayOfWeek)
      )
    : [];

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-4xl mx-4 max-h-[90vh] overflow-y-auto relative">
        <div className="flex bg-primary text-white rounded-t-lg items-stretch">
          <div className="flex-1 px-6 py-4 text-xl font-bold">Work Schedule Form</div>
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
                <div className={`${fieldValue} flex items-center justify-between gap-2`}>
                  <span>{record.residentName}</span>
                  {!record.residentSalesforceLinked && (
                    <span
                      className="shrink-0 rounded-full bg-gray-200 px-2 py-0.5 text-xs font-semibold text-gray-700"
                      title="Not linked to Salesforce yet. An admin can add the Contact ID on Manage Users."
                    >
                      Not linked
                    </span>
                  )}
                </div>
              </div>
              <div>
                <div className={fieldLabel}>Room</div>
                <div className={fieldValue}>{record.room || '—'}</div>
              </div>
              <div>
                <div className={fieldLabel}>Date Submitted</div>
                <div className={fieldValue}>
                  {new Date(record.submittedAt).toLocaleDateString()}
                </div>
              </div>
              <div>
                <div className={fieldLabel}>Week Of</div>
                <div className={fieldValue}>
                  {formatPickedDate(record.weekOf)}
                </div>
              </div>
              <div>
                <div className={fieldLabel}>Employment Status</div>
                <div className={fieldValue}>{record.employmentStatus}</div>
              </div>
              {record.employerName && (
                <div>
                  <div className={fieldLabel}>Employer Name</div>
                  <div className={fieldValue}>{record.employerName}</div>
                </div>
              )}
              {record.employerLocation && (
                <div>
                  <div className={fieldLabel}>Employer Location</div>
                  <div className={fieldValue}>{record.employerLocation}</div>
                </div>
              )}
              <div>
                <div className={fieldLabel}>Transportation</div>
                <div className={fieldValue}>{record.transportation}</div>
              </div>
              <div>
                <div className={fieldLabel}>Estimated Travel Time</div>
                <div className={fieldValue}>{record.estimatedTravelTime}</div>
              </div>
              {sortedDays.length > 0 && (
                <div>
                  <div className={fieldLabel}>Weekly Schedule</div>
                  <table className="w-full text-sm border border-gray-200 rounded overflow-hidden">
                    <thead className="bg-gray-100">
                      <tr>
                        <th className="px-3 py-2 text-left text-gray-600">Day</th>
                        <th className="px-3 py-2 text-left text-gray-600">Start</th>
                        <th className="px-3 py-2 text-left text-gray-600">End</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {sortedDays.map(d => (
                        <tr key={d.id}>
                          <td className="px-3 py-2 text-gray-700">{d.dayOfWeek}</td>
                          <td className="px-3 py-2 text-gray-700">
                            {d.startTime ?? 'Off'}
                          </td>
                          <td className="px-3 py-2 text-gray-700">
                            {d.endTime ?? 'Off'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div>
                <div className={fieldLabel}>Resident Signature</div>
                <div className={fieldValue}>{record.residentSignature}</div>
              </div>
            </div>

            <div className="flex-1 min-w-0 flex flex-col border-t border-gray-200 md:border-t-0">
              <h3 className="md:hidden px-4 pt-4 text-lg font-bold text-primary">Your Decision</h3>
              <div className="px-4 pt-4 md:px-6 md:pt-6">
                <label htmlFor="assigned-caseworker" className={fieldLabel}>
                  Assigned Caseworker
                </label>
                {assigned === 'missing' && (
                  <p className="mb-2 text-sm rounded border border-yellow-400 bg-yellow-50 px-3 py-2 text-yellow-800">
                    The assigned caseworker was removed or is no longer staff. Choose a new one.
                  </p>
                )}
                {assigned === null && (
                  <p className="mb-2 text-sm rounded border border-yellow-400 bg-yellow-50 px-3 py-2 text-yellow-800">
                    No caseworker is assigned. Choose one.
                  </p>
                )}
                <div className="flex gap-2">
                  <select
                    id="assigned-caseworker"
                    value={selectedCaseworkerId}
                    onChange={e => setSelectedCaseworkerId(e.target.value)}
                    disabled={reassigning}
                    className="flex-1 border border-gray-300 rounded px-3 py-2 text-sm text-gray-900 disabled:opacity-50"
                  >
                    <option value="">Select a caseworker…</option>
                    {caseworkers.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleReassign}
                    disabled={reassigning || !selectedCaseworkerId || !assignedChanged}
                    className="bg-secondary text-white text-sm font-semibold px-4 rounded hover:opacity-90 disabled:opacity-50"
                  >
                    {reassigning ? 'Saving…' : 'Reassign'}
                  </button>
                </div>
                {reassignError && <p className="mt-1 text-sm text-red-600">{reassignError}</p>}
              </div>

              <DecisionPanel
                formId={record.id}
                formType="work-schedule"
                currentStatus={record.status}
                initialComments={record.commentsNotes}
                onSubmitted={handleSubmitted}
                onSavedWithWarning={() => {
                  onUpdate();
                  loadRecord();
                }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
