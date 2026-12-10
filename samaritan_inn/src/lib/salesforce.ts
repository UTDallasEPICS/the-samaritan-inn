import { createPrivateKey, createSign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { getDayBounds } from "@/lib/booking";
import {
  MAX_SALESFORCE_TRAVEL_TIME_LENGTH,
  normalizeSalesforceTravelTime,
} from "@/lib/work-schedule-validation";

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

export function isValidSalesforceId(value: string) {
  return SALESFORCE_ID_PATTERN.test(value);
}

export function isValidSalesforceContactId(value: string) {
  return /^003[a-zA-Z0-9]{12,15}$/.test(value);
}

// SOQL string literals escape backslashes and single quotes with a backslash.
function escapeSoqlString(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

export async function findSalesforceContactIdByEmail(email: string) {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail) throw new Error("Resident email is required for Salesforce Contact lookup.");

  const query = `SELECT Id FROM Contact WHERE Email = '${escapeSoqlString(normalizedEmail)}'`;
  const data = await salesforceRequest<{ records?: Array<{ Id?: string }> }>(
    `/services/data/${SALESFORCE_API_VERSION}/query?q=${encodeURIComponent(query)}`
  );
  const ids = (data.records ?? [])
    .map(record => record.Id)
    .filter((id): id is string => Boolean(id));

  if (ids.length === 0) {
    throw new Error("No Salesforce Contact matched the resident email.");
  }
  if (ids.length > 1) {
    throw new Error("Multiple Salesforce Contacts matched the resident email.");
  }
  if (!isValidSalesforceContactId(ids[0])) {
    throw new Error("Salesforce returned an invalid Contact ID.");
  }
  return ids[0];
}

export async function findSalesforceContactIdByClientId(clientId: string) {
  const normalizedClientId = clientId.trim();
  if (!normalizedClientId) throw new Error("Salesforce Client ID is required.");

  const query = `SELECT Id FROM Contact WHERE ClientID__c = '${escapeSoqlString(normalizedClientId)}'`;
  const data = await salesforceRequest<{ records?: Array<{ Id?: string }> }>(
    `/services/data/${SALESFORCE_API_VERSION}/query?q=${encodeURIComponent(query)}`
  );
  const ids = (data.records ?? [])
    .map(record => record.Id)
    .filter((id): id is string => Boolean(id));

  if (ids.length === 0) {
    throw new Error("No Salesforce Contact matched that Client ID.");
  }
  if (ids.length > 1) {
    throw new Error("Multiple Salesforce Contacts matched that Client ID.");
  }
  if (!isValidSalesforceContactId(ids[0])) {
    throw new Error("Salesforce returned an invalid Contact ID.");
  }
  return ids[0];
}

let cachedResidentHouseholdRecordTypeId: string | null = null;

async function getResidentHouseholdRecordTypeId() {
  if (cachedResidentHouseholdRecordTypeId) return cachedResidentHouseholdRecordTypeId;

  const query =
    "SELECT Id FROM RecordType WHERE SobjectType = 'Account' AND DeveloperName = 'Resident_Household' AND IsActive = true";
  const data = await salesforceRequest<{ records?: Array<{ Id?: string }> }>(
    `/services/data/${SALESFORCE_API_VERSION}/query?q=${encodeURIComponent(query)}`
  );
  const id = data.records?.[0]?.Id;

  if (!id || !isValidSalesforceId(id)) {
    throw new SalesforceError("Salesforce Resident Household record type was not found.", 500, data);
  }

  cachedResidentHouseholdRecordTypeId = id;
  return id;
}

async function createResidentHouseholdAccount(residentName: string) {
  const recordTypeId = await getResidentHouseholdRecordTypeId();
  const data = await salesforceRequest<{ id?: string }>(
    `/services/data/${SALESFORCE_API_VERSION}/sobjects/Account`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        Name: `${residentName} Household`,
        RecordTypeId: recordTypeId,
      }),
    }
  );

  if (!data?.id || !/^001[a-zA-Z0-9]{12,15}$/.test(data.id)) {
    throw new SalesforceError("Salesforce did not return a valid Account ID.", 502, data);
  }

  return data.id;
}

