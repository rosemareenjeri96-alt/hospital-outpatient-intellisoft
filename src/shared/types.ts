export type Gender = "male" | "female" | "other" | "unknown";
export type EncounterClass = "ambulatory" | "emergency" | "inpatient" | "virtual";

export interface PatientInput {
  identifier: string;
  givenName: string;
  familyName: string;
  birthDate: string;
  gender: Gender;
}

export interface Patient extends PatientInput {
  id: string;
}

export interface EncounterInput {
  patientId: string;
  start: string;
  end: string | null;
  encounterClass: EncounterClass;
}

export interface Encounter extends EncounterInput {
  id: string;
}

export interface Observation {
  id: string;
  patientId: string;
  encounterId: string | null;
  code: string;
  value: string;
  effectiveDateTime: string;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    fields: Record<string, string[]>;
    requestId: string;
  };
}

export interface Page<T> {
  data: T[];
  pagination: { page: number; pageSize: number; total: number };
}
