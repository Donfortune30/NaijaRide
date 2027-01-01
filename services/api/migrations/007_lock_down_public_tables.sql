-- The API connects with a server-side database role. Public Supabase
-- Data API roles must not read or mutate application tables directly.
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'users',
    'vehicles',
    'service_requests',
    'service_request_events',
    'otp_challenges',
    'trip_live_locations',
    'vehicle_documents',
    'service_pricing'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', table_name);
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS service_pricing_updated_by_idx
  ON public.service_pricing(updated_by);
