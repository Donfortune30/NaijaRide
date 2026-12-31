# NaijaRide

NaijaRide is an independent Nigerian mobility and e-hauling platform.

## Product surfaces
- `apps/mobile`: Expo / React Native passenger, driver, and haul workflows.
- `apps/admin`: Next.js operations console.
- `services/api`: TypeScript API for identity, trip lifecycle, dispatch, and logistics.
- `infra`: deployment and local development configuration.

## Engineering principles
- Nigeria-first defaults (NGN, +234 phone numbers).
- Role-based access and auditable operations.
- No storage of raw card data.
- External providers are adapters; credentials are environment-only.
- Location, payment, SMS, and map providers remain configurable and must be provisioned separately before production use.

## Current status
Foundation phase. No live dispatch, payments, SMS, map routing, or production deployment is claimed until provider credentials, integration tests, and deployment checks are completed.

## Local prerequisites
Node.js 20+, npm 10+, and PostgreSQL 16 with PostGIS for full geospatial functionality.

See the service and app READMEs as those workspaces are delivered.
