import { createPrivateKey, createSign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { getDayBounds } from "@/lib/booking";
import { sameEmail } from "@/lib/salesforce-links";

const SALESFORCE_API_VERSION = "v59.0";
const WORK_SCHEDULE_API_VERSION = "v65.0";
const SALESFORCE_ID_PATTERN = /^[a-zA-Z0-9]{15,18}$/;
const TOKEN_CACHE_FALLBACK_MS = 5 * 60 * 1000;
const JWT_TOKEN_CACHE_FALLBACK_MS = 5 * 60 * 1000;
// Every Salesforce request gives up after this long so a slow/down Salesforce can't hang the app.
const SALESFORCE_TIMEOUT_MS = 15_000;

let cachedSalesforceToken: { accessToken: string; expiresAt: number } | null = null;
const cachedSalesforceJwtSessions = new Map<
  string,
  { accessToken: string; instanceUrl: string; expiresAt: number }
>();

export type SalesforceEventRecord = {
  Id?: string;
  StartDateTime: string;
  EndDateTime: string;
  Subject?: string;
  Description?: string | null;
  Location?: string | null;
};

type SalesforceWorkScheduleInput = {
  weekOf: Date;
  employerName: string | null;
  employerLocation: string | null;
  estimatedTravelTime: string;
  transportation: string;
  commentsNotes: string | null;
  days: {
    dayOfWeek: string;
    startTime: string | null;
    endTime: string | null;
  }[];
};

/**
 * Why a Salesforce call failed, so callers can show a friendly message:
 * - UNAVAILABLE: timed out, network error, or Salesforce returned a 5xx
 * - USER_INACTIVE / USER_NOT_AUTHORIZED: the caseworker's Salesforce user can't be signed in as
 * - CONFIG: the app's own Salesforce settings (env vars, server.key) are missing or rejected
 */
export type SalesforceErrorCode =
  | "UNAVAILABLE"
  | "USER_INACTIVE"
  | "USER_NOT_AUTHORIZED"
  | "CONFIG"
  | "AUTH_FAILED"
  | "REQUEST_FAILED";

export class SalesforceError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body?: unknown,
    public readonly code: SalesforceErrorCode = status >= 500 ? "UNAVAILABLE" : "REQUEST_FAILED"
  ) {
    super(message);
    this.name = "SalesforceError";
  }
}

function toUnavailableError(error: unknown) {
  const timedOut =
    error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
  return new SalesforceError(
    timedOut ? "Salesforce took too long to respond." : "Could not reach Salesforce.",
    503,
    undefined,
    "UNAVAILABLE"
  );
}

async function salesforceFetch(url: string, init?: RequestInit) {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(SALESFORCE_TIMEOUT_MS) });
  } catch (error) {
    throw toUnavailableError(error);
  }
}

