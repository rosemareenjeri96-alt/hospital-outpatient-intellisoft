import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { z, ZodError } from "zod";
import { buildPatientFilter } from "./search.ts";
import { encounterSchema, idSchema, paginationSchema, patientSchema, searchSchema } from "./validation.ts";

class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: Record<string, string[]>;

  constructor(
    status: number,
    code: string,
    message: string,
    fields: Record<string, string[]> = {},
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const patientColumns = 'id, identifier, given_name AS "givenName", family_name AS "familyName", birth_date::text AS "birthDate", gender';
const encounterColumns = 'id, patient_id AS "patientId", start_time AS start, end_time AS "end", encounter_class AS "encounterClass"';
const idParams = z.object({ id: idSchema });
const missing = (resource: string) => new HttpError(404, "NOT_FOUND", `${resource} not found.`);

export function buildApp(pool: Pool, logger = false): FastifyInstance {
  const app = Fastify({ logger, bodyLimit: 64 * 1024 });

  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("Cache-Control", "no-store");
    reply.header("X-Content-Type-Options", "nosniff");
    return payload;
  });

  app.setErrorHandler((error, request, reply) => {
    const errorCode = error && typeof error === "object" && "code" in error && typeof error.code === "string" ? error.code : undefined;
    const statusCode = error && typeof error === "object" && "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : undefined;
    let status = 500;
    let code = "INTERNAL_ERROR";
    let message = "An unexpected error occurred. Please try again.";
    let fields: Record<string, string[]> = {};
    if (error instanceof ZodError) {
      status = 400;
      code = "VALIDATION_ERROR";
      message = "Please correct the highlighted fields.";
      for (const issue of error.issues) {
        const key = issue.path.join(".") || "_form";
        (fields[key] ??= []).push(issue.message);
      }
    } else if (error instanceof HttpError) {
      ({ status, code, message, fields } = error);
    } else if (errorCode === "23505") {
      status = 409;
      code = "DUPLICATE_IDENTIFIER";
      message = "A patient with this identifier already exists.";
      fields = { identifier: [message] };
    } else if (errorCode === "23503") {
      status = 409;
      code = "RELATED_RECORDS";
      message = "This change conflicts with related records. Refresh the patient and try again.";
    } else if (statusCode && statusCode >= 400 && statusCode < 500) {
      status = statusCode;
      code = status === 415 ? "UNSUPPORTED_MEDIA_TYPE" : "INVALID_REQUEST";
      message = status === 415 ? "Send JSON with Content-Type: application/json." : "The request could not be read. Check the URL and JSON body.";
    }
    // Do not log request bodies, patient identifiers, or database error details.
    if (status === 500) request.log.error({ requestId: request.id, code: errorCode }, "Request failed");
    reply.code(status).send({ error: { code, message, fields, requestId: request.id } });
  });

  app.setNotFoundHandler((_request, reply) => {
    reply.code(404).send({
      error: { code: "NOT_FOUND", message: "Route not found.", fields: {}, requestId: _request.id },
    });
  });

  async function requirePatient(id: string) {
    const result = await pool.query(`SELECT ${patientColumns} FROM patients WHERE id = $1`, [id]);
    if (!result.rows[0]) throw missing("Patient");
    return result.rows[0];
  }

  app.get("/api/health", async () => {
    await pool.query("SELECT 1");
    return { status: "ok" };
  });

  app.post("/api/patients", async (request, reply) => {
    const data = patientSchema.parse(request.body);
    const result = await pool.query(
      `INSERT INTO patients (id, identifier, given_name, family_name, birth_date, gender)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${patientColumns}`,
      [randomUUID(), data.identifier, data.givenName, data.familyName, data.birthDate, data.gender],
    );
    return reply.code(201).header("Location", `/api/patients/${result.rows[0].id}`).send(result.rows[0]);
  });

  app.get("/api/patients", async (request) => {
    const search = searchSchema.parse(request.query);
    const { where, values } = buildPatientFilter(search);
    const [records, count] = await Promise.all([
      pool.query(
        `SELECT ${patientColumns} FROM patients ${where}
         ORDER BY lower(family_name), lower(given_name), id
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, search.pageSize, (search.page - 1) * search.pageSize],
      ),
      pool.query(`SELECT count(*)::int AS total FROM patients ${where}`, values),
    ]);
    return { data: records.rows, pagination: { page: search.page, pageSize: search.pageSize, total: count.rows[0].total } };
  });

  app.get("/api/patients/:id", async (request) => requirePatient(idParams.parse(request.params).id));

  app.put("/api/patients/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const data = patientSchema.parse(request.body);
    const result = await pool.query(
      `UPDATE patients SET identifier=$2, given_name=$3, family_name=$4, birth_date=$5, gender=$6
       WHERE id=$1 RETURNING ${patientColumns}`,
      [id, data.identifier, data.givenName, data.familyName, data.birthDate, data.gender],
    );
    if (!result.rows[0]) throw missing("Patient");
    return result.rows[0];
  });

  app.delete("/api/patients/:id", async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const result = await pool.query("DELETE FROM patients WHERE id=$1 RETURNING id", [id]);
    if (!result.rowCount) throw missing("Patient");
    return reply.code(204).send();
  });

  app.post("/api/encounters", async (request, reply) => {
    const data = encounterSchema.parse(request.body);
    await requirePatient(data.patientId);
    const result = await pool.query(
      `INSERT INTO encounters (id, patient_id, start_time, end_time, encounter_class)
       VALUES ($1,$2,$3,$4,$5) RETURNING ${encounterColumns}`,
      [randomUUID(), data.patientId, data.start, data.end, data.encounterClass],
    );
    return reply.code(201).header("Location", `/api/encounters/${result.rows[0].id}`).send(result.rows[0]);
  });

  app.get("/api/encounters/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const result = await pool.query(`SELECT ${encounterColumns} FROM encounters WHERE id=$1`, [id]);
    if (!result.rows[0]) throw missing("Encounter");
    return result.rows[0];
  });

  app.put("/api/encounters/:id", async (request) => {
    const { id } = idParams.parse(request.params);
    const data = encounterSchema.parse(request.body);
    const current = await pool.query("SELECT patient_id FROM encounters WHERE id=$1", [id]);
    if (!current.rows[0]) throw missing("Encounter");
    if (current.rows[0].patient_id !== data.patientId) {
      throw new HttpError(409, "PATIENT_IMMUTABLE", "An encounter cannot be moved to another patient.", {
        patientId: ["Patient cannot be changed after an encounter is created."],
      });
    }
    const result = await pool.query(
      `UPDATE encounters SET start_time=$2, end_time=$3, encounter_class=$4 WHERE id=$1 RETURNING ${encounterColumns}`,
      [id, data.start, data.end, data.encounterClass],
    );
    if (!result.rows[0]) throw missing("Encounter");
    return result.rows[0];
  });

  app.delete("/api/encounters/:id", async (request, reply) => {
    const { id } = idParams.parse(request.params);
    const result = await pool.query("DELETE FROM encounters WHERE id=$1 RETURNING id", [id]);
    if (!result.rowCount) throw missing("Encounter");
    return reply.code(204).send();
  });

  app.get("/api/patients/:id/encounters", async (request) => {
    const { id } = idParams.parse(request.params);
    const { page, pageSize } = paginationSchema.strict().parse(request.query);
    await requirePatient(id);
    const [records, count] = await Promise.all([
      pool.query(`SELECT ${encounterColumns} FROM encounters WHERE patient_id=$1 ORDER BY start_time DESC, id LIMIT $2 OFFSET $3`, [id, pageSize, (page - 1) * pageSize]),
      pool.query("SELECT count(*)::int AS total FROM encounters WHERE patient_id=$1", [id]),
    ]);
    return { data: records.rows, pagination: { page, pageSize, total: count.rows[0].total } };
  });

  app.get("/api/patients/:id/observations", async (request) => {
    const { id } = idParams.parse(request.params);
    const { page, pageSize } = paginationSchema.strict().parse(request.query);
    await requirePatient(id);
    const [records, count] = await Promise.all([
      pool.query(
        `SELECT id, patient_id AS "patientId", encounter_id AS "encounterId", code, value,
         effective_date_time AS "effectiveDateTime" FROM observations
         WHERE patient_id=$1 ORDER BY effective_date_time DESC, id LIMIT $2 OFFSET $3`,
        [id, pageSize, (page - 1) * pageSize],
      ),
      pool.query("SELECT count(*)::int AS total FROM observations WHERE patient_id=$1", [id]),
    ]);
    return { data: records.rows, pagination: { page, pageSize, total: count.rows[0].total } };
  });

  return app;
}
