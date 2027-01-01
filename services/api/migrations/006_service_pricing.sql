CREATE TABLE IF NOT EXISTS public.service_pricing (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_type text NOT NULL CHECK (service_type IN ('ride','haul')),
  vehicle_category text NOT NULL CHECK (vehicle_category IN ('standard','van','pickup','truck','flatbed')),
  base_fare_kobo bigint NOT NULL CHECK (base_fare_kobo >= 0),
  per_km_kobo bigint NOT NULL CHECK (per_km_kobo >= 0),
  minimum_fare_kobo bigint NOT NULL CHECK (minimum_fare_kobo >= 0),
  is_active boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT service_pricing_service_category_unique UNIQUE (service_type, vehicle_category)
);

ALTER TABLE public.service_pricing ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.service_pricing FROM anon, authenticated;
