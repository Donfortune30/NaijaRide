# NaijaRide API
Express/TypeScript API. Configure `DATABASE_URL`, apply SQL migrations in `migrations/` to PostgreSQL 16 with PostGIS, then run `npm run dev --workspace @naijaride/api`.

- `GET /health` reports API process health.
- `POST /v1/requests` validates and persists a ride/haul request with pickup and destination coordinates.
- `GET /v1/requests/:id` retrieves request status.

Requests return 503 when no database is configured; the API never pretends a request was saved. Authentication/authorization must be added before exposing customer IDs or operational endpoints publicly. Fare quoting and driver dispatch are not yet enabled.
