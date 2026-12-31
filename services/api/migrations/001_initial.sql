CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 full_name varchar(160) NOT NULL,
 phone_e164 varchar(20) UNIQUE NOT NULL,
 email varchar(254) UNIQUE,
 role varchar(24) NOT NULL CHECK (role IN ('customer','driver','haulier','admin','support')),
 account_status varchar(20) NOT NULL DEFAULT 'pending' CHECK (account_status IN ('pending','active','suspended','closed')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS vehicles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES users(id),
 category varchar(80) NOT NULL,
 registration_number varchar(32) UNIQUE NOT NULL,
 capacity_kg numeric(12,2),
 verification_status varchar(20) NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending','approved','rejected')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS service_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer_id uuid REFERENCES users(id),
 service_type varchar(12) NOT NULL CHECK (service_type IN ('ride','haul')),
 status varchar(24) NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','quoted','accepted','driver_assigned','arriving','in_progress','completed','cancelled','disputed')),
 pickup_label varchar(240) NOT NULL,
 destination_label varchar(240) NOT NULL,
 pickup_lat double precision NOT NULL CHECK (pickup_lat BETWEEN -90 AND 90),
 pickup_lng double precision NOT NULL CHECK (pickup_lng BETWEEN -180 AND 180),
 destination_lat double precision NOT NULL CHECK (destination_lat BETWEEN -90 AND 90),
 destination_lng double precision NOT NULL CHECK (destination_lng BETWEEN -180 AND 180),
 vehicle_category varchar(80),
 notes varchar(1000),
 scheduled_at timestamptz,
 assigned_driver_id uuid REFERENCES users(id),
 estimated_fare_kobo bigint CHECK (estimated_fare_kobo >= 0),
 currency char(3) NOT NULL DEFAULT 'NGN',
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS service_requests_status_created_idx ON service_requests(status,created_at DESC);
CREATE INDEX IF NOT EXISTS service_requests_customer_created_idx ON service_requests(customer_id,created_at DESC);
CREATE TABLE IF NOT EXISTS service_request_events (
 id bigserial PRIMARY KEY,
 request_id uuid NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE,
 actor_id uuid REFERENCES users(id),
 from_status varchar(24),
 to_status varchar(24) NOT NULL,
 note varchar(500),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS request_events_request_created_idx ON service_request_events(request_id,created_at);
