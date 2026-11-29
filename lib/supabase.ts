import { createClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

/**
 * Public Supabase credentials. `NEXT_PUBLIC_*` variables are inlined at build
 * time, so a build machine needs them set as build-time environment variables
 * (see README → Cloudflare Deployment).
 *
 * Builds without them — CI, or a Pages/Workers build whose environment
 * variable is still missing — must still be able to prerender the shell.
 * `createClient` throws "supabaseUrl is required." on an empty URL, which
 * aborted the whole build in `/_not-found`. Fall back to a reserved,
 * non-routable placeholder instead and warn, so the build stays green and the
 * runtime error names the actual problem.
 */
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()

/** `https://*.invalid` is reserved by RFC 2606 and can never resolve. */
const PLACEHOLDER_URL = 'https://supabase.invalid'
const PLACEHOLDER_ANON_KEY = 'missing-anon-key'

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey)

if (!isSupabaseConfigured) {
  console.warn(
    '[supabase] NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY are not set. ' +
      'Auth and sync will fail until they are configured as build-time environment variables.',
  )
}

export const supabase = createClient<Database>(
  supabaseUrl || PLACEHOLDER_URL,
  supabaseAnonKey || PLACEHOLDER_ANON_KEY,
)