// Reads a JSON body; a timeout while the body is still downloading counts as "unavailable".
async function readJsonBody(response: Response): Promise<unknown> {
  let text: string;
  try {
    text = await response.text();
  } catch (error) {
    throw toUnavailableError(error);
  }
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// Turns Salesforce's OAuth error text into a code + plain-language message.
function describeJwtFailure(detail: string): { code: SalesforceErrorCode; message: string } {
  const text = detail.toLowerCase();
  if (text.includes("inactive")) {
    return { code: "USER_INACTIVE", message: "This caseworker's Salesforce user is deactivated." };
  }
  if (text.includes("approved") || text.includes("user")) {
    return {
      code: "USER_NOT_AUTHORIZED",
      message:
        "Salesforce wouldn't sign in as this caseworker. Their Salesforce email may not match a Salesforce user, or that user hasn't been approved for the app.",
    };
  }
  if (text.includes("audience") || text.includes("assertion") || text.includes("client")) {
    return {
      code: "CONFIG",
      message: "Salesforce rejected the app's sign-in settings. Check the SF_JWT_* values and server.key.",
    };
  }
  return { code: "AUTH_FAILED", message: `Salesforce sign-in failed: ${detail}` };
}

function getRequiredEnv(name: string) {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function getSalesforceLoginUrl() {
  return (process.env.SF_DOMAIN_URL || getRequiredEnv("SF_LOGIN_URL")).replace(/\/+$/, "");
}

function getSalesforceInstanceUrl() {
  return (process.env.SF_INSTANCE_URL || getRequiredEnv("SF_DOMAIN_URL")).replace(/\/+$/, "");
}

function getAllowedSalesforceJwtUsernames() {
  return new Set(
    (process.env.SF_JWT_ALLOWED_USERNAMES || "")
      .split(",")
      .map(username => username.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function isAllowedSalesforceJwtUsername(username: string) {
  return getAllowedSalesforceJwtUsernames().has(username.trim().toLowerCase());
}

export function isValidSalesforceId(value: string) {
  return SALESFORCE_ID_PATTERN.test(value);
}

export function resolveSalesforceOwnerId(ownerId?: string | null) {
  const resolvedOwnerId = ownerId ?? process.env.SF_OWNER_ID;

  if (!resolvedOwnerId || !isValidSalesforceId(resolvedOwnerId)) {
    return null;
  }

  return resolvedOwnerId;
}

export async function getSalesforceToken() {
  if (cachedSalesforceToken && cachedSalesforceToken.expiresAt > Date.now()) {
    return cachedSalesforceToken.accessToken;
  }

  const response = await salesforceFetch(
    `${getSalesforceLoginUrl()}/services/oauth2/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: getRequiredEnv("SF_CLIENT_ID"),
        client_secret: getRequiredEnv("SF_CLIENT_SECRET"),
      }),
    }
  );

  const data = (await readJsonBody(response)) as
    | { access_token?: string; expires_in?: string | number }
    | null;

  if (!response.ok || !data?.access_token) {
    throw new SalesforceError(
      "Unable to authenticate with Salesforce.",
      response.status,
      data,
      response.status >= 500 ? "UNAVAILABLE" : "AUTH_FAILED"
    );
  }

  const expiresInMs = Number(data.expires_in) * 1000;
  const cacheDuration = Number.isFinite(expiresInMs) && expiresInMs > 30_000
    ? expiresInMs - 30_000
    : TOKEN_CACHE_FALLBACK_MS;
  cachedSalesforceToken = {
    accessToken: data.access_token as string,
    expiresAt: Date.now() + cacheDuration,
  };

  return cachedSalesforceToken.accessToken;
}

async function salesforceRequest<T>(
  path: string,
  init?: RequestInit
): Promise<T> {
  const token = await getSalesforceToken();
  const response = await salesforceFetch(
    `${getSalesforceInstanceUrl()}${path}`,
    {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init?.headers ?? {}),
      },
    }
  );

  return readSalesforceResponse<T>(response);
}

async function readSalesforceResponse<T>(response: Response): Promise<T> {
  if (response.status === 204) {
    return null as T;
  }

  const data = await readJsonBody(response);

  if (!response.ok) {
    const arrayMessage =
      Array.isArray(data) &&
      typeof data[0] === "object" &&
      data[0] !== null &&
      "message" in data[0]
        ? String(data[0].message)
        : undefined;
    const objectMessage =
      typeof data === "object" &&
      data !== null &&
      "message" in data
        ? String(data.message)
        : undefined;
    const errorMessage =
      arrayMessage ||
      objectMessage ||
      "Salesforce request failed.";

    throw new SalesforceError(errorMessage, response.status, data);
  }

  return data as T;
}

function encodeJwtPart(value: Record<string, string | number>) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

async function getSalesforceJwtSession(username: string) {
  const resolvedUsername = username.trim();
  const normalizedUsername = resolvedUsername.toLowerCase();
  if (!isAllowedSalesforceJwtUsername(resolvedUsername)) {
    throw new SalesforceError(
      "This caseworker's Salesforce email isn't in SF_JWT_ALLOWED_USERNAMES on this server.",
      400,
      undefined,
      "CONFIG"
    );
  }

  const cachedSession = cachedSalesforceJwtSessions.get(normalizedUsername);
  if (cachedSession && cachedSession.expiresAt > Date.now()) {
    return cachedSession;
  }

  let assertion: string;
  try {
    const privateKey = createPrivateKey({
      key: await readFile(getRequiredEnv("SF_JWT_PRIVATE_KEY_PATH")),
      passphrase: getRequiredEnv("SF_JWT_PRIVATE_KEY_PASSPHRASE"),
    });
    const unsignedAssertion = [
      encodeJwtPart({ alg: "RS256", typ: "JWT" }),
      encodeJwtPart({
        iss: getRequiredEnv("SF_CLIENT_ID"),
        sub: resolvedUsername,
        aud: getRequiredEnv("SF_JWT_AUDIENCE"),
        exp: Math.floor(Date.now() / 1000) + 180,
      }),
    ].join(".");
    const signer = createSign("RSA-SHA256");
    signer.update(unsignedAssertion);
    signer.end();
    assertion = `${unsignedAssertion}.${signer.sign(privateKey).toString("base64url")}`;
  } catch (error) {
    // Missing env vars, missing server.key, or a wrong passphrase.
    throw new SalesforceError(
      `Salesforce sign-in isn't configured on this server: ${error instanceof Error ? error.message : String(error)}`,
      500,
      undefined,
      "CONFIG"
    );
  }

  const response = await salesforceFetch(
    `${getSalesforceLoginUrl()}/services/oauth2/token`,
    {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
    }
  );
  const data = (await readJsonBody(response)) as {
    access_token?: unknown;
    instance_url?: unknown;
    expires_in?: unknown;
    error?: string;
    error_description?: string;
  } | null;

  if (
    !response.ok ||
    typeof data?.access_token !== "string" ||
    typeof data?.instance_url !== "string"
  ) {
    if (response.status >= 500) {
      throw new SalesforceError("Salesforce is having problems right now.", response.status, data, "UNAVAILABLE");
    }
    const detail = data?.error_description || data?.error || "No access token returned.";
    const { code, message } = describeJwtFailure(detail);
    throw new SalesforceError(message, response.status, data, code);
  }

  const expiresInMs = Number(data.expires_in) * 1000;
  const cacheDuration = Number.isFinite(expiresInMs) && expiresInMs > 30_000
    ? expiresInMs - 30_000
    : JWT_TOKEN_CACHE_FALLBACK_MS;
  const session = {
    accessToken: data.access_token as string,
    instanceUrl: data.instance_url.replace(/\/+$/, ""),
    expiresAt: Date.now() + cacheDuration,
  };
  cachedSalesforceJwtSessions.set(normalizedUsername, session);

  return session;
}

async function salesforceWorkScheduleRequest<T>(
  username: string,
  path: string,
  init?: RequestInit
): Promise<T> {
  const session = await getSalesforceJwtSession(username);
  const response = await salesforceFetch(`${session.instanceUrl}${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${session.accessToken}`,
      ...(init?.headers ?? {}),
    },
  });

  return readSalesforceResponse<T>(response);
}

export async function fetchSalesforceEventsForOwnerOnDate(
  dateKey: string,
  ownerId: string
) {
  const { start, end } = getDayBounds(dateKey);
  const query = `SELECT Id, Subject, StartDateTime, EndDateTime, Description, Location FROM Event
    WHERE StartDateTime <= ${end.toISOString()}
    AND EndDateTime >= ${start.toISOString()}
    AND OwnerId = '${ownerId}'`;

  const data = await salesforceRequest<{ records?: SalesforceEventRecord[] }>(
    `/services/data/${SALESFORCE_API_VERSION}/query?q=${encodeURIComponent(query)}`
  );

  return data.records ?? [];
}

type CreateSalesforceEventInput = {
  title: string;
  startDate: string;
  endDate: string;
  description?: string;
  location?: string;
  ownerId: string;
  whatId?: string;
};

export async function createSalesforceEvent(
  input: CreateSalesforceEventInput
) {
  const data = await salesforceRequest<{ id?: string }>(
    `/services/data/${SALESFORCE_API_VERSION}/sobjects/Event`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        Subject: input.title,
        StartDateTime: input.startDate,
        EndDateTime: input.endDate,
        Description: input.description,
        Location: input.location,
        OwnerId: input.ownerId,
        WhatId: input.whatId,
      }),
    }
  );

  if (!data?.id) {
    throw new SalesforceError(
      "Salesforce did not return a new event id.",
      502,
      data
    );
  }

  return data.id;
}