// Contacts created before Household Accounts were added have no parent Account, which makes
// them private and blocks caseworkers from creating Work Schedules on them. Attach one if missing.
export async function ensureContactHasResidentHousehold(contactId: string) {
  const contact = await salesforceRequest<{ Name?: string; AccountId?: string | null }>(
    `/services/data/${SALESFORCE_API_VERSION}/sobjects/Contact/${contactId}?fields=Name,AccountId`
  );
  if (contact?.AccountId) return;

  const accountId = await createResidentHouseholdAccount(contact?.Name?.trim() || "Resident");
  await salesforceRequest<null>(
    `/services/data/${SALESFORCE_API_VERSION}/sobjects/Contact/${contactId}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ AccountId: accountId }),
    }
  );
}

export async function findOrCreateSalesforceContactId(name: string, email: string) {
  const normalizedName = name.trim();
  const normalizedEmail = email.trim().toLowerCase();

  try {
    return await findSalesforceContactIdByEmail(normalizedEmail);
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "No Salesforce Contact matched the resident email.") {
      throw error;
    }
  }

  const nameParts = normalizedName.split(/\s+/).filter(Boolean);
  const lastName = nameParts.pop() || "Resident";
  const firstName = nameParts.join(" ") || undefined;

  // Contacts are "Controlled by Parent": without an Account the Contact is private and
  // caseworkers cannot edit it, which blocks Work_Schedule__c (master-detail) inserts.
  const accountId = await createResidentHouseholdAccount(normalizedName || lastName);

  const data = await salesforceRequest<{ id?: string }>(
    `/services/data/${SALESFORCE_API_VERSION}/sobjects/Contact`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        FirstName: firstName,
        LastName: lastName,
        Email: normalizedEmail,
        AccountId: accountId,
      }),
    }
  );

  if (!data?.id || !isValidSalesforceContactId(data.id)) {
    throw new SalesforceError("Salesforce did not return a valid Contact ID.", 502, data);
  }

  return data.id;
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
  if (!resolvedUsername) {
    throw new Error("Assigned caseworker Salesforce username is required.");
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

export type SalesforceUserRecord = {
  Id: string;
  Name: string;
  Email: string | null;
  Phone: string | null;
  MobilePhone: string | null;
  Title: string | null;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Active Salesforce users matching any of the given ids or emails.
 * Inputs are validated/escaped before being placed in the query.
 */
export async function fetchSalesforceUsers(options: {
  ids?: string[];
  emails?: string[];
}) {
  const ids = (options.ids ?? []).filter(isValidSalesforceId);
  const emails = (options.emails ?? [])
    .map((email) => email.trim())
    .filter((email) => EMAIL_PATTERN.test(email));

  const conditions: string[] = [];
  if (ids.length > 0) {
    conditions.push(`Id IN (${ids.map((id) => `'${id}'`).join(", ")})`);
  }
  if (emails.length > 0) {
    conditions.push(
      `Email IN (${emails.map((email) => `'${escapeSoqlString(email)}'`).join(", ")})`
    );
  }

  if (conditions.length === 0) {
    return [];
  }

  const query = `SELECT Id, Name, Email, Phone, MobilePhone, Title FROM User
    WHERE IsActive = true AND (${conditions.join(" OR ")})`;

  const data = await salesforceRequest<{ records?: SalesforceUserRecord[] }>(
    `/services/data/${SALESFORCE_API_VERSION}/query?q=${encodeURIComponent(query)}`
  );

  return data.records ?? [];
}

/** Returns whether Salesforce has an active user with this username. */
export async function isActiveSalesforceUsername(username: string) {
  const normalizedUsername = username.trim();
  if (!normalizedUsername) return false;

  const query = `SELECT Id FROM User
    WHERE IsActive = true AND Username = '${escapeSoqlString(normalizedUsername)}'
    LIMIT 1`;
  const data = await salesforceRequest<{ records?: { Id: string }[] }>(
    `/services/data/${SALESFORCE_API_VERSION}/query?q=${encodeURIComponent(query)}`
  );

  return (data.records?.length ?? 0) > 0;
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
  COMBO: "Combo",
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

function nextDay(dateOnly: string) {
  const date = new Date(`${dateOnly}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function formatSalesforceTravelTime(value: string) {
  const formatted = normalizeSalesforceTravelTime(value);
  if (formatted.length > MAX_SALESFORCE_TRAVEL_TIME_LENGTH) {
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

  const comments = schedule.commentsNotes?.trim() || null;
  const payload: Record<string, string | boolean | null> = {
    Contact__c: contactId,
    First_Day__c: schedule.weekOf.toISOString().slice(0, 10),
    Frequency__c: "Weekly",
  };

  if (schedule.transportation === "NONE") {
    payload.Transportation__c = null;
  } else {
    const transportation = SALESFORCE_TRANSPORTATION[schedule.transportation];
    if (!transportation) {
      throw new Error(`Unsupported Salesforce transportation value: ${schedule.transportation}`);
    }
    payload.Transportation__c = transportation;
  }

  if (schedule.employerName) payload.Employer_s__c = schedule.employerName;
  if (schedule.employerLocation) payload.Employer_Location__c = schedule.employerLocation;
  if (schedule.estimatedTravelTime.trim()) {
    payload.Travel_Time__c = formatSalesforceTravelTime(schedule.estimatedTravelTime);
  }
  payload.Comments__c = comments;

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
    // Overnight shifts (e.g. 10 PM to 6 AM) end on the following day. Both times are
    // validated zero-padded 24-hour "HH:MM" strings, so they compare correctly as text.
    const endDate = endTime! < startTime! ? nextDay(workDate) : workDate;
    payload[`${mapping.name}_Hours__c`] = `${start.displayTime} to ${end.displayTime}`;
    payload[`${mapping.shortName}_Start__c`] = `${workDate}T${start.hour.toString().padStart(2, "0")}:${start.minute}:00-06:00`;
    payload[`${mapping.shortName}_End__c`] = `${endDate}T${end.hour.toString().padStart(2, "0")}:${end.minute}:00-06:00`;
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
  const fieldsToMatch = Object.entries(payload).filter(
    ([field]) =>
      field !== "Comments__c" &&
      (schedule.transportation !== "NONE" || field !== "Transportation__c")
  );
  const existingRecord = existingRecords.records?.find(record => {
    const payloadMatches = fieldsToMatch.every(([field, expected]) => {
      const actual = record[field];
      if (
        typeof expected === "string" &&
        (field.endsWith("_Start__c") || field.endsWith("_End__c"))
      ) {
        return typeof actual === "string" && Date.parse(actual) === Date.parse(expected);
      }
      return actual === expected;
    });

    return payloadMatches;
  });

  if (typeof existingRecord?.Id === "string") {
    const fieldsToUpdate: Record<string, string | null> = {};
    if (existingRecord.Comments__c !== comments) {
      fieldsToUpdate.Comments__c = comments;
    }
    if (
      schedule.transportation === "NONE" &&
      existingRecord.Transportation__c !== null &&
      existingRecord.Transportation__c !== undefined
    ) {
      fieldsToUpdate.Transportation__c = null;
    }
    if (Object.keys(fieldsToUpdate).length > 0) {
      await salesforceWorkScheduleRequest<void>(
        salesforceUsername,
        `/services/data/${WORK_SCHEDULE_API_VERSION}/sobjects/Work_Schedule__c/${existingRecord.Id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(fieldsToUpdate),
        }
      );
    }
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
