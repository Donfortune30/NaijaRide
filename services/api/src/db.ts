import { Pool } from "pg";

// Supabase's managed pooler may present a certificate chain that is not
// trusted by the Node runtime. Keep TLS encryption enabled while allowing
// that managed pooler certificate; never disable TLS itself.
export const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl:
        process.env.DATABASE_SSL === "true"
          ? { rejectUnauthorized: false }
          : undefined,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    })
  : null;
