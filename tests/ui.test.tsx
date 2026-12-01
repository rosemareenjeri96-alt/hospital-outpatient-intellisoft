// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/client/App.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.location.hash = ""; });
const example = { id: "11111111-1111-4111-8111-111111111111", identifier: "TEST-001", givenName: "Amina", familyName: "Otieno", birthDate: "2000-02-29", gender: "female" };
function json(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }); }

describe("patient interface", () => {
  it("searches the API and displays results rather than hard-coded records", async () => {
    window.location.hash = "#/";
    const fetch = vi.fn().mockResolvedValue(json({ data: [], pagination: { page: 1, pageSize: 20, total: 0 } }));
    vi.stubGlobal("fetch", fetch);
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText("No patients found")).toBeInTheDocument();
    fetch.mockImplementation(() => Promise.resolve(json({ data: [example], pagination: { page: 1, pageSize: 20, total: 1 } })));
    await user.type(screen.getByLabelText("Family name"), "Oti");
    await user.click(screen.getByRole("button", { name: "Search patients" }));
    expect(await screen.findByText("Otieno, Amina")).toBeInTheDocument();
    expect(fetch.mock.calls.some(([url]) => String(url).includes("family=Oti"))).toBe(true);
  });

  it("maps a duplicate identifier API error to the correct registration field", async () => {
    window.location.hash = "#/patients/new";
    const fetch = vi.fn().mockResolvedValue(json({
      error: { code: "DUPLICATE_IDENTIFIER", message: "Duplicate patient.", fields: { identifier: ["Identifier already registered."] }, requestId: "test-request" },
    }, 409));
    vi.stubGlobal("fetch", fetch);
    const user = userEvent.setup();
    render(<App />);
    await user.type(screen.getByLabelText("Given name"), "Amina");
    await user.type(screen.getByLabelText("Family name"), "Otieno");
    await user.type(screen.getByLabelText("Patient identifier"), "TEST-001");
    await user.type(screen.getByLabelText("Birth date"), "2000-02-29");
    await user.click(screen.getByRole("button", { name: "Register patient" }));
    expect(await screen.findByText("Identifier already registered.")).toBeInTheDocument();
    expect(screen.getByLabelText("Patient identifier")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Patient identifier")).toHaveAccessibleDescription("Identifier already registered.");
    expect(screen.getByLabelText("Given name")).toHaveAttribute("aria-invalid", "false");
    await waitFor(() => expect(screen.getByRole("button", { name: "Register patient" })).toBeEnabled());
  });

  it("shows a recoverable connection error", async () => {
    window.location.hash = "#/";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("network offline")));
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Cannot reach the service");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
