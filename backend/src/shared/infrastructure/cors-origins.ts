const REQUIRED_ORIGINS = ['https://matriculajpc.online', 'https://matricula.matriculajpc.online'];

export interface CorsOptionsForApplication {
  origin: (origin: string | undefined, callback: (error: Error | null, allowed?: boolean) => void) => void;
  methods: string[];
  allowedHeaders: string[];
  credentials: false;
  maxAge: number;
}

/**
 * Builds a strict browser-origin allowlist. CORS_ORIGINS accepts comma-separated
 * origins only (no paths, credentials, wildcards, or opaque URLs).
 */
export function resolveCorsOrigins(configuredOrigins?: string): ReadonlySet<string> {
  const origins = new Set(REQUIRED_ORIGINS);

  for (const rawOrigin of configuredOrigins?.split(',') ?? []) {
    const origin = rawOrigin.trim();
    if (!origin) continue;

    let parsed: URL;
    try {
      parsed = new URL(origin);
    } catch {
      throw new Error('CORS_ORIGINS must contain valid HTTP or HTTPS origins.');
    }

    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      parsed.origin !== origin ||
      parsed.username ||
      parsed.password
    ) {
      throw new Error('CORS_ORIGINS must contain exact HTTP or HTTPS origins without paths or credentials.');
    }

    origins.add(origin);
  }

  return origins;
}

export function createCorsOptions(configuredOrigins?: string): CorsOptionsForApplication {
  const allowedOrigins = resolveCorsOrigins(configuredOrigins);
  return {
    origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin)),
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key'],
    credentials: false,
    maxAge: 600,
  };
}
