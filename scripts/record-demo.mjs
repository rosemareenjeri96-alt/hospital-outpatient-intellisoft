import { chromium } from "playwright";
import { mkdir, rename } from "node:fs/promises";

await mkdir("docs/demo", { recursive: true });
const browser = await chromium.launch({
  headless: true,
  ...(process.platform === "win32" ? { channel: "msedge" } : {}),
  slowMo: 180,
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  recordVideo: { dir: "docs/demo", size: { width: 1440, height: 1000 } },
});
const page = await context.newPage();
const video = page.video();
const identifier = `DEMO-${Date.now().toString().slice(-8)}`;
// Pauses here are intentional reading time for the silent screen recording.
const pause = () => page.waitForTimeout(2000);
const failures = [];
page.on("pageerror", (error) => failures.push(error.message));

try {
  await page.goto(process.env.DEMO_URL ?? "http://127.0.0.1:8080");
  await page.getByRole("heading", { name: "Patient records", exact: true }).waitFor();
  await pause();
  await page.getByRole("link", { name: "+ Register patient", exact: true }).click();
  await page.getByLabel("Given name", { exact: true }).fill("Amina");
  await page.getByLabel("Family name", { exact: true }).fill("Otieno");
  await page.getByLabel("Patient identifier", { exact: true }).fill(identifier);
  await page.getByLabel("Birth date", { exact: true }).fill("1994-06-15");
  await page.getByLabel("Gender", { exact: true }).selectOption("female");
  await pause();
  await page.getByRole("button", { name: "Register patient", exact: true }).click();
  await page.getByRole("heading", { name: "Amina Otieno", exact: true }).waitFor();
  await pause();
  await page.getByRole("link", { name: "Patient register", exact: true }).click();
  await page.getByLabel("Patient identifier", { exact: true }).fill(identifier);
  await page.getByRole("button", { name: "Search patients", exact: true }).click();
  await page.getByRole("link", { name: "Otieno, Amina", exact: true }).waitFor();
  await pause();
  await page.getByRole("link", { name: "Otieno, Amina", exact: true }).click();
  await page.getByRole("link", { name: "+ Add encounter", exact: true }).click();
  await page.getByLabel("Start date and time", { exact: true }).fill("2026-01-10T09:00");
  await page.getByLabel("End date and time (optional)", { exact: true }).fill("2026-01-10T08:00");
  await page.getByRole("button", { name: "Record encounter", exact: true }).click();
  await page.getByText("End must be on or after start.", { exact: true }).waitFor();
  if (await page.getByLabel("End date and time (optional)").getAttribute("aria-invalid") !== "true") {
    throw new Error("Encounter validation was not attached to its field.");
  }
  await pause();
  await page.getByLabel("End date and time (optional)", { exact: true }).fill("2026-01-10T10:00");
  await page.getByRole("button", { name: "Record encounter", exact: true }).click();
  await page.getByText("Completed", { exact: true }).waitFor();
  await pause();
  await page.getByRole("link", { name: "Edit patient", exact: true }).click();
  await page.getByLabel("Given name", { exact: true }).fill("Amina Demo");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await page.getByRole("heading", { name: "Amina Demo Otieno", exact: true }).waitFor();
  await pause();
  if (failures.length) throw new Error(`Browser errors: ${failures.join("; ")}`);
} finally {
  await context.close();
  await browser.close();
}
if (!video) throw new Error("The browser did not produce a video.");
const source = await video.path();
await rename(source, "docs/demo/patient-workflow.webm");
console.log(`Recorded register/search/details/encounter/validation/edit against the API (${identifier}).`);
