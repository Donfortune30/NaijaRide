CREATE TABLE IF NOT EXISTS otp_challenges (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 phone_e164 varchar(20) NOT NULL,
 code_hash char(64) NOT NULL,
 full_name varchar(160) NOT NULL,
 requested_role varchar(24) NOT NULL CHECK (requested_role IN ('customer','driver','haulier')),
 attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
 delivery_status varchar(12) NOT NULL CHECK (delivery_status IN ('pending','sent','failed')),
 expires_at timestamptz NOT NULL,
 consumed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS otp_phone_created_idx ON otp_challenges(phone_e164,created_at DESC);
CREATE INDEX IF NOT EXISTS otp_expiry_idx ON otp_challenges(expires_at);
