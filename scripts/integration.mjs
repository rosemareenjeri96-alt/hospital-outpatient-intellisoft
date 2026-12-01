import { spawn } from "node:child_process";
import EmbeddedPostgres from "embedded-postgres";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

let database;
let directory;
try {
  if (!process.env.TEST_DATABASE_URL) {
    directory = await mkdtemp(join(tmpdir(), "outpatient-test-"));
    database = new EmbeddedPostgres({
      databaseDir: join(directory, "data"),
      user: "test",
      password: "test",
      port: 54339,
      persistent: false,
      initdbFlags: ["--encoding=UTF8", "--locale=C"],
    });
    await database.initialise();
    await database.start();
    await database.createDatabase("outpatient_test");
    process.env.TEST_DATABASE_URL = "postgres://test:test@127.0.0.1:54339/outpatient_test";
  }
  const child = spawn(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "--config", "vitest.integration.config.ts"], {
    stdio: "inherit",
    env: process.env,
  });
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", resolve);
  });
  process.exitCode = code ?? 1;
} finally {
  if (database) await database.stop();
  if (directory) await rm(directory, { recursive: true, force: true });
}
