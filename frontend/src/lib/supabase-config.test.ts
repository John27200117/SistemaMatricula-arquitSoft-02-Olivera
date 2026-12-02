import { describe, expect, it } from 'vitest';
import { resolveSupabaseBrowserConfig } from './supabase-config';

describe('resolveSupabaseBrowserConfig', () => {
  it('rechaza configuración ausente sin requerir red', () => {
    expect(resolveSupabaseBrowserConfig(undefined, undefined)).toMatchObject({
      config: null,
      error: expect.stringContaining('VITE_SUPABASE_URL'),
    });
  });

  it('acepta URL y publishable key configuradas', () => {
    expect(resolveSupabaseBrowserConfig(' https://example.supabase.co ', ' public-test-key ')).toEqual({
      config: { url: 'https://example.supabase.co', publishableKey: 'public-test-key' },
      error: null,
    });
  });
});
