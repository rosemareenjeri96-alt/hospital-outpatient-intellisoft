CREATE TABLE patients (
    id uuid PRIMARY KEY,
    identifier varchar(64) NOT NULL UNIQUE,
    given_name varchar(100) NOT NULL,
    family_name varchar(100) NOT NULL,
    birth_date date NOT NULL,
    gender varchar(16) NOT NULL CHECK (gender IN ('male', 'female', 'other', 'unknown'))
);

-- Prefix searches use lower(column) LIKE 'prefix%' with matching expression indexes.
CREATE INDEX patients_family_search_idx ON patients (lower(family_name) text_pattern_ops);
CREATE INDEX patients_given_search_idx ON patients (lower(given_name) text_pattern_ops);
CREATE INDEX patients_birth_date_idx ON patients (birth_date);

CREATE TABLE encounters (
    id uuid PRIMARY KEY,
    patient_id uuid NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    start_time timestamptz NOT NULL,
    end_time timestamptz,
    encounter_class varchar(16) NOT NULL
        CHECK (encounter_class IN ('ambulatory', 'emergency', 'inpatient', 'virtual')),
    CHECK (end_time IS NULL OR end_time >= start_time)
);

CREATE INDEX encounters_patient_start_idx ON encounters (patient_id, start_time DESC, id);

CREATE TABLE observations (
    id uuid PRIMARY KEY,
    patient_id uuid NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    encounter_id uuid,
    code varchar(100) NOT NULL,
    value text NOT NULL,
    effective_date_time timestamptz NOT NULL,
    CONSTRAINT observations_encounter_fk FOREIGN KEY (encounter_id)
        REFERENCES encounters(id) ON DELETE RESTRICT
);

CREATE INDEX observations_patient_effective_idx
    ON observations (patient_id, effective_date_time DESC, id);
