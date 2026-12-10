export const MAX_SALESFORCE_EMPLOYER_NAME_LENGTH = 100;
export const MAX_SALESFORCE_EMPLOYER_LOCATION_LENGTH = 30;
export const MAX_SALESFORCE_TRAVEL_TIME_LENGTH = 10;
export const MAX_SALESFORCE_APPROVAL_COMMENTS_LENGTH = 255;

export const WORK_SCHEDULE_DAY_CODES = [
  'MON',
  'TUE',
  'WED',
  'THU',
  'FRI',
  'SAT',
  'SUN',
] as const;

export const WORK_SCHEDULE_TRANSPORTATION_VALUES = [
  'NONE',
  'WALK',
  'BIKE',
  'OWN_CAR',
  'RIDE',
  'COMBO',
] as const;

export const WORK_SCHEDULE_EMPLOYMENT_STATUSES = ['EMPLOYED', 'UNEMPLOYED'] as const;

export function normalizeSalesforceTravelTime(value: string): string {
  return value.trim().replace(/\bminutes?\b/gi, 'min');
}
