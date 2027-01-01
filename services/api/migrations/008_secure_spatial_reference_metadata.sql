ALTER TABLE public.spatial_ref_sys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.spatial_ref_sys FROM anon, authenticated;
GRANT SELECT ON TABLE public.spatial_ref_sys TO anon, authenticated;
CREATE POLICY spatial_ref_sys_public_read
  ON public.spatial_ref_sys
  FOR SELECT
  TO anon, authenticated
  USING (true);