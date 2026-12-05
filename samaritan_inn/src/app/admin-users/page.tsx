'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Navigation from '@/components/Navigation';
import { can, ROLES, ROLE_LABELS, type Role } from '@/lib/permissions';

interface ManagedUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  emailVerified: string | null; // set the first time they create/reset a password from an emailed link
  salesforceContactId: string | null;
}

// Residents only: resolve and link a Salesforce Contact by Client ID or account email.
function SalesforceContactCell({
  user,
  onSaved,
}: {
  user: ManagedUser;
  onSaved: (contactId: string | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [input, setInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lookup = async (request: { clientId: string } | { lookupByEmail: true } | { unlink: true }) => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/users/${user.id}/salesforce`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? 'Failed to save.');
      onSaved(data.salesforceContactId ?? null);
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save.');
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <div className="space-y-1">
        {user.salesforceContactId && (
          <p className="text-xs text-gray-600">
            Current Contact ID: <span className="font-mono">{user.salesforceContactId}</span>
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <label htmlFor={`salesforce-client-id-${user.id}`} className="sr-only">
            Salesforce Client ID
          </label>
          <input
            id={`salesforce-client-id-${user.id}`}
            type="text"
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="Resident-XXXXXXX"
            aria-label={`Salesforce Client ID for ${user.name}`}
            autoFocus
            className="w-52 border border-gray-300 rounded px-2 py-1 text-gray-700"
          />
          <button
            type="button"
            onClick={() => lookup({ clientId: input.trim() })}
            disabled={saving || !input.trim()}
            className="text-secondary font-semibold hover:underline disabled:opacity-50"
          >
            {saving ? 'Looking up…' : 'Find & link'}
          </button>
          <button
            type="button"
            onClick={() => lookup({ lookupByEmail: true })}
            disabled={saving}
            className="text-secondary font-semibold hover:underline disabled:opacity-50"
          >
            Try account email
          </button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            disabled={saving}
            className="text-gray-500 hover:underline"
          >
            Cancel
          </button>
        </div>
        <p className="text-xs text-gray-500">
          Enter the resident&apos;s Salesforce Client ID, not the Contact ID.
        </p>
        {user.salesforceContactId && (
          <button
            type="button"
            onClick={() => lookup({ unlink: true })}
            disabled={saving}
            className="text-xs text-gray-500 hover:underline disabled:opacity-50"
          >
            Unlink Contact
          </button>
        )}
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      {user.salesforceContactId ? (
        <span className="font-mono text-gray-700">{user.salesforceContactId}</span>
      ) : (
        <span className="rounded-full bg-gray-200 px-2 py-0.5 text-xs font-semibold text-gray-700">
          Not linked
        </span>
      )}
      <button
        type="button"
        onClick={() => {
          setInput('');
          setError(null);
          setEditing(true);
        }}
        className="text-secondary font-semibold hover:underline"
      >
        {user.salesforceContactId ? 'Edit' : 'Link'}
      </button>
    </div>
  );
}

export default function AdminUsersPage() {
  const { data: session, status } = useSession();
  const router = useRouter();

  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const canManageUsers = can(session?.user?.role, 'MANAGE_USERS');

  useEffect(() => {
    if (status !== 'authenticated' || !canManageUsers) return;

    const getJson = (url: string) =>
      fetch(url).then(res => {
        if (!res.ok) throw new Error();
        return res.json();
      });

    // The user list and each user's email-confirmed date come from separate endpoints.
    Promise.all([getJson('/api/users'), getJson('/api/admin-users/email-status')])
      .then(([list, confirmed]: [Omit<ManagedUser, 'emailVerified'>[], Record<string, string | null>]) =>
        setUsers(list.map(u => ({ ...u, emailVerified: confirmed[u.id] ?? null })))
      )
      .catch(() => setError('Failed to load users'))
      .finally(() => setLoading(false));
  }, [status, canManageUsers]);

  if (status === 'loading') return null;
  if (status === 'unauthenticated') {
    router.replace('/auth/login');
    return null;
  }
  if (!canManageUsers) {
    router.replace('/user-pass-form');
    return null;
  }

  const handleRoleChange = async (userId: string, newRole: Role) => {
    setSavingId(userId);
    setError(null);
    const previous = users;
    setUsers(prev => prev.map(u => (u.id === userId ? { ...u, role: newRole } : u)));

    try {
      const res = await fetch(`/api/users/${userId}/role`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: newRole }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(typeof body?.error === 'string' ? body.error : undefined);
      }
    } catch (err) {
      setUsers(previous);
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'Failed to update role. Please try again.'
      );
    } finally {
      setSavingId(null);
    }
  };

  const resendSetupEmail = async (user: ManagedUser) => {
    setSendingId(user.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin-users/${user.id}/setup-email`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      if (data.emailSent) {
        setNotice(`Setup email sent to ${user.email}. The new link works for 72 hours; earlier links no longer work.`);
      } else {
        setError(`Couldn't send email to ${user.email}. Check the email settings, or give them their temporary password.`);
      }
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Failed to send setup email.');
    } finally {
      setSendingId(null);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Navigation />

      <div className="flex-grow bg-gray-100 p-4 flex flex-col items-center">
        <div className="w-full max-w-4xl pt-4">
          <h1 className="text-4xl md:text-5xl font-bold text-primary mb-6 text-center">
            Manage Users
          </h1>

          <div className="mb-4 flex justify-end">
            <Link
              href="/admin-users/create"
              className="rounded bg-[#5cc26b] px-4 py-2 text-white hover:opacity-90"
            >
              Add resident
            </Link>
          </div>

          {error && (
            <div className="mb-4 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}
          {notice && (
            <div role="status" className="mb-4 rounded-md border border-green-300 bg-green-50 px-4 py-3 text-sm text-green-900">
              {notice}
            </div>
          )}

          <div className="bg-white rounded-md shadow overflow-hidden">
            {loading ? (
              <p className="text-sm text-gray-400 py-6 text-center">Loading users…</p>
            ) : users.length === 0 ? (
              <p className="text-sm text-gray-400 py-6 text-center">No users found.</p>
            ) : (
              <table className="w-full text-sm border-collapse">
                <thead className="bg-gray-100">
                  <tr className="text-left border-b border-gray-200 text-gray-700">
                    <th className="py-3 px-4">Name</th>
                    <th className="py-3 px-4">Email</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Email confirmed</th>
                    <th className="py-3 px-4">Salesforce Contact</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map(u => {
                    // Admins can't change their own role (the API refuses too).
                    const isSelf = u.id === session?.user?.id;
                    return (
                      <tr key={u.id} className="border-b border-gray-100 hover:bg-gray-50">
                        <td className="py-3 px-4 text-gray-700">
                          {u.name}
                          {isSelf && <span className="ml-2 text-xs text-gray-400">(you)</span>}
                        </td>
                        <td className="py-3 px-4 text-gray-700">{u.email}</td>
                        <td className="py-3 px-4">
                          <select
                            value={u.role}
                            disabled={isSelf || savingId === u.id}
                            title={isSelf ? "You can't change your own role" : undefined}
                            onChange={e => handleRoleChange(u.id, e.target.value as Role)}
                            className="border border-gray-300 rounded px-2 py-1 text-gray-700 disabled:opacity-50"
                          >
                            {ROLES.map(role => (
                              <option key={role} value={role}>
                                {ROLE_LABELS[role]}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 px-4">
                          {u.emailVerified ? (
                            <span className="text-green-800">
                              Yes, {new Date(u.emailVerified).toLocaleDateString()}
                            </span>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-gray-600">Not yet</span>
                              <button
                                onClick={() => resendSetupEmail(u)}
                                disabled={sendingId === u.id}
                                className="rounded border border-gray-400 px-2 py-1 text-xs font-medium text-gray-900 hover:bg-gray-50 disabled:opacity-50"
                              >
                                {sendingId === u.id ? 'Sending…' : 'Resend setup email'}
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          {u.role === 'resident' ? (
                            <SalesforceContactCell
                              user={u}
                              onSaved={contactId =>
                                setUsers(prev =>
                                  prev.map(x => (x.id === u.id ? { ...x, salesforceContactId: contactId } : x))
                                )
                              }
                            />
                          ) : (
                            <span className="text-gray-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
