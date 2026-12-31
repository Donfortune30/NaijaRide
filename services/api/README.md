# NaijaRide API
TypeScript/Express API. Apply SQL migrations in order to PostgreSQL 16 with PostGIS, configure the environment, then run `npm install` and `npm run dev --workspace @naijaride/api`.

## Authentication and roles
- Public customer/driver/haulier registration uses Nigerian +234 phone OTP through Termii.
- Operations sign-in has a separate OTP request route that only sends to an existing active admin/support account.
- OTPs are HMAC-hashed, single-use, five-minute expiry, five attempts, and database-backed throttling.
- JWT access tokens are short-lived and checked for issuer, audience, role and account state.
- Public registration cannot create admin/support accounts. Driver and haulier accounts start pending.
- Ride/haul requests are protected and customer ownership is derived from the token.

## Operations API
- `POST /v1/admin/auth/otp/request`: requests an operations OTP without revealing whether a phone number is registered.
- `GET /v1/admin/overview`: active operations roles only; returns account and request counts.

Required secrets: `JWT_SECRET` and `OTP_HASH_SECRET` (at least 32 characters each), `TERMII_API_KEY`, `TERMII_SENDER_ID`, and `DATABASE_URL`. Without database/provider configuration the API fails closed.
