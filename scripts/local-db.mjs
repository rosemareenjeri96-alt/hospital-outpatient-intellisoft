import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";

// Development credentials only; bind to loopback and never use this for patient data.
const database = new EmbeddedPostgres({
  databaseDir: ".postgres",
  user: "outpatient",
  password: "outpatient",
  port: 54329,
  persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
});

await database.initialise();
await database.start();
const client = new pg.Client({
  connectionString: "postgres://outpatient:outpatient@127.0.0.1:54329/postgres",
});
try {
  await client.connect();
  for (const name of ["outpatient", "outpatient_test"]) {
    const result = await client.query("SELECT 1 FROM pg_database WHERE datname=$1", [name]);
    if (!result.rowCount) await client.query(`CREATE DATABASE ${name}`);
  }
} finally {
  await client.end();
}
console.log("PostgreSQL ready on 127.0.0.1:54329. Press Ctrl+C to stop.");
async function stop() {
  await database.stop();
  process.exit(0);
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
// Keep the owner process alive while PostgreSQL serves requests.
setInterval(() => {}, 60_000);
