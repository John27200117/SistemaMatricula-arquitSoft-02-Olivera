export interface SupabaseBrowserConfig {
  url: string;
  publishableKey: string;
}

export function resolveSupabaseBrowserConfig(
  url: string | undefined,
  publishableKey: string | undefined,
): { config: SupabaseBrowserConfig | null; error: string | null } {
  const normalizedUrl = url?.trim();
  const normalizedKey = publishableKey?.trim();
  if (!normalizedUrl || !normalizedKey) {
    return {
      config: null,
      error: 'Configura VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY en frontend/.env y reinicia Vite.',
    };
  }
  return { config: { url: normalizedUrl, publishableKey: normalizedKey }, error: null };
}
