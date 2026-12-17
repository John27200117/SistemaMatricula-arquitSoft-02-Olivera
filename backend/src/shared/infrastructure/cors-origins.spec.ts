import { createCorsOptions, resolveCorsOrigins } from './cors-origins.js';

describe('resolveCorsOrigins', () => {
  it('always permits the institutional origin and permits configured Pages origins', () => {
    const origins = resolveCorsOrigins('https://demo-matricula.pages.dev, https://staging.example.edu');

    expect(origins.has('https://matricula.matriculajpc.online')).toBe(true);
    expect(origins.has('https://matriculajpc.online')).toBe(true);
    expect(origins.has('https://demo-matricula.pages.dev')).toBe(true);
    expect(origins.has('https://staging.example.edu')).toBe(true);
  });

  it('does not permit arbitrary or unconfigured origins', () => {
    const origins = resolveCorsOrigins('https://demo-matricula.pages.dev');

    expect(origins.has('https://attacker.example')).toBe(false);
  });

  it('applies the allowlist to browser requests and permits the configured preflight contract', async () => {
    const options = createCorsOptions('https://demo-matricula.pages.dev');
    const check = (origin: string | undefined) => new Promise<boolean>((resolve, reject) => {
      options.origin(origin, (error, allowed) => error ? reject(error) : resolve(Boolean(allowed)));
    });

    expect(options.credentials).toBe(false);
    expect(options.allowedHeaders).toContain('Authorization');
    expect(options.allowedHeaders).toContain('Idempotency-Key');
    expect(options.methods).toContain('OPTIONS');
    await expect(check('https://matriculajpc.online')).resolves.toBe(true);
    await expect(check('https://demo-matricula.pages.dev')).resolves.toBe(true);
    await expect(check('https://attacker.example')).resolves.toBe(false);
    await expect(check(undefined)).resolves.toBe(true);
  });

  it.each([
    'https://example.edu/path',
    'https://user:password@example.edu',
    'file://example.edu',
    '*',
  ])('rejects an invalid CORS origin configuration: %s', (value) => {
    expect(() => resolveCorsOrigins(value)).toThrow(/CORS_ORIGINS/);
  });
});
