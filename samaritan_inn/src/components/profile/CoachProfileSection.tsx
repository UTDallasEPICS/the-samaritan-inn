"use client";

import { useEffect, useState } from "react";
import {
  getOwnCaseworkerView,
  type OwnCaseworkerView,
} from "@/lib/appointments-data";
import CaseworkerProfileCard from "@/components/appointments/CaseworkerProfileCard";
import EditableProfileField, {
  editableField,
} from "@/components/appointments/EditableProfileField";

/**
  "My Empowerment Coach Profile" on the Profile tab, for Empowerment Coaches.

  Shows the coach's directory entry as residents see it, and lets them edit
  their phone, availability and Outlook / Microsoft Bookings link
  (PATCH /api/caseworkers/me). A coach with no entry yet sees just the
  Bookings link field: the first save links or creates their entry, so they
  don't have to wait for an admin.
 */
export default function CoachProfileSection() {
  const [view, setView] = useState<OwnCaseworkerView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getOwnCaseworkerView()
      .then((result) => {
        if (!cancelled) setView(result);
      })
      .catch((error) => {
        if (!cancelled) {
          setLoadError(
            error instanceof Error
              ? error.message
              : "Unable to load your Empowerment Coach profile."
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const onSaved = (profile: NonNullable<OwnCaseworkerView["profile"]>) =>
    setView((prev) => ({ ...prev, profile }));

  return (
    <div className="rounded-md bg-gray-50 p-4">
      <h2 className="mb-1 text-lg font-medium text-gray-900">My Empowerment Coach Profile</h2>
      <p className="mb-3 text-sm text-gray-600">
        Residents see these details on the Empowerment Coaches page and use your
        Bookings link to book with you.
      </p>

      {loadError ? (
        <p className="text-sm text-red-600">{loadError}</p>
      ) : !view ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : !view.profile ? (
        <EditableProfileField
          field={editableField("bookingUrl")}
          value={null}
          onSaved={onSaved}
        />
      ) : (
        <>
          {view.source === "salesforce" && (
            <p className="mb-4 rounded border border-yellow-300 bg-yellow-50 p-3 text-sm text-yellow-800">
              Residents currently book through Salesforce, so your
              Outlook / Bookings link isn&apos;t shown to them yet.
            </p>
          )}
          <CaseworkerProfileCard profile={view.profile} onSaved={onSaved} />
        </>
      )}
    </div>
  );
}
