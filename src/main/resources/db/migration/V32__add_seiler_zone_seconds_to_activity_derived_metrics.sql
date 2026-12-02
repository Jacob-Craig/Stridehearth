-- V32: a Run's seconds of Moving Time in each of Seiler's three zones (#49), added up over 7 and 28 days for the
-- athlete's Polarized Load Focus when it is read. Placed against the Thresholds in force on the Run's date (heart rate
-- and LTHR when heart rate covers the Run, else Grade-Adjusted Pace and threshold pace), so they are Threshold-dependent
-- derived data and recomputed with the Training Load (ADR-0014).
-- All three are NULL for other sports, a Run without Grade-Adjusted Pace, a Run with no sample placed in a zone (no
-- usable Threshold), and on rows written before DERIVED_DATA_VERSION 12, which the recompute worker replaces.
ALTER TABLE activity_derived_metrics
    ADD COLUMN seiler_z1_seconds INT,
    ADD COLUMN seiler_z2_seconds INT,
    ADD COLUMN seiler_z3_seconds INT,
    ADD CONSTRAINT ck_seiler_zone_seconds_together CHECK (
        (seiler_z1_seconds IS NULL) = (seiler_z2_seconds IS NULL)
        AND (seiler_z1_seconds IS NULL) = (seiler_z3_seconds IS NULL)
    );
