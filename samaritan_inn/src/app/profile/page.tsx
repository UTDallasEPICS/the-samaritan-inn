'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useSession, signOut } from 'next-auth/react';
import Link from 'next/link';
import Navigation from '@/components/Navigation';
import { MAX_NAME_LENGTH, normalizeName } from '@/lib/names';
import { isStaffRole, normalizeSalesforceEmail } from '@/lib/salesforce-links';

type SalesforceCheck = { level: 'ok' | 'warning'; message: string } | null;

// Staff only: the Salesforce username used to send approved work schedules as them.
function SalesforceEmailSection({ loginEmail }: { loginEmail: string }) {
  const [current, setCurrent] = useState<string | null | undefined>(undefined); // undefined = loading
  const [editing, setEditing] = useState(false);
  const [input, setInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<SalesforceCheck>(null);

  useEffect(() => {
    fetch('/api/users/me')
      .then(res => (res.ok ? res.json() : Promise.reject()))
      .then(data => setCurrent(data.salesforceEmail ?? null))
      .catch(() => {
        setCurrent(null);
        setError('Could not load your Salesforce email.');
      });
  }, []);

  const startEditing = () => {
    setInput(current ?? '');
    setError(null);
    setCheck(null);
    setEditing(true);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const email = normalizeSalesforceEmail(input);
    if (!email.ok) {
      setError(email.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/users/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ salesforceEmail: email.value }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? 'Could not save your Salesforce email.');
      setCurrent(data.salesforceEmail ?? null);
      setCheck(data.salesforceCheck ?? null);
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your Salesforce email.');
    } finally {
      setSaving(false);
    }
  };

  if (current === undefined) return null;

  return (
    <div className="rounded-md bg-gray-50 p-4 text-sm text-gray-700 space-y-2">
      <h2 className="text-lg font-medium text-gray-900">Salesforce</h2>
      {!current && !editing && (
        <div className="bg-yellow-100 border border-yellow-400 text-yellow-800 px-3 py-2 rounded">
          Approved work schedules are sent to Salesforce using your login email ({loginEmail}). If
          your Salesforce username is different, add it here.
        </div>
      )}
      {editing ? (
        <form onSubmit={save} className="space-y-2">
          <label htmlFor="salesforce-email" className="font-bold">Salesforce email:</label>
          <input
            id="salesforce-email"
            type="email"
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="you@org.com"
            autoFocus
            className="w-full border border-gray-300 rounded px-3 py-1.5 text-sm text-gray-900"
          />
          <p className="text-xs text-gray-500">
            Use your Salesforce login username. Leave blank to go back to your login email.
          </p>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="bg-[#29abe2] text-white px-3 py-1 rounded hover:bg-blue-600 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              disabled={saving}
              className="border border-gray-300 px-3 py-1 rounded hover:bg-gray-100"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <span><strong>Salesforce email:</strong> {current ?? `Using login email`}</span>
          <button
            type="button"
            onClick={startEditing}
            className="text-secondary font-semibold hover:underline"
          >
            {current ? 'Edit' : 'Add'}
          </button>
        </div>
      )}
      {error && <p className="text-red-600">{error}</p>}
      {check && !editing && (
        <p className={check.level === 'ok' ? 'text-green-700' : 'text-yellow-800'}>{check.message}</p>
      )}
    </div>
  );
}

