import type { PatientSearch } from "./validation.ts";

function literalPrefix(value: string): string {
  return value.toLowerCase().replace(/[\\%_]/g, "\\$&") + "%";
}

export function buildPatientFilter(search: PatientSearch): { where: string; values: string[] } {
  const clauses: string[] = [];
  const values: string[] = [];
  function add(column: string, operator: string, value: string) {
    values.push(value);
    clauses.push(`${column} ${operator} $${values.length}`);
  }
  if (search.family) add("lower(family_name)", "LIKE", literalPrefix(search.family));
  if (search.given) add("lower(given_name)", "LIKE", literalPrefix(search.given));
  if (search.identifier) add("identifier", "=", search.identifier);
  if (search.birthDate) add("birth_date", "=", search.birthDate);
  if (search.birthDateFrom) add("birth_date", ">=", search.birthDateFrom);
  if (search.birthDateTo) add("birth_date", "<=", search.birthDateTo);
  return { where: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", values };
}