export async function deleteSalesforceEvent(eventId: string) {
  await salesforceRequest<void>(
    `/services/data/${SALESFORCE_API_VERSION}/sobjects/Event/${eventId}`,
    { method: "DELETE" }
  );
}

const WORK_SCHEDULE_DAYS = {
  MON: { name: "Monday", shortName: "Mon", weekday: 1 },
  TUE: { name: "Tuesday", shortName: "Tue", weekday: 2 },
  WED: { name: "Wednesday", shortName: "Wed", weekday: 3 },
  THU: { name: "Thursday", shortName: "Thur", weekday: 4 },
  FRI: { name: "Friday", shortName: "Fri", weekday: 5 },
  SAT: { name: "Saturday", shortName: "Sat", weekday: 6 },
  SUN: { name: "Sunday", shortName: "Sun", weekday: 0 },
} as const;

const SALESFORCE_TRANSPORTATION: Record<string, string> = {
  WALK: "Walk",
  BIKE: "Bike",
  OWN_CAR: "Own Vehicle",
  RIDE: "Rides",
};

function formatScheduleTime(value: string) {
  const match = /^(?:([01]\d|2[0-3])):([0-5]\d)$/.exec(value);
  if (!match) {
    throw new Error(`Invalid work schedule time: ${value}`);
  }

  const hour = Number(match[1]);
  const displayHour = hour % 12 || 12;
  const displayTime = `${displayHour}:${match[2]} ${hour < 12 ? "AM" : "PM"}`;

  return { displayTime, hour, minute: match[2] };
}

