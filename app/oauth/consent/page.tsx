import type { Metadata } from 'next'
import { Suspense } from 'react'

import OAuthConsentLoading from '@/components/oauth/OAuthConsentLoading'
import OAuthConsentScreen from '@/components/oauth/OAuthConsentScreen'

export const metadata: Metadata = {
  title: 'Authorization request · MindViz Notes',
  description: 'Review an application’s request to access your MindViz Notes account.',
  robots: {
    index: false,
    follow: false,
  },
}

/**
 * Supabase OAuth 2.1 server authorization UI.
 *
 * Configure `/oauth/consent` as the Authorization Path under
 * Authentication → OAuth Server in the Supabase dashboard. Supabase then
 * redirects clients here with `?authorization_id=…`.
 */
export default function OAuthConsentPage() {
  return (
    <Suspense fallback={<OAuthConsentLoading />}>
      <OAuthConsentScreen />
    </Suspense>
  )
}
