import { describe, expect, it } from 'vitest'

import {
  buildOAuthConsentPath,
  buildOAuthLoginPath,
  describeOAuthScope,
  describeRedirectTarget,
  getInitials,
  getSafeRedirectPath,
  isMissingSessionError,
  isSafeOAuthRedirectUrl,
  isSafeWebUrl,
  isSameRedirectTarget,
  normalizeAuthorizationId,
  parseOAuthScopes,
} from '@/lib/oauth/consent'

describe('OAuth consent helpers', () => {
  describe('parseOAuthScopes', () => {
    it('splits, trims and de-duplicates the space-separated scope string', () => {
      expect(parseOAuthScopes('  openid  email\temail profile ')).toEqual([
        'openid',
        'email',
        'profile',
      ])
    })

    it('returns an empty list for a missing scope', () => {
      expect(parseOAuthScopes(undefined)).toEqual([])
      expect(parseOAuthScopes(null)).toEqual([])
      expect(parseOAuthScopes('   ')).toEqual([])
    })
  })

  describe('describeOAuthScope', () => {
    it('maps the standard OAuth scopes to plain language', () => {
      expect(describeOAuthScope('email')).toMatchObject({
        scope: 'email',
        title: 'Your email address',
      })
      expect(describeOAuthScope('profile').description).toContain('profile picture')
    })

    it('keeps unknown scopes visible instead of silently dropping them', () => {
      const description = describeOAuthScope('notes:write')

      expect(description.scope).toBe('notes:write')
      expect(description.title).toContain('notes:write')
    })
  })

  describe('normalizeAuthorizationId', () => {
    it('trims a valid id', () => {
      expect(normalizeAuthorizationId('  abc-123  ')).toBe('abc-123')
    })

    it('rejects empty, oversized and control-character values', () => {
      expect(normalizeAuthorizationId('')).toBeNull()
      expect(normalizeAuthorizationId('   ')).toBeNull()
      expect(normalizeAuthorizationId('x'.repeat(2049))).toBeNull()
      expect(normalizeAuthorizationId('abc\n123')).toBeNull()
    })
  })

  describe('path builders', () => {
    it('encodes the authorization id exactly once', () => {
      const id = 'a b&c'
      const consentPath = buildOAuthConsentPath(id)

      expect(consentPath).toBe('/oauth/consent?authorization_id=a%20b%26c')
      expect(buildOAuthLoginPath(id)).toBe(
        `/login?redirect=${encodeURIComponent(consentPath)}`,
      )
    })
  })

  describe('getSafeRedirectPath', () => {
    it('keeps same-origin paths with queries and hashes', () => {
      expect(getSafeRedirectPath('/oauth/consent?authorization_id=abc#step')).toBe(
        '/oauth/consent?authorization_id=abc#step',
      )
      expect(getSafeRedirectPath('/dashboard')).toBe('/dashboard')
    })

    it('falls back for absolute and protocol-relative URLs', () => {
      expect(getSafeRedirectPath('https://evil.example/steal')).toBe('/dashboard')
      expect(getSafeRedirectPath('//evil.example/steal')).toBe('/dashboard')
      expect(getSafeRedirectPath('/\\evil.example')).toBe('/dashboard')
    })

    it('falls back when path normalisation produces a protocol-relative path', () => {
      expect(getSafeRedirectPath('/..//evil.example')).toBe('/dashboard')
    })

    it('falls back for malformed or control-character input', () => {
      expect(getSafeRedirectPath('/bad\npath')).toBe('/dashboard')
      expect(getSafeRedirectPath('/%E0%A4%A')).toBe('/dashboard')
      expect(getSafeRedirectPath(null)).toBe('/dashboard')
    })

    it('supports a custom fallback', () => {
      expect(getSafeRedirectPath('https://evil.example', '/login')).toBe('/login')
    })
  })

  describe('URL safety', () => {
    it('only treats http(s) URLs as safe web links', () => {
      expect(isSafeWebUrl('https://app.example/callback')).toBe(true)
      expect(isSafeWebUrl('http://localhost:3000/callback')).toBe(true)
      expect(isSafeWebUrl('javascript:alert(1)')).toBe(false)
      expect(isSafeWebUrl('/relative')).toBe(false)
    })

    it('blocks executable redirect schemes but allows native app schemes', () => {
      expect(isSafeOAuthRedirectUrl('https://app.example/callback')).toBe(true)
      expect(isSafeOAuthRedirectUrl('com.mindviz.notes://oauth/callback')).toBe(true)
      expect(isSafeOAuthRedirectUrl('javascript:alert(1)')).toBe(false)
      expect(isSafeOAuthRedirectUrl('data:text/html,hi')).toBe(false)
      expect(isSafeOAuthRedirectUrl('file:///etc/passwd')).toBe(false)
      expect(isSafeOAuthRedirectUrl('not a url')).toBe(false)
    })

    it('requires the redirect result to match the registered URI', () => {
      expect(
        isSameRedirectTarget(
          'https://app.example/callback?code=123&state=abc',
          'https://app.example/callback',
        ),
      ).toBe(true)
      expect(
        isSameRedirectTarget(
          'https://evil.example/callback?code=123',
          'https://app.example/callback',
        ),
      ).toBe(false)
      expect(
        isSameRedirectTarget('http://app.example/callback', 'https://app.example/callback'),
      ).toBe(false)
      expect(
        isSameRedirectTarget(
          'com.mindviz.notes://oauth/callback?code=123',
          'com.mindviz.notes://oauth/callback',
        ),
      ).toBe(true)
    })

    it('renders a compact destination label', () => {
      expect(describeRedirectTarget('https://app.example/auth/callback')).toBe('app.example')
      expect(describeRedirectTarget('http://localhost:3000/callback')).toBe('localhost:3000')
      expect(describeRedirectTarget(undefined)).toBe('the application')
    })
  })

  describe('getInitials', () => {
    it('uses the first and last word', () => {
      expect(getInitials('Acme Notes')).toBe('AN')
      expect(getInitials('  Linear  ')).toBe('L')
      expect(getInitials('')).toBe('?')
      expect(getInitials(null)).toBe('?')
    })
  })

  describe('isMissingSessionError', () => {
    it('recognises missing sessions and 401 responses', () => {
      expect(isMissingSessionError({ name: 'AuthSessionMissingError' })).toBe(true)
      expect(isMissingSessionError({ status: 401 })).toBe(true)
      expect(isMissingSessionError({ code: 'session_not_found' })).toBe(true)
      expect(isMissingSessionError({ message: 'Auth session missing!' })).toBe(true)
      expect(isMissingSessionError({ status: 400, message: 'Invalid request' })).toBe(false)
      expect(isMissingSessionError(null)).toBe(false)
    })
  })
})