function firstOccurrenceOnOrAfter(date: Date, weekday: number) {
  const dateOnly = date.toISOString().slice(0, 10);
  const [year, month, day] = dateOnly.split("-").map(Number);
  const anchor = new Date(Date.UTC(year, month - 1, day));
  const dayOffset = (weekday - anchor.getUTCDay() + 7) % 7;
  anchor.setUTCDate(anchor.getUTCDate() + dayOffset);
  return anchor.toISOString().slice(0, 10);
}

function formatSalesforceTravelTime(value: string) {
  const formatted = value.trim().replace(/\bminutes?\b/gi, "min");
  if (formatted.length > 10) {
    throw new Error("Estimated travel time must be 10 characters or fewer for Salesforce (for example, '400 min').");
  }
  return formatted;
}

export async function createSalesforceWorkSchedule(
  schedule: SalesforceWorkScheduleInput,
  contactId: string,
  salesforceUsername: string
) {
  if (!isValidSalesforceId(contactId)) {
    throw new Error("Invalid Salesforce Contact ID.");
  }

  const transportation = SALESFORCE_TRANSPORTATION[schedule.transportation];
  if (!transportation) {
    throw new Error(`Unsupported Salesforce transportation value: ${schedule.transportation}`);
  }

  const payload: Record<string, string | boolean> = {
    Contact__c: contactId,
    First_Day__c: schedule.weekOf.toISOString().slice(0, 10),
    Frequency__c: "Weekly",
    Transportation__c: transportation,
  };

  if (schedule.employerName) payload.Employer_s__c = schedule.employerName;
  if (schedule.employerLocation) payload.Employer_Location__c = schedule.employerLocation;
  if (schedule.estimatedTravelTime.trim()) {
    payload.Travel_Time__c = formatSalesforceTravelTime(schedule.estimatedTravelTime);
  }
  if (schedule.commentsNotes?.trim()) payload.Comments__c = schedule.commentsNotes.trim();

  for (const day of schedule.days) {
    const mapping = WORK_SCHEDULE_DAYS[day.dayOfWeek as keyof typeof WORK_SCHEDULE_DAYS];
    if (!mapping) {
      throw new Error(`Unsupported work schedule day: ${day.dayOfWeek}`);
    }

    const startTime = day.startTime?.trim() || null;
    const endTime = day.endTime?.trim() || null;
    if (Boolean(startTime) !== Boolean(endTime)) {
      throw new Error(`${mapping.name} requires both a start and end time.`);
    }

    const isScheduled = Boolean(startTime && endTime);
    payload[`${mapping.name}__c`] = isScheduled;
    if (!isScheduled) continue;

    const start = formatScheduleTime(startTime!);
    const end = formatScheduleTime(endTime!);
    const workDate = firstOccurrenceOnOrAfter(schedule.weekOf, mapping.weekday);
    payload[`${mapping.name}_Hours__c`] = `${start.displayTime} to ${end.displayTime}`;
    payload[`${mapping.shortName}_Start__c`] = `${workDate}T${start.hour.toString().padStart(2, "0")}:${start.minute}:00-06:00`;
    payload[`${mapping.shortName}_End__c`] = `${workDate}T${end.hour.toString().padStart(2, "0")}:${end.minute}:00-06:00`;
  }

  const fields = Object.keys(payload);
  const query = `SELECT Id, ${fields.join(", ")} FROM Work_Schedule__c
    WHERE Contact__c = '${contactId}'
    AND First_Day__c = ${payload.First_Day__c}
    AND Frequency__c = 'Weekly'`;
  const existingRecords = await salesforceWorkScheduleRequest<{
    records?: Record<string, unknown>[];
  }>(
    salesforceUsername,
    `/services/data/${WORK_SCHEDULE_API_VERSION}/query?q=${encodeURIComponent(query)}`
  );
  const existingRecord = existingRecords.records?.find(record =>
    Object.entries(payload).every(([field, expected]) => {
      const actual = record[field];
      if (
        typeof expected === "string" &&
        (field.endsWith("_Start__c") || field.endsWith("_End__c"))
      ) {
        return typeof actual === "string" && Date.parse(actual) === Date.parse(expected);
      }
      return actual === expected;
    })
  );

  if (typeof existingRecord?.Id === "string") {
    return existingRecord.Id;
  }

  const data = await salesforceWorkScheduleRequest<{ id?: string }>(
    salesforceUsername,
    `/services/data/${WORK_SCHEDULE_API_VERSION}/sobjects/Work_Schedule__c`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );

  if (!data?.id) {
    throw new SalesforceError("Salesforce did not return a new work schedule id.", 502, data);
  }

  return data.id;
}

