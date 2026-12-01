import { describe, expect, it } from "vitest";
import { buildPatientFilter } from "../src/server/search.ts";
import { searchSchema } from "../src/server/validation.ts";

describe("patient search filters", () => {
  it("combines case-insensitive name prefixes, exact identifier, and inclusive date bounds with AND", () => {
    const result = buildPatientFilter(searchSchema.parse({
      family: "OTI", given: "AM", identifier: "HOSP-001", birthDateFrom: "1980-01-01", birthDateTo: "2000-12-31",
    }));
    expect(result.where).toBe("WHERE lower(family_name) LIKE $1 AND lower(given_name) LIKE $2 AND identifier = $3 AND birth_date >= $4 AND birth_date <= $5");
    expect(result.values).toEqual(["oti%", "am%", "HOSP-001", "1980-01-01", "2000-12-31"]);
  });
  it("uses an exact birth date when supplied", () => {
    expect(buildPatientFilter(searchSchema.parse({ birthDate: "2000-02-29" }))).toEqual({
      where: "WHERE birth_date = $1", values: ["2000-02-29"],
    });
  });
  it("escapes SQL wildcard characters while parameterizing user content", () => {
    const result = buildPatientFilter(searchSchema.parse({ family: "O_%\\' OR 1=1 --" }));
    expect(result.where).toBe("WHERE lower(family_name) LIKE $1");
    expect(result.values).toEqual(["o\\_\\%\\\\' or 1=1 --%"]);
  });
  it("allows an unfiltered paginated list", () => {
    expect(buildPatientFilter(searchSchema.parse({}))).toEqual({ where: "", values: [] });
  });
});
