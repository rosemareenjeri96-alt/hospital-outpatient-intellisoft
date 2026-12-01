import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { api, ApiError } from "./api.ts";
import type { Encounter, EncounterInput, Page, Patient, PatientInput } from "../shared/types.ts";

function useResource<T>(path: string) {
  const [state, setState] = useState<{ data?: T; loading: boolean; error?: string }>({ loading: true });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState({ loading: true });
    api<T>(path, { signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setState({ data, loading: false }); },
      (error: Error) => { if (!controller.signal.aborted) setState({ error: error.message, loading: false }); },
    );
    return () => controller.abort();
  }, [path, attempt]);
  return { ...state, retry: () => setAttempt((value) => value + 1) };
}

function ErrorNotice({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="notice error" role="alert">{message} {retry && <button className="text-button" onClick={retry}>Try again</button>}</div>;
}

function Field({ label, name, errors, children }: {
  label: string; name: string; errors?: Record<string, string[]>; children: ReactNode;
}) {
  return <div className="field">
    <label htmlFor={name}>{label}</label>{children}
    {errors?.[name] && <span id={`${name}-error`} className="field-error">{errors[name].join(" ")}</span>}
  </div>;
}

function Pager({ pagination, onPage }: { pagination: Page<unknown>["pagination"]; onPage: (page: number) => void }) {
  const { page, pageSize, total } = pagination;
  return <div className="pager">
    <span>{total === 0 ? "0 records" : `${(page - 1) * pageSize + 1}-${Math.min(page * pageSize, total)} of ${total}`}</span>
    <div><button className="secondary small" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <button className="secondary small" disabled={page * pageSize >= total} onClick={() => onPage(page + 1)}>Next</button></div>
  </div>;
}

function SearchScreen() {
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const resource = useResource<Page<Patient>>(`/patients?${query}&page=${page}`);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  // Search errors use the same field envelope as registration.
  const [searchError, setSearchError] = useState("");
  const [searching, setSearching] = useState(false);

  async function search(event: FormEvent) {
    event.preventDefault();
    setErrors({});
    setSearchError("");
    setSearching(true);
    const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value.trim()));
    try {
      // Fetch here to preserve field errors; list loading also covers pagination.
      await api<Page<Patient>>(`/patients?${params}&page=1`);
      setPage(1);
      setQuery(params.toString());
      resource.retry();
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : "Search failed.");
      if (error instanceof ApiError) setErrors(error.fields);
    } finally { setSearching(false); }
  }

  return <>
    <div className="page-heading"><div><p className="eyebrow">PATIENT REGISTER</p><h1>Find the person.<br /><span>Continue their care.</span></h1>
      <p className="subtitle">Search patient records and pick up where the last visit left off.</p></div>
      <a className="button" href="#/patients/new">+ Register patient</a></div>
    <section className="card search-card" aria-labelledby="search-title">
      <div className="section-heading"><h2 id="search-title">Search patients</h2><span className="tag">RECORDS WORKSPACE</span></div>
      <form onSubmit={search} noValidate>
        <div className="form-grid search-grid">
          {[["family", "Family name", "text"], ["given", "Given name", "text"], ["identifier", "Patient identifier", "text"], ["birthDate", "Exact birth date", "date"], ["birthDateFrom", "Born on or after", "date"], ["birthDateTo", "Born on or before", "date"]].map(([name, label, type]) =>
            <Field key={name} name={name} label={label} errors={errors}>
              <input id={name} type={type} value={filters[name] ?? ""} placeholder={type === "text" ? `Enter ${label.toLowerCase()}` : undefined}
                aria-invalid={Boolean(errors[name])} aria-describedby={errors[name] ? `${name}-error` : undefined}
                onChange={(event) => setFilters({ ...filters, [name]: event.target.value })} />
            </Field>)}
        </div>
        <div className="form-footer"><p className="hint">Names match from the start, ignoring case. Identifier matches exactly. Use an exact date or an inclusive range.</p>
          <div className="actions"><button type="button" className="secondary" onClick={() => { setFilters({}); setQuery(""); setPage(1); setErrors({}); setSearchError(""); }}>Clear</button>
            <button disabled={searching} type="submit">{searching ? "Searching..." : "Search patients"}</button></div></div>
      </form>
      {searchError && <ErrorNotice message={searchError} />}
    </section>
    <section className="card" aria-labelledby="results-title">
      <div className="section-heading"><h2 id="results-title">Patient records</h2><span className="muted">{resource.data?.pagination.total ?? "-"} found</span></div>
      {(resource.loading || searching) && <p className="empty" role="status">Loading patient records...</p>}
      {resource.error && <ErrorNotice message={resource.error} retry={resource.retry} />}
      {!resource.loading && !searching && resource.data && <>
        {resource.data.data.length === 0 ? <div className="empty"><h3>No patients found</h3><p>Try a different search or register a new patient.</p><a href="#/patients/new">Register patient</a></div> :
          <div className="table-scroll"><table><thead><tr><th>Patient</th><th>Identifier</th><th>Birth date</th><th>Gender</th><th><span className="sr-only">Action</span></th></tr></thead>
            <tbody>{resource.data.data.map((patient) => <tr key={patient.id}>
              <td><a className="patient-name" href={`#/patients/${patient.id}`}>{patient.familyName}, {patient.givenName}</a></td>
              <td><span className="identifier">{patient.identifier}</span></td><td>{patient.birthDate}</td><td className="capitalize">{patient.gender}</td>
              <td><a aria-label={`Open ${patient.givenName} ${patient.familyName}`} href={`#/patients/${patient.id}`}>Open record &rarr;</a></td>
            </tr>)}</tbody></table></div>}
        <Pager pagination={resource.data.pagination} onPage={setPage} />
      </>}
    </section>
    <p className="privacy-note">Confidential by nature. Use synthetic data only in this demonstration.</p>
  </>;
}

