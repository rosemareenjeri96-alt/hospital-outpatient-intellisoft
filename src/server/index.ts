import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fastifyStatic from "@fastify/static";
import { buildApp } from "./app.ts";
import { createPool, databaseUrl } from "./db.ts";
import { migrate } from "./migrate.ts";

const pool = createPool(databaseUrl());
// Disable automatic URL logging: query strings may contain patient names.
const app = buildApp(pool);
const port = Number(process.env.PORT ?? 8080);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be between 1 and 65535.");
const root = fileURLToPath(new URL("../../dist/client/", import.meta.url));

try {
  await migrate(pool);
  if (existsSync(root)) {
    await app.register(fastifyStatic, { root });
  }
  await app.listen({ port, host: process.env.HOST ?? "127.0.0.1" });
  console.log(`Outpatient service listening on port ${port}.`);
} catch (error) {
  console.error("Service startup failed:", error instanceof Error ? error.message : "Unknown error");
  await app.close();
  await pool.end();
  process.exitCode = 1;
}

async function shutdown() {
  await app.close();
  await pool.end();
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
