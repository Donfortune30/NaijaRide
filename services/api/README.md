# NaijaRide API
TypeScript/Express API. Configure the environment, apply SQL migrations in order to PostgreSQL 16 with PostGIS, then run `npm install` and `npm run dev --workspace @naijaride/api`.

## Authentication
- `POST /v1/auth/otp/request`: validates Nigerian +234 mobile numbers and sends a five-minute OTP through Termii.
- `POST /v1/auth/otp/verify`: consumes an OTP once, creates a customer/driver/haulier account, and issues a one-hour JWT.
- `GET /v1/auth/me`: returns the authenticated account.
- OTPs are HMAC-hashed, expire after five minutes, allow at most five verification attempts, and request throttling is enforced in PostgreSQL.
- Public registration cannot create admin or support accounts. Driver/haulier accounts start pending; customer accounts start active.
- Protected request creation derives customer identity from the JWT, never from client-supplied customer IDs. Request reads are ownership-scoped or restricted to operations roles.

Required production secrets: JWT_SECRET and OTP_HASH_SECRET (each at least 32 characters), plus TERMII_API_KEY and TERMII_SENDER_ID. Without a database or SMS provider, the API fails closed and returns 503; no fake OTP is generated or exposed.
