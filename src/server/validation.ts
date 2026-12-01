import { z } from "zod";

export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

const date = z.string().refine(isCalendarDate, "Use a real date in YYYY-MM-DD format.");
const name = z.string().trim().min(1, "This field is required.").max(100);
const identifier = z.string().trim().min(1, "Identifier is required.").max(64);
const timestamp = z.string().datetime({ offset: true, message: "Use an ISO 8601 date-time with a timezone." })
  .refine((value) => isCalendarDate(value.slice(0, 10)) && Number.isFinite(Date.parse(value)), "Use a real date-time.");

export const idSchema = z.string().uuid("Use a valid UUID.");

export const patientSchema = z.object({
  identifier,
  givenName: name,
  familyName: name,
  birthDate: date.refine((value) => value <= new Date().toISOString().slice(0, 10), "Birth date cannot be in the future."),
  gender: z.enum(["male", "female", "other", "unknown"]),
}).strict();

export const encounterSchema = z.object({
  patientId: idSchema,
  start: timestamp,
  end: timestamp.nullable().default(null),
  encounterClass: z.enum(["ambulatory", "emergency", "inpatient", "virtual"]),
}).strict().superRefine((value, context) => {
  if (value.end && Date.parse(value.end) < Date.parse(value.start)) {
    context.addIssue({ code: "custom", path: ["end"], message: "End must be on or after start." });
  }
});

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const searchSchema = paginationSchema.extend({
  family: z.string().trim().min(1).max(100).optional(),
  given: z.string().trim().min(1).max(100).optional(),
  identifier: identifier.optional(),
  birthDate: date.optional(),
  birthDateFrom: date.optional(),
  birthDateTo: date.optional(),
}).strict().superRefine((value, context) => {
  if (value.birthDate && (value.birthDateFrom || value.birthDateTo)) {
    context.addIssue({ code: "custom", path: ["birthDate"], message: "Use an exact birth date OR a range, not both." });
  }
  if (value.birthDateFrom && value.birthDateTo && value.birthDateFrom > value.birthDateTo) {
    context.addIssue({ code: "custom", path: ["birthDateTo"], message: "Range end must be on or after range start." });
  }
});

export type PatientSearch = z.infer<typeof searchSchema>;
