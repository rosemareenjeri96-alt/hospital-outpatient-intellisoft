import { describe, expect, it } from "vitest";
import { encounterSchema, patientSchema, searchSchema } from "../src/server/validation.ts";

const patient = {
  identifier: "HOSP-001", givenName: "Amina", familyName: "Otieno", birthDate: "2000-02-29", gender: "female",
};

describe("patient validation", () => {
  it("trims required text without removing meaningful name characters", () => {
    expect(patientSchema.parse({ ...patient, givenName: "  Anne-Marie  " }).givenName).toBe("Anne-Marie");
  });
  it.each(["", "2001-02-29", "2020-04-31", "01/02/2000", "0000-01-01", "2999-01-01"])("rejects invalid birth date %s", (birthDate) => {
    expect(patientSchema.safeParse({ ...patient, birthDate }).success).toBe(false);
  });
  it("rejects missing required names and unknown properties", () => {
    expect(patientSchema.safeParse({ ...patient, givenName: " " }).success).toBe(false);
    expect(patientSchema.safeParse({ ...patient, organizationId: "untrusted" }).success).toBe(false);
    expect(patientSchema.safeParse({ ...patient, gender: "invalid" }).success).toBe(false);
  });
});

describe("search validation", () => {
  it("accepts inclusive single-day and open-ended ranges", () => {
    expect(searchSchema.parse({ birthDateFrom: "2000-01-01", birthDateTo: "2000-01-01" }).pageSize).toBe(20);
    expect(searchSchema.safeParse({ birthDateFrom: "2000-01-01" }).success).toBe(true);
    expect(searchSchema.safeParse({ birthDateTo: "2000-01-01" }).success).toBe(true);
  });
  it("rejects inverted ranges, conflicting exact dates and malformed calendar dates", () => {
    expect(searchSchema.safeParse({ birthDateFrom: "2001-01-01", birthDateTo: "2000-01-01" }).success).toBe(false);
    expect(searchSchema.safeParse({ birthDate: "2000-01-01", birthDateFrom: "2000-01-01" }).success).toBe(false);
    expect(searchSchema.safeParse({ birthDateTo: "2001-02-29" }).success).toBe(false);
  });
  it.each([{ page: "0" }, { pageSize: "101" }, { page: "x" }, { family: ["A", "B"] }])("rejects invalid list parameters %j", (query) => {
    expect(searchSchema.safeParse(query).success).toBe(false);
  });
});

describe("encounter validation", () => {
  const encounter = {
    patientId: "11111111-1111-4111-8111-111111111111",
    start: "2026-01-01T10:00:00+03:00",
    end: null,
    encounterClass: "ambulatory",
  };
  it("accepts an ongoing encounter and an equal end instant in another offset", () => {
    expect(encounterSchema.parse(encounter).end).toBeNull();
    expect(encounterSchema.safeParse({ ...encounter, end: "2026-01-01T07:00:00Z" }).success).toBe(true);
  });
  it("attaches reversed interval errors to end", () => {
    const result = encounterSchema.safeParse({ ...encounter, end: "2026-01-01T06:59:59Z" });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0].path).toEqual(["end"]);
  });
  it.each(["2026-02-30T10:00:00Z", "2026-01-01T10:00", "yesterday"])("rejects invalid timestamps %s", (start) => {
    expect(encounterSchema.safeParse({ ...encounter, start }).success).toBe(false);
  });
});
