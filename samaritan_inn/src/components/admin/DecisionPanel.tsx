'use client';

import { useState } from 'react';
import { useSession } from 'next-auth/react';
import { MAX_SALESFORCE_APPROVAL_COMMENTS_LENGTH } from '@/lib/work-schedule-validation';

export type FormApiKey = 'pass-request' | 'extended-curfew' | 'work-schedule';

interface DecisionPanelProps {
  formId: string;
  formType: FormApiKey;
  currentStatus: string;
  initialComments?: string | null;
  onSubmitted: () => void;
  /** Decision was saved but a follow-up step (Salesforce sync) didn't finish; refresh lists, keep the popup open. */
  onSavedWithWarning?: () => void;
}

const fieldLabel = 'block text-sm font-semibold text-gray-700 mb-1';
const fieldValue =
  'text-sm text-gray-900 bg-gray-50 border border-gray-200 rounded px-3 py-2 w-full';

export default function DecisionPanel({
  formId,
  formType,
  currentStatus,
  initialComments,
  onSubmitted,
  onSavedWithWarning,
}: DecisionPanelProps) {
  const { data: session } = useSession();
  // Tracks a decision saved in this popup even if the parent hasn't reloaded yet.
  const [savedStatus, setSavedStatus] = useState(currentStatus);
  const isLocked = savedStatus !== 'PENDING';
  const canRetrySalesforceSync = formType === 'work-schedule' && savedStatus === 'APPROVED';
  const [decision, setDecision] = useState<'APPROVED' | 'DENIED' | ''>(
    isLocked ? (currentStatus as 'APPROVED' | 'DENIED') : ''
  );
  const [comments, setComments] = useState(initialComments ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (!decision) {
      setError('Please select a decision.');
      return;
    }
    if (
      formType === 'work-schedule' &&
      decision === 'APPROVED' &&
      comments.trim().length > MAX_SALESFORCE_APPROVAL_COMMENTS_LENGTH
    ) {
      setError(
        `Comments must be ${MAX_SALESFORCE_APPROVAL_COMMENTS_LENGTH} characters or fewer for Salesforce. Shorten the comment and submit the approval again.`
      );
      return;
    }
    setSubmitting(true);
    setError(null);
    setWarning(null);
    try {
      const res = await fetch(`/api/pass/${formType}/${formId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: decision,
          commentsNotes: comments,
          adminName: session?.user?.name ?? null,
        }),
      });
      const responseBody = await res.json().catch(() => ({}));
      if (!res.ok && responseBody.saved) {
        // Decision is stored; only the Salesforce sync didn't happen.
        setSavedStatus(decision);
        setWarning(responseBody.error);
        onSavedWithWarning?.();
        return;
      }
      if (!res.ok) {
        throw new Error(responseBody.detail || responseBody.error || 'Update failed');
      }
      onSubmitted();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Failed to save decision. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex-1 p-4 md:p-6 space-y-4 flex flex-col">
      <div>
        <div className={fieldLabel}>Current Status</div>
        <div className={fieldValue}>{currentStatus}</div>
      </div>

      <div>
        <div className={fieldLabel}>Decision</div>
        <div className="flex gap-4 mt-1">
          {(['APPROVED', 'DENIED'] as const).map(opt => (
            <label
              key={opt}
              className={`flex items-center gap-2 text-sm font-medium text-gray-700 ${
                isLocked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
              }`}
            >
              <input
                type="radio"
                name="decision"
                value={opt}
                checked={decision === opt}
                onChange={() => setDecision(opt)}
                disabled={isLocked}
                className="accent-primary"
              />
              {opt.charAt(0) + opt.slice(1).toLowerCase()}
            </label>
          ))}
        </div>
      </div>

      <div className="flex-1">
        <label className={fieldLabel}>Reason for Decision (Message to Resident)</label>
        <textarea
          value={comments}
          onChange={e => setComments(e.target.value)}
          rows={6}
          disabled={isLocked && !canRetrySalesforceSync}
          className="w-full border border-gray-300 rounded px-3 py-2 text-sm text-black placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-secondary disabled:bg-gray-50"
          placeholder="Optional notes or reason for your decision..."
        />
        {formType === 'work-schedule' && (
          <p className="mt-1 text-xs text-gray-500">
            {comments.trim().length}/{MAX_SALESFORCE_APPROVAL_COMMENTS_LENGTH} characters for an
            approved work schedule.
          </p>
        )}
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {warning && (
        <p className="text-sm rounded border border-yellow-400 bg-yellow-50 px-3 py-2 text-yellow-800">
          {warning}
        </p>
      )}

      {(!isLocked || canRetrySalesforceSync) && (
        <button
          onClick={handleSubmit}
          disabled={submitting}
          className="w-full bg-primary text-white font-semibold py-2 rounded hover:opacity-90 disabled:opacity-50 transition"
        >
          {submitting
            ? 'Saving…'
            : canRetrySalesforceSync
              ? 'Retry Salesforce Sync'
              : 'Submit Decision'}
        </button>
      )}
    </div>
  );
}