function PatientForm({ patient, saved }: { patient?: Patient; saved: (message: string, path: string) => void }) {
  const [values, setValues] = useState<PatientInput>(patient ? {
    identifier: patient.identifier, givenName: patient.givenName, familyName: patient.familyName, birthDate: patient.birthDate, gender: patient.gender,
  } : { identifier: "", givenName: "", familyName: "", birthDate: "", gender: "unknown" });
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setErrors({}); setError("");
    try {
      const result = await api<Patient>(patient ? `/patients/${patient.id}` : "/patients", {
        method: patient ? "PUT" : "POST", body: JSON.stringify(values),
      });
      saved(patient ? "Patient details updated." : "Patient registered successfully.", `#/patients/${result.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save patient.");
      if (cause instanceof ApiError) setErrors(cause.fields);
    } finally { setBusy(false); }
  }
  return <>
    <a className="back-link" href={patient ? `#/patients/${patient.id}` : "#/"}>&larr; {patient ? "Back to patient" : "Patient register"}</a>
    <div className="page-heading"><div><p className="eyebrow">PATIENT REGISTRATION</p><h1>{patient ? "Edit patient" : "A new care journey."}</h1>
      <p className="subtitle">Start with the essentials. All fields are required.</p></div></div>
    <section className="card narrow"><div className="section-heading"><h2>Patient information</h2><span className="tag">DEMOGRAPHICS</span></div>
      <form onSubmit={submit} noValidate>
        {error && <ErrorNotice message={error} />}
        <div className="form-grid">
          {(["givenName", "familyName", "identifier", "birthDate"] as const).map((name) =>
            <Field key={name} name={name} label={{ givenName: "Given name", familyName: "Family name", identifier: "Patient identifier", birthDate: "Birth date" }[name]} errors={errors}>
              <input id={name} type={name === "birthDate" ? "date" : "text"} required maxLength={name === "identifier" ? 64 : 100}
                value={values[name]} aria-invalid={Boolean(errors[name])} aria-describedby={errors[name] ? `${name}-error` : undefined}
                onChange={(event) => setValues({ ...values, [name]: event.target.value })} />
            </Field>)}
          <Field label="Gender" name="gender" errors={errors}>
            <select id="gender" value={values.gender} aria-invalid={Boolean(errors.gender)} onChange={(event) => setValues({ ...values, gender: event.target.value as PatientInput["gender"] })}>
              <option value="unknown">Unknown</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option>
            </select>
          </Field>
        </div>
        <p className="hint">Use the hospital's unique patient identifier. A duplicate identifier cannot be registered.</p>
        <div className="form-footer"><a href={patient ? `#/patients/${patient.id}` : "#/"}>Cancel</a><button type="submit" disabled={busy}>{busy ? "Saving..." : patient ? "Save changes" : "Register patient"}</button></div>
      </form>
    </section>
  </>;
}

function PatientDetails({ patient }: { patient: Patient }) {
  const [page, setPage] = useState(1);
  const encounters = useResource<Page<Encounter>>(`/patients/${patient.id}/encounters?page=${page}`);
  return <>
    <a className="back-link" href="#/">&larr; Patient register</a>
    <div className="page-heading"><div><p className="eyebrow">PATIENT RECORD</p><h1>{patient.givenName} {patient.familyName}</h1><p className="subtitle">One patient. A connected history of care.</p></div>
      <a className="button secondary" href={`#/patients/${patient.id}/edit`}>Edit patient</a></div>
    <section className="card demographics"><dl>
      <div><dt>Patient identifier</dt><dd className="identifier">{patient.identifier}</dd></div>
      <div><dt>Birth date</dt><dd>{patient.birthDate}</dd></div>
      <div><dt>Gender</dt><dd className="capitalize">{patient.gender}</dd></div>
      <div><dt>Record ID</dt><dd className="record-id">{patient.id}</dd></div>
    </dl></section>
    <section className="card"><div className="section-heading"><div><h2>Encounter history</h2><p className="hint">Most recent first. Times shown in your local timezone.</p></div>
      <a className="button" href={`#/patients/${patient.id}/encounters/new`}>+ Add encounter</a></div>
      {encounters.loading && <p className="empty" role="status">Loading encounters...</p>}
      {encounters.error && <ErrorNotice message={encounters.error} retry={encounters.retry} />}
      {encounters.data && <>
        {encounters.data.data.length === 0 ? <div className="empty"><h3>No encounters yet</h3><p>Record the first visit to begin this patient's clinical history.</p></div> :
          <ol className="timeline">{encounters.data.data.map((encounter) => <li key={encounter.id}>
            <span className="timeline-dot" /><div><span className="tag capitalize">{encounter.encounterClass}</span><h3>{new Date(encounter.start).toLocaleString()}</h3>
              <p>{encounter.end ? `Ended ${new Date(encounter.end).toLocaleString()}` : "Ongoing encounter"}</p></div>
            <span className={`status-pill ${encounter.end ? "" : "active"}`}>{encounter.end ? "Completed" : "In progress"}</span>
          </li>)}</ol>}
        <Pager pagination={encounters.data.pagination} onPage={setPage} />
      </>}
    </section>
  </>;
}

function localDateTime() {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function EncounterForm({ patient, saved }: { patient: Patient; saved: (message: string, path: string) => void }) {
  const [values, setValues] = useState({ start: localDateTime(), end: "", encounterClass: "ambulatory" as EncounterInput["encounterClass"] });
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function iso(value: string) {
    return value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : value;
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setErrors({}); setError("");
    try {
      await api<Encounter>("/encounters", {
        method: "POST",
        body: JSON.stringify({ patientId: patient.id, start: iso(values.start), end: values.end ? iso(values.end) : null, encounterClass: values.encounterClass }),
      });
      saved("Encounter recorded successfully.", `#/patients/${patient.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to record encounter.");
      if (cause instanceof ApiError) setErrors(cause.fields);
    } finally { setBusy(false); }
  }
  return <>
    <a className="back-link" href={`#/patients/${patient.id}`}>&larr; Back to patient</a>
    <div className="page-heading"><div><p className="eyebrow">RECORD A VISIT</p><h1>Add encounter</h1><p className="subtitle">For {patient.givenName} {patient.familyName} &middot; {patient.identifier}</p></div></div>
    <section className="card narrow"><div className="section-heading"><h2>Encounter information</h2><span className="tag">NEW VISIT</span></div>
      <form onSubmit={submit} noValidate>
        {error && <ErrorNotice message={error} />}
        <div className="form-grid">
          {(["start", "end"] as const).map((name) => <Field key={name} name={name} label={name === "start" ? "Start date and time" : "End date and time (optional)"} errors={errors}>
            <input id={name} type="datetime-local" value={values[name]} required={name === "start"}
              aria-invalid={Boolean(errors[name])} aria-describedby={errors[name] ? `${name}-error` : undefined}
              onChange={(event) => setValues({ ...values, [name]: event.target.value })} />
          </Field>)}
          <Field name="encounterClass" label="Encounter class" errors={errors}>
            <select id="encounterClass" value={values.encounterClass} onChange={(event) => setValues({ ...values, encounterClass: event.target.value as EncounterInput["encounterClass"] })}>
              <option value="ambulatory">Ambulatory / outpatient</option><option value="emergency">Emergency</option><option value="inpatient">Inpatient</option><option value="virtual">Virtual</option>
            </select>
          </Field>
        </div>
        <p className="hint">Enter times in your local timezone. Leave the end empty for an ongoing encounter.</p>
        <div className="form-footer"><a href={`#/patients/${patient.id}`}>Cancel</a><button disabled={busy} type="submit">{busy ? "Saving..." : "Record encounter"}</button></div>
      </form>
    </section>
  </>;
}

function PatientRoute({ id, action, saved }: { id: string; action?: string; saved: (message: string, path: string) => void }) {
  const resource = useResource<Patient>(`/patients/${encodeURIComponent(id)}`);
  if (resource.loading) return <p className="empty" role="status">Loading patient...</p>;
  if (resource.error) return <><a href="#/">&larr; Patient register</a><ErrorNotice message={resource.error} retry={resource.retry} /></>;
  if (!resource.data) return null;
  if (action === "edit") return <PatientForm patient={resource.data} saved={saved} />;
  if (action === "encounters") return <EncounterForm patient={resource.data} saved={saved} />;
  return <PatientDetails patient={resource.data} />;
}

export function App() {
  const [hash, setHash] = useState(window.location.hash || "#/");
  const [flash, setFlash] = useState("");
  useEffect(() => {
    const changed = () => setHash(window.location.hash || "#/");
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  function saved(message: string, path: string) { setFlash(message); window.location.hash = path; }
  const parts = hash.replace(/^#\/?/, "").split("/");
  let screen: ReactNode;
  if (parts[0] === "") screen = <SearchScreen />;
  else if (parts[0] === "patients" && parts[1] === "new") screen = <PatientForm saved={saved} />;
  else if (parts[0] === "patients" && parts[1]) screen = <PatientRoute id={parts[1]} action={parts[2]} saved={saved} />;
  else screen = <ErrorNotice message="Page not found. Use Patient register to return to search." />;
  return <div className="app-shell">
    <aside className="sidebar"><a className="brand" href="#/"><span className="brand-mark">+</span><span>care<span className="brand-light">register</span><small>OUTPATIENT WORKSPACE</small></span></a>
      <p className="nav-label">WORKSPACE</p><nav aria-label="Main navigation"><a className={hash === "#/" || hash === "" ? "selected" : ""} href="#/"><span aria-hidden="true">&#9638;</span> Patient register</a>
        <a className={hash === "#/patients/new" ? "selected" : ""} href="#/patients/new"><span aria-hidden="true">+</span> Register patient</a></nav>
      <div className="sidebar-footer"><span className="demo-dot" /> Practical demonstration<p>Synthetic records only.<br />Not for clinical use.</p></div>
    </aside>
    <div className="workspace"><header className="topbar"><span>Hospital / <strong>Outpatient department</strong></span><span className="workspace-badge">RECORDS &amp; CLINICAL CARE</span></header>
      <main id="main-content">{flash && <div className="notice success" role="status">{flash}<button className="text-button" onClick={() => setFlash("")} aria-label="Dismiss notification">&times;</button></div>}
        <div key={hash}>{screen}</div></main>
      <footer className="footer">Care Register <span>A clearer record. A better next visit.</span></footer>
    </div>
  </div>;
}
