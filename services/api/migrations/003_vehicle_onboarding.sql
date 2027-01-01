ALTER TABLE vehicles
  ADD COLUMN IF NOT EXISTS make varchar(80),
  ADD COLUMN IF NOT EXISTS model varchar(80),
  ADD COLUMN IF NOT EXISTS colour varchar(40),
  ADD COLUMN IF NOT EXISTS manufacture_year smallint,
  ADD COLUMN IF NOT EXISTS driver_license_number varchar(80),
  ADD COLUMN IF NOT EXISTS insurance_policy_number varchar(100),
  ADD COLUMN IF NOT EXISTS review_note varchar(500),
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES users(id);
CREATE INDEX IF NOT EXISTS vehicles_review_queue_idx ON vehicles(verification_status, submitted_at DESC);
