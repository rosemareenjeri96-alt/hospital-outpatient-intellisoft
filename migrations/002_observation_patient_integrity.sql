ALTER TABLE encounters ADD CONSTRAINT encounters_id_patient_unique UNIQUE (id, patient_id);
ALTER TABLE observations DROP CONSTRAINT observations_encounter_fk;
ALTER TABLE observations ADD CONSTRAINT observations_encounter_patient_fk
    FOREIGN KEY (encounter_id, patient_id) REFERENCES encounters(id, patient_id) ON DELETE RESTRICT;
