import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { resolveSupabaseBrowserConfig } from './supabase-config';

const { config, error } = resolveSupabaseBrowserConfig(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
);

export const supabaseConfigurationError = error;

export const supabase: SupabaseClient | null =
  config
    ? createClient(config.url, config.publishableKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      })
    : null;
