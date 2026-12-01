import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../src/server/db.ts";
import { migrate } from "../src/server/migrate.ts";
import { buildApp } from "../src/server/app.ts";
import type { Encounter, Page, Patient } from "../src/shared/types.ts";

const url = process.env.TEST_DATABASE_URL;
if (!url || url === process.env.DATABASE_URL || !new URL(url).pathname.endsWith("_test")) {
  throw new Error("Use a separate disposable TEST_DATABASE_URL with a database name ending in _test.");
}
const pool = createPool(url);
const app = buildApp(pool);
const run = `TEST-${randomUUID()}`;
const patient = { identifier: `${run}-1`, givenName: "Amina", familyName: "Otieno", birthDate: "2000-02-29", gender: "female" };
const ids: string[] = [];

beforeAll(async () => { await migrate(pool); await app.ready(); });
afterAll(async () => {
  // Delete only records created by this run, even on a shared test database.
  await pool.query("DELETE FROM observations WHERE patient_id = ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM encounters WHERE patient_id = ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM patients WHERE identifier LIKE $1", [`${run}%`]);
  await app.close();
  await pool.end();
});

async function create(data = patient) {
  const response = await app.inject({ method: "POST", url: "/api/patients", payload: data });
  expect(response.statusCode).toBe(201);
  const created = response.json<Patient>();
  ids.push(created.id);
  return created;
}

