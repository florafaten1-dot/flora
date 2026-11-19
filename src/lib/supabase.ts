import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://iwnqkzgdudepjqoqcfpq.supabase.co';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

if (!supabaseAnonKey && import.meta.env.DEV) {
  console.warn(
    'Flora Faten Store Notice: VITE_SUPABASE_ANON_KEY is not configured. Supabase requests will fail until the key is provided.'
  );
}

// Client-side Supabase instance configured with public anonymous key ONLY.
// CRITICAL: Never include or expose the service_role key in frontend code.
export const supabase = createClient(
  supabaseUrl,
  supabaseAnonKey || 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
  supabaseAnonKey &&
  supabaseAnonKey !== 'placeholder-anon-key'
);
