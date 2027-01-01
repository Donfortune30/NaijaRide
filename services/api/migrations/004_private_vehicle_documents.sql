-- Private partner KYC documents. Access is mediated by the API using a server-side
-- Supabase service key; no anon/authenticated Storage policies are created.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'naijaride-private-documents',
  'naijaride-private-documents',
  false,
  8388608,
  ARRAY['image/jpeg','image/png','application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 8388608,
  allowed_mime_types = ARRAY['image/jpeg','image/png','application/pdf'];

CREATE TABLE IF NOT EXISTS vehicle_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  document_type varchar(32) NOT NULL CHECK (document_type IN ('driver_license','insurance','vehicle_registration')),
  object_path text NOT NULL UNIQUE,
  mime_type varchar(80) NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','application/pdf')),
  file_size_bytes integer NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 8388608),
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(vehicle_id, document_type)
);
CREATE INDEX IF NOT EXISTS vehicle_documents_owner_idx ON vehicle_documents(owner_id, uploaded_at DESC);
ALTER TABLE vehicle_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON vehicle_documents FROM anon, authenticated;