describe("API against real PostgreSQL", () => {
  it("registers, finds, updates and deletes a patient, and prevents duplicate registration", async () => {
    const created = await create();
    expect(created.birthDate).toBe("2000-02-29");
    const duplicate = await app.inject({ method: "POST", url: "/api/patients", payload: patient });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error.fields.identifier).toHaveLength(1);
    const get = await app.inject(`/api/patients/${created.id}`);
    expect(get.json()).toEqual(created);
    const updated = await app.inject({ method: "PUT", url: `/api/patients/${created.id}`, payload: { ...patient, givenName: "Anne" } });
    expect(updated.json().givenName).toBe("Anne");
    const deleted = await app.inject({ method: "DELETE", url: `/api/patients/${created.id}` });
    expect(deleted.statusCode).toBe(204);
    expect((await app.inject(`/api/patients/${created.id}`)).statusCode).toBe(404);
  });

  it("enforces inclusive birth-date boundaries in actual SQL, including leap day", async () => {
    for (const [index, birthDate] of ["2000-02-28", "2000-02-29", "2000-03-01", "2000-03-02"].entries()) {
      await create({ ...patient, identifier: `${run}-range-${index}`, familyName: run, birthDate });
    }
    const response = await app.inject(`/api/patients?family=${run}&birthDateFrom=2000-02-29&birthDateTo=2000-03-01`);
    const result = response.json<Page<Patient>>();
    expect(response.statusCode).toBe(200);
    expect(result.data.map((record) => record.birthDate).sort()).toEqual(["2000-02-29", "2000-03-01"]);
    const exact = await app.inject(`/api/patients?family=${run}&birthDate=2000-02-29`);
    expect(exact.json<Page<Patient>>().data).toHaveLength(1);
    const singleDay = await app.inject(`/api/patients?family=${run}&birthDateFrom=2000-02-29&birthDateTo=2000-02-29`);
    expect(singleDay.json<Page<Patient>>().data.map((record) => record.birthDate)).toEqual(["2000-02-29"]);
    const before = await app.inject(`/api/patients?family=${run}&birthDateTo=2000-02-29`);
    expect(before.json<Page<Patient>>().data).toHaveLength(2);
    const after = await app.inject(`/api/patients?family=${run}&birthDateFrom=2000-03-01`);
    expect(after.json<Page<Patient>>().data).toHaveLength(2);
  });

  it("combines name filters, treats wildcards literally, and paginates deterministically", async () => {
    await create({ ...patient, identifier: `${run}-filter`, familyName: `${run}_Name`, givenName: "MixedCase" });
    const result = await app.inject(`/api/patients?family=${run.toLowerCase()}_n&given=mix&identifier=${run}-filter`);
    expect(result.json<Page<Patient>>().data).toHaveLength(1);
    const mismatch = await app.inject(`/api/patients?identifier=${run}-filter&given=wrong`);
    expect(mismatch.json<Page<Patient>>().data).toHaveLength(0);
    const literal = await app.inject(`/api/patients?family=${run}%25`);
    expect(literal.json<Page<Patient>>().data).toHaveLength(0);
    const first = (await app.inject(`/api/patients?family=${run}&pageSize=2&page=1`)).json<Page<Patient>>();
    const second = (await app.inject(`/api/patients?family=${run}&pageSize=2&page=2`)).json<Page<Patient>>();
    expect(first.data).toHaveLength(2);
    expect(second.data).toHaveLength(2);
    expect(first.data.map((record) => record.id).some((id) => second.data.some((record) => record.id === id))).toBe(false);
  });

  it("creates, reads, updates and deletes encounters; lists newest first; protects related records", async () => {
    const created = await create({ ...patient, identifier: `${run}-enc` });
    const base = { patientId: created.id, start: "2026-01-01T10:00:00Z", end: null, encounterClass: "ambulatory" };
    const first = await app.inject({ method: "POST", url: "/api/encounters", payload: base });
    expect(first.statusCode).toBe(201);
    const encounter = first.json<Encounter>();
    expect((await app.inject(`/api/encounters/${encounter.id}`)).json().patientId).toBe(created.id);
    const newer = await app.inject({ method: "POST", url: "/api/encounters", payload: { ...base, start: "2026-02-01T10:00:00Z" } });
    expect(newer.statusCode).toBe(201);
    const list = (await app.inject(`/api/patients/${created.id}/encounters`)).json<Page<Encounter>>();
    expect(list.data.map((record) => record.id)).toEqual([newer.json().id, encounter.id]);
    expect((await app.inject({ method: "DELETE", url: `/api/patients/${created.id}` })).statusCode).toBe(409);
    const updated = await app.inject({ method: "PUT", url: `/api/encounters/${encounter.id}`, payload: { ...base, end: "2026-01-01T11:00:00Z" } });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().end).toBe("2026-01-01T11:00:00.000Z");
    const invalid = await app.inject({ method: "POST", url: "/api/encounters", payload: { ...base, end: "2025-01-01T00:00:00Z" } });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error.fields.end).toHaveLength(1);
    const moved = await app.inject({ method: "PUT", url: `/api/encounters/${encounter.id}`, payload: { ...base, patientId: randomUUID() } });
    expect(moved.statusCode).toBe(409);
    const deleted = await app.inject({ method: "DELETE", url: `/api/encounters/${encounter.id}` });
    expect(deleted.statusCode).toBe(204);
    expect((await app.inject(`/api/encounters/${encounter.id}`)).statusCode).toBe(404);
    const observations = await app.inject(`/api/patients/${created.id}/observations`);
    expect(observations.statusCode).toBe(200);
    expect(observations.json().data).toEqual([]);
    const absentPatient = await app.inject({ method: "POST", url: "/api/encounters", payload: { ...base, patientId: randomUUID() } });
    expect(absentPatient.statusCode).toBe(404);
  });

  it("resolves concurrent duplicate creates with exactly one success", async () => {
    const payload = { ...patient, identifier: `${run}-race` };
    const responses = await Promise.all([1, 2].map(() => app.inject({ method: "POST", url: "/api/patients", payload })));
    expect(responses.map((response) => response.statusCode).sort()).toEqual([201, 409]);
    for (const response of responses) if (response.statusCode === 201) ids.push(response.json().id);
  });

  it("returns the consistent envelope for validation, malformed JSON, unknown routes, and invalid IDs", async () => {
    const responses = [
      await app.inject({ method: "POST", url: "/api/patients", payload: { ...patient, givenName: "" } }),
      await app.inject({ method: "POST", url: "/api/patients", payload: "{", headers: { "content-type": "application/json" } }),
      await app.inject("/api/patients/not-a-uuid"),
      await app.inject("/api/patients?birthDateFrom=2001-01-01&birthDateTo=2000-01-01"),
      await app.inject("/api/missing"),
    ];
    expect(responses.map((response) => response.statusCode)).toEqual([400, 400, 400, 400, 404]);
    for (const response of responses) expect(response.json()).toEqual({
      error: { code: expect.any(String), message: expect.any(String), fields: expect.any(Object), requestId: expect.any(String) },
    });
  });
});