function escapeSoqlString(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

export type SalesforceUserLookup =
  | { status: "active"; username: string }
  | { status: "inactive"; username: string }
  // The address is some user's Email, but their Salesforce *username* is different.
  | { status: "email_only"; username: string; active: boolean }
  | { status: "not_found" };

/**
 * Looks up a Salesforce user by username (what JWT sign-in needs) or email.
 * Uses the app's own client-credentials login, so it works before the caseworker is set up.
 */
export async function lookupSalesforceUser(email: string): Promise<SalesforceUserLookup> {
  const value = escapeSoqlString(email.trim().toLowerCase());
  const query = `SELECT Id, Username, Email, IsActive FROM User
    WHERE Username = '${value}' OR Email = '${value}' LIMIT 10`;
  const data = await salesforceRequest<{
    records?: { Username: string; Email: string; IsActive: boolean }[];
  }>(`/services/data/${SALESFORCE_API_VERSION}/query?q=${encodeURIComponent(query)}`);
  const records = data?.records ?? [];

  const byUsername = records.find(record => sameEmail(record.Username, email));
  if (byUsername) {
    return byUsername.IsActive
      ? { status: "active", username: byUsername.Username }
      : { status: "inactive", username: byUsername.Username };
  }

  const byEmail = records.find(record => record.IsActive) ?? records[0];
  if (byEmail) {
    return { status: "email_only", username: byEmail.Username, active: byEmail.IsActive };
  }
  return { status: "not_found" };
}

/** A message that's safe and useful to show staff for any error thrown by this module. */
export function describeSalesforceError(error: unknown): string {
  if (error instanceof SalesforceError) {
    if (error.code === "UNAVAILABLE") {
      return "Salesforce is unavailable right now (it may be down or slow). Please try again later.";
    }
    return error.message;
  }
  return error instanceof Error ? error.message : "Unknown Salesforce error.";
}