export default function Profile() {
  const { data: session, status, update } = useSession();
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameSaved, setNameSaved] = useState(false);

  const startEditingName = () => {
    setNameInput(session?.user?.name ?? '');
    setNameError(null);
    setNameSaved(false);
    setEditingName(true);
  };

  const saveName = async (e: FormEvent) => {
    e.preventDefault();
    const name = normalizeName(nameInput);
    if (!name) {
      setNameError(`Please enter a name (${MAX_NAME_LENGTH} characters or fewer).`);
      return;
    }

    setSavingName(true);
    setNameError(null);
    try {
      const res = await fetch('/api/users/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error ?? 'Could not save your name.');
      }
      // Refresh the session so greetings and the navbar pick up the new name right away.
      await update();
      setEditingName(false);
      setNameSaved(true);
    } catch (err) {
      setNameError(err instanceof Error ? err.message : 'Could not save your name.');
    } finally {
      setSavingName(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Navigation />
      
      <div className="flex-grow flex items-center justify-center bg-gray-100 p-4">
        <div className="w-full max-w-md p-6 bg-white shadow-md rounded-md">
          <h1 className="text-2xl font-bold mb-6 text-center text-black">Profile</h1>
          
          <div className="space-y-4">
            {status === 'loading' ? (
              <div className="text-center text-gray-500">Loading...</div>
            ) : status === 'authenticated' ? (
              <>
                <div className="bg-green-100 border border-green-400 text-green-700 px-4 py-3 rounded relative">
                  <strong className="font-bold">Authenticated! </strong>
                  <p className="block sm:inline"> You are logged in!</p>
                </div>
                
                <div className="rounded-md bg-gray-50 p-4">
                  <h2 className="text-lg font-medium text-gray-900 mb-2">User Details</h2>
                  <ul className="space-y-2 text-sm text-gray-700">
                    <li>
                      {editingName ? (
                        <form onSubmit={saveName} className="space-y-2">
                          <label htmlFor="profile-name" className="font-bold">Name:</label>
                          <input
                            id="profile-name"
                            type="text"
                            value={nameInput}
                            onChange={e => setNameInput(e.target.value)}
                            maxLength={MAX_NAME_LENGTH}
                            autoFocus
                            className="w-full border border-gray-300 rounded px-3 py-1.5 text-sm text-gray-900"
                          />
                          <div className="flex gap-2">
                            <button
                              type="submit"
                              disabled={savingName}
                              className="bg-[#29abe2] text-white px-3 py-1 rounded hover:bg-blue-600 disabled:opacity-50"
                            >
                              {savingName ? 'Saving…' : 'Save'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingName(false)}
                              disabled={savingName}
                              className="border border-gray-300 px-3 py-1 rounded hover:bg-gray-100"
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <span><strong>Name:</strong> {session.user.name}</span>
                          <button
                            type="button"
                            onClick={startEditingName}
                            className="text-secondary font-semibold hover:underline"
                          >
                            Edit
                          </button>
                        </div>
                      )}
                      {nameError && <p className="mt-1 text-red-600">{nameError}</p>}
                      {nameSaved && !editingName && <p className="mt-1 text-green-700">Name updated.</p>}
                    </li>
                    <li><strong>Email:</strong> {session.user.email}</li>
                    <li><strong>Role:</strong> {session.user.role}</li>
                    <li><strong>User ID:</strong> {session.user.id}</li>
                  </ul>
                </div>

                {isStaffRole(session.user.role) && (
                  <SalesforceEmailSection loginEmail={session.user.email ?? ''} />
                )}

                <div className="flex justify-between">
                  <Link 
                    href="/"
                    className="bg-blue-500 text-white px-4 py-2 rounded hover:bg-blue-600"
                  >
                    Home
                  </Link>
                  <button
                    onClick={() => signOut({ callbackUrl: '/auth/login' })}
                    className="bg-red-500 text-white px-4 py-2 rounded hover:bg-red-600"
                  >
                    Logout
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="bg-yellow-100 border border-yellow-400 text-yellow-700 px-4 py-3 rounded relative">
                  <strong className="font-bold">Not Authenticated. </strong>
                  <p className="block sm:inline">You are not logged in.</p>
                </div>
                
                <div className="flex justify-between">
                  <Link 
                    href="/auth/login"
                    className="bg-[#29abe2] text-white px-4 py-2 rounded hover:bg-blue-600"
                  >
                    Login
                  </Link>
                  <Link 
                    href="/auth/signup"
                    className="bg-green-500 text-white px-4 py-2 rounded hover:bg-green-600"
                  >
                    Sign Up
                  </Link>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}