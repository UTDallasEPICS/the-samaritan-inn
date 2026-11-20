'use client';

// TEMPORARY TEST PAGE for creating Salesforce shift Events from work schedules.
// Delete the whole src/app/test-work-schedule-sync/ folder when testing is done.
// Open at /test-work-schedule-sync while signed in as an admin (dev only).

import { useCallback, useEffect, useState } from 'react';
import Navigation from '@/components/Navigation';

const API = '/test-work-schedule-sync/api';
const DAY_ORDER = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const TZ = 'America/Chicago';

type Day = { dayOfWeek: string; startTime: string | null; endTime: string | null };
type SavedEvent = { id: string; dateKey: string; startTime: string; endTime: string; contactId: string; salesforceEventId: string };
type Schedule = {
  id: string;
  weekOf: string;
  employerName: string | null;
  days: Day[];
  weekDays: { dayCode: string; dateKey: string }[]; // starts on "Week of"
  user: { id: string; name: string; email: string };
  savedEvents: SavedEvent[];
};
type SalesforceEvent = { Id: string; Subject: string; StartDateTime: string; EndDateTime: string };

const toCentralDate = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ });
const toCentralHHMM = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ });
const to12h = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
};

// Mon–Sun grid: the app's approved hours next to the Events read from Salesforce.
function WeekCalendar({ schedule, events }: { schedule: Schedule; events: SalesforceEvent[] }) {
  return (
    <div className="space-y-1">
      <div className="text-gray-500">
        Read from Salesforce (Central time). <span className="text-green-700">Green</span> = matches the app,{' '}
        <span className="text-red-700">red</span> = missing, extra or different.
      </div>
      <div className="grid grid-cols-7 gap-1">
        {schedule.weekDays.map(({ dayCode, dateKey }) => {
          const day = schedule.days.find((d) => d.dayOfWeek === dayCode);
          const app = day?.startTime && day?.endTime ? { start: day.startTime, end: day.endTime } : null;
          const sf = events.filter((e) => toCentralDate(e.StartDateTime) === dateKey);
          const matches = app
            ? sf.length === 1 && toCentralHHMM(sf[0].StartDateTime) === app.start && toCentralHHMM(sf[0].EndDateTime) === app.end
            : sf.length === 0;
          return (
            <div
              key={dateKey}
              className={`rounded border p-2 text-xs ${matches ? 'border-green-300 bg-green-50' : 'border-red-300 bg-red-50'}`}
            >
              <div className="font-semibold">
                {dayCode} <span className="font-normal text-gray-500">{dateKey.slice(5)}</span>
              </div>
              <div className="mt-1 text-gray-500">App</div>
              <div>{app ? `${to12h(app.start)} – ${to12h(app.end)}` : 'off'}</div>
              <div className="mt-1 text-gray-500">Salesforce</div>
              {sf.length ? (
                sf.map((e) => (
                  <div key={e.Id} title={`${e.Subject} (${e.Id})`}>
                    {to12h(toCentralHHMM(e.StartDateTime))} – {to12h(toCentralHHMM(e.EndDateTime))}
                  </div>
                ))
              ) : (
                <div className="italic">none</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function TestWorkScheduleSyncPage() {
  const [host, setHost] = useState<string | null>(null);
  const [schedules, setSchedules] = useState<Schedule[] | null>(null);
  const [contactIds, setContactIds] = useState<Record<string, string>>({});
  const [readBack, setReadBack] = useState<Record<string, SalesforceEvent[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<unknown>(null);

  const load = useCallback(async () => {
    setError(null);
    const res = await fetch(API);
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Failed to load');
      return;
    }
    setHost(data.salesforceHost);
    setSchedules(data.schedules);
    // Prefill each Contact id with the one its saved Events use, else the test Contact.
    setContactIds((prev) => {
      const next = { ...prev };
      for (const s of data.schedules as Schedule[]) {
        if (!next[s.id]) next[s.id] = s.savedEvents[0]?.contactId ?? data.testContactId ?? '';
      }
      return next;
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function post(label: string, body: Record<string, unknown>) {
    setBusy(label);
    setError(null);
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Request failed');
      setResult(data);
      await load();
      return data;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function read(schedule: Schedule) {
    const data = await post(`read-${schedule.id}`, {
      action: 'read',
      scheduleId: schedule.id,
      contactId: contactIds[schedule.id] ?? '',
    });
    if (data?.events) setReadBack((prev) => ({ ...prev, [schedule.id]: data.events }));
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Navigation />
      <main className="max-w-6xl mx-auto px-4 py-8 space-y-6">
        <div className="rounded-lg border border-yellow-400 bg-yellow-50 p-4 text-sm text-yellow-900">
          <strong>Temporary test page.</strong> Delete <code>src/app/test-work-schedule-sync/</code> when done.
          &quot;Create / update Events&quot; and &quot;Delete&quot; write to <strong>{host ?? 'the Salesforce org in .env'}</strong>.
        </div>

        <section className="rounded-lg bg-white p-4 shadow-sm space-y-2">
          <h1 className="text-2xl font-bold text-primary">Work schedule → Salesforce Events (test)</h1>
          <p className="text-sm text-gray-700">
            Each approved schedule becomes one Event per workday, linked to the resident&apos;s Salesforce{' '}
            <strong>Contact</strong> (WhoId). Enter the resident&apos;s Contact id (starts with 003), preview, then create.
          </p>
          <button onClick={load} disabled={!!busy} className="rounded border px-4 py-2 text-sm disabled:opacity-50">
            Refresh
          </button>
          {error && <p className="text-sm text-red-600">{error}</p>}
        </section>

        {result !== null && (
          <section className="rounded-lg bg-white p-4 shadow-sm">
            <h2 className="font-semibold mb-2">Last result</h2>
            <pre className="max-h-96 overflow-auto rounded bg-gray-900 p-3 text-xs text-green-200">
              {JSON.stringify(result, null, 2)}
            </pre>
          </section>
        )}

        <section className="rounded-lg bg-white p-4 shadow-sm">
          <h2 className="font-semibold mb-3">Approved work schedules</h2>
          <div className="space-y-4">
            {schedules?.map((s) => {
              const contactId = contactIds[s.id] ?? '';
              const days = [...s.days].sort((a, b) => DAY_ORDER.indexOf(a.dayOfWeek) - DAY_ORDER.indexOf(b.dayOfWeek));
              return (
                <div key={s.id} className="rounded border p-3 text-sm space-y-2">
                  <div className="font-medium">
                    {s.user.name} <span className="text-gray-500">({s.user.email})</span>
                  </div>
                  <div>
                    week of {s.weekOf.slice(0, 10)} · {s.employerName ?? 'no employer'} ·{' '}
                    {days.map((d) => `${d.dayOfWeek} ${d.startTime && d.endTime ? `${d.startTime}–${d.endTime}` : 'off'}`).join(', ')}
                  </div>

                  <div className="flex flex-wrap items-end gap-2">
                    <label className="flex flex-col">
                      <span className="text-xs text-gray-500">Resident&apos;s Salesforce Contact id</span>
                      <input
                        value={contactId}
                        onChange={(e) => setContactIds({ ...contactIds, [s.id]: e.target.value })}
                        className="rounded border px-2 py-1 font-mono w-56"
                        placeholder="003…"
                      />
                    </label>
                    <button
                      onClick={() => post(`preview-${s.id}`, { action: 'preview', scheduleId: s.id, contactId })}
                      disabled={!!busy}
                      className="rounded bg-secondary px-3 py-1 text-white disabled:opacity-50"
                    >
                      Preview (no writes)
                    </button>
                    <button
                      onClick={() => {
                        if (window.confirm(`Create/update real Events in ${host ?? 'Salesforce'}?`)) {
                          post(`run-${s.id}`, { action: 'run', scheduleId: s.id, contactId });
                        }
                      }}
                      disabled={!!busy}
                      className="rounded bg-primary px-3 py-1 text-white disabled:opacity-50"
                    >
                      Create / update Events
                    </button>
                    <button onClick={() => read(s)} disabled={!!busy} className="rounded border px-3 py-1 disabled:opacity-50">
                      Read from Salesforce
                    </button>
                  </div>

                  {readBack[s.id] && <WeekCalendar schedule={s} events={readBack[s.id]} />}

                  <div>
                    <span className="text-gray-500">Events saved for this week: </span>
                    {s.savedEvents.length ? (
                      <ul className="mt-1 list-disc pl-5">
                        {s.savedEvents.map((e) => (
                          <li key={e.id}>
                            {e.dateKey} {e.startTime}–{e.endTime}{' '}
                            <span className="font-mono text-gray-500">{e.salesforceEventId}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="italic">none</span>
                    )}
                  </div>

                  {s.savedEvents.length > 0 && (
                    <button
                      onClick={() => {
                        if (window.confirm(`Delete all of ${s.user.name}'s shift Events from Salesforce?`)) {
                          post(`clear-${s.user.id}`, { action: 'clear', userId: s.user.id });
                        }
                      }}
                      disabled={!!busy}
                      className="rounded border border-red-300 px-3 py-1 text-red-700 disabled:opacity-50"
                    >
                      Delete this resident&apos;s shift Events
                    </button>
                  )}
                </div>
              );
            })}
            {schedules && schedules.length === 0 && (
              <p className="text-sm italic">No approved work schedules yet. Submit one as a resident and approve it.</p>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
