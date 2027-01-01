CREATE TABLE IF NOT EXISTS safety_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES service_requests(id) ON DELETE RESTRICT,
  reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  category varchar(32) NOT NULL CHECK (category IN ('emergency','safety_concern','accident','harassment','vehicle_issue','other')),
  description varchar(1500) NOT NULL,
  latitude double precision CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  status varchar(24) NOT NULL DEFAULT 'open' CHECK (status IN ('open','investigating','resolved','false_alarm')),
  assigned_to uuid REFERENCES users(id),
  resolution_note varchar(1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX IF NOT EXISTS safety_incidents_status_created_idx ON safety_incidents(status,created_at DESC);
CREATE INDEX IF NOT EXISTS safety_incidents_request_idx ON safety_incidents(request_id,created_at DESC);
ALTER TABLE public.safety_incidents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.safety_incidents FROM anon, authenticated;
