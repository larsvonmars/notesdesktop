/**
 * MindViz Notes — DSH Host plugin.
 *
 * Connects the agent to a MindViz Notes Supabase project through the project's
 * own Supabase OAuth 2.1 server (authorization code + PKCE, local loopback
 * redirect), stores the resulting grant in the DSH credential store, and
 * exposes read-only tools for notes, folders, tasks, calendar events and
 * learning decks/cards. Every data request runs through PostgREST with the
 * user's OAuth access token, so the project's Row Level Security policies are
 * the only authorization authority.
 *
 * Secrets are never written to configuration: the OAuth client credentials and
 * the grant live in `ctx.credentials` records.
 *
 * This file deliberately imports only Node builtins. A locally linked bundle
 * resolves imports from its own directory, so importing shipped DSH packages
 * here would fail; the small tool-definition helper below builds the same JSON
 * Schema shape the model needs.
 */

import http from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'

/** Path on the loopback listener that Supabase redirects back to. */
const REDIRECT_PATH = '/oauth/callback'
/** Credential record holding the OAuth client id/secret. */
const CLIENT_RECORD = 'mindviz-notes/client'
/** Credential record holding the token grant. */
const GRANT_RECORD = 'mindviz-notes/grant'
/** Refresh this long before the access token actually expires. */
const REFRESH_SKEW_MS = 60_000

const DEFAULT_SUPABASE_URL = 'https://ntaaabnkzvmkamwtqqrz.supabase.co'
const DEFAULT_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im50YWFhYm5renZta2Ftd3RxcXJ6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjAzOTQyNjYsImV4cCI6MjA3NTk3MDI2Nn0.VmdOsYqePBi8SKNKKwIAyWv5OgOqPPD2XsHX0c0-pK4'
const DEFAULT_REDIRECT_PORT = 47823

export const name = 'mindviz-notes'
export const inject = ['tools', 'credentials']

/* ------------------------------------------------------------------ */
/* Small schema/tool helpers (replacing the shipped defineTool import)  */
/* ------------------------------------------------------------------ */

/** Compile one author-facing value node into a JSON Schema node. */
function compileValue(spec) {
  const node = {}
  if (spec.description) node.description = spec.description
  if (spec.type === 'json') {
    node.type = 'object'
    node.additionalProperties = true
    return node
  }
  node.type = spec.type
  if (Array.isArray(spec.enum)) node.enum = [...spec.enum]
  if (spec.type === 'array' && spec.items) node.items = compileValue(spec.items)
  if (spec.type === 'object') {
    const compiled = compileParameters(spec.properties || {})
    node.properties = compiled.properties
    node.required = compiled.required
    node.additionalProperties = spec.additionalProperties === true
  }
  return node
}

/** Compile one implicit parameter map into an object JSON Schema. */
function compileParameters(spec) {
  const properties = {}
  const required = []
  for (const [key, property] of Object.entries(spec)) {
    properties[key] = compileValue(property)
    if (property.required === true) required.push(key)
  }
  return { properties, required }
}

/** Validate one argument value against one compiled node. */
function validateValue(node, value, path) {
  if (value === undefined) return
  if (node.enum && !node.enum.includes(value)) {
    throw new Error(`${path} muss einer von ${node.enum.join(', ')} sein`)
  }
  switch (node.type) {
    case 'string':
      if (typeof value !== 'string') throw new Error(`${path} muss ein String sein`)
      break
    case 'integer':
      if (!Number.isInteger(value)) throw new Error(`${path} muss eine ganze Zahl sein`)
      break
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${path} muss eine Zahl sein`)
      break
    case 'boolean':
      if (typeof value !== 'boolean') throw new Error(`${path} muss true oder false sein`)
      break
    case 'array':
      if (!Array.isArray(value)) throw new Error(`${path} muss ein Array sein`)
      if (node.items) value.forEach((item, index) => validateValue(node.items, item, `${path}[${index}]`))
      break
    case 'object':
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new Error(`${path} muss ein Objekt sein`)
      }
      break
    default:
      break
  }
}

/** Validate one argument object against the compiled parameter schema. */
function validateArguments(schema, args) {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    throw new Error('Die Argumente müssen ein JSON-Objekt sein')
  }
  for (const key of schema.required) {
    if (args[key] === undefined) throw new Error(`Pflichtfeld fehlt: ${key}`)
  }
  for (const [key, node] of Object.entries(schema.properties)) {
    validateValue(node, args[key], key)
  }
}

/** Drop `undefined` and non-finite values so the result is lossless JSON. */
function toLossless(value) {
  if (Array.isArray(value)) return value.map(toLossless)
  if (value !== null && typeof value === 'object') {
    const result = {}
    for (const [key, item] of Object.entries(value)) {
      if (item === undefined) continue
      result[key] = toLossless(item)
    }
    return result
  }
  if (typeof value === 'number' && !Number.isFinite(value)) return null
  return value
}

/** Build a registry-ready tool definition from the compact schema DSL. */
function defineTool(options) {
  const compiled = compileParameters(options.parameters)
  const parameters = {
    type: 'object',
    properties: compiled.properties,
    ...(compiled.required.length > 0 ? { required: compiled.required } : {}),
    additionalProperties: false,
  }
  const output = {
    schema: compileValue(options.output.schema),
    render: options.output.render,
    ...(options.output.presentationMeta ? { presentationMeta: options.output.presentationMeta } : {}),
  }
  const definition = {
    name: options.name,
    description: options.description,
    parameters,
    output,
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.isConcurrencySafe ? { isConcurrencySafe: options.isConcurrencySafe } : {}),
    async execute(args, exec) {
      validateArguments({ properties: parameters.properties, required: parameters.required || [] }, args)
      return toLossless(await options.execute(args, exec))
    },
  }
  if (options.presentCall) definition.presentCall = options.presentCall
  if (options.presentResult) definition.presentResult = options.presentResult
  return definition
}

/* ------------------------------------------------------------------ */
/* Shared formatting helpers                                            */
/* ------------------------------------------------------------------ */

/** Escape a value for interpolation into the loopback HTML page. */
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Base64url-encode one buffer. */
function base64url(buffer) {
  return Buffer.from(buffer).toString('base64url')
}

/** A fresh PKCE verifier (43 URL-safe characters). */
function createCodeVerifier() {
  return base64url(randomBytes(32))
}

/** S256 PKCE challenge for one verifier. */
function createCodeChallenge(verifier) {
  return base64url(createHash('sha256').update(verifier).digest())
}

/** One opaque state value for CSRF protection. */
function createState() {
  return base64url(randomBytes(24))
}

/** Coerce a value to a positive integer or fall back. */
function positiveInteger(value, fallback, label) {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`mindviz-notes: ${label} must be a positive integer`)
  }
  return parsed
}

/** Clamp a numeric argument into an inclusive range. */
function clamp(value, min, max, fallback) {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(Math.max(Math.trunc(parsed), min), max)
}

/** Format an ISO timestamp for compact model-facing output. */
function formatTime(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  try {
    return date.toLocaleString('de-CH', { dateStyle: 'short', timeStyle: 'short' })
  } catch {
    return date.toISOString()
  }
}

/** Format an ISO timestamp as a date only. */
function formatDate(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  try {
    return date.toLocaleDateString('de-CH', { dateStyle: 'medium' })
  } catch {
    return date.toISOString().slice(0, 10)
  }
}

/** Decode the handful of HTML entities the editor emits. */
function decodeEntities(text) {
  return String(text)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
}

/** Convert the stored rich-text HTML into readable plain text. */
function htmlToText(html) {
  return decodeEntities(
    String(html)
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|section|article|li|h[1-6]|tr|blockquote|pre)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '- ')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Build a one-line excerpt from arbitrary note content. */
function excerpt(content, max = 220) {
  const text = /<[a-z][\s\S]*>/i.test(String(content)) ? htmlToText(content) : String(content ?? '')
  const collapsed = text.replace(/\s+/g, ' ').trim()
  return collapsed.length > max ? `${collapsed.slice(0, max)}…` : collapsed
}

/** Strip characters that would break a PostgREST `or=(...)` pattern. */
function sanitizeSearchTerm(value) {
  return String(value ?? '')
    .replace(/[,()*"\\%]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
}

/** Turn a PostgREST error body into a readable message. */
function restErrorMessage(status, text) {
  let detail = ''
  try {
    const parsed = JSON.parse(text)
    detail = parsed.message || parsed.error_description || parsed.error || ''
    if (parsed.hint) detail += ` (${parsed.hint})`
  } catch {
    detail = text.slice(0, 400)
  }
  return `Supabase REST ${status}${detail ? `: ${detail}` : ''}`
}

/** Upper bound on one note body written through the plugin. */
const MAX_WRITE_CHARS = 200_000

/** Parse one ISO-8601 value or throw a helpful error. */
function parseIso(value, label) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) throw new Error(`${label} ist kein gültiger ISO-8601-Zeitpunkt`)
  return date.toISOString()
}

/** Read a stored record's payload object. */
function payloadOf(record) {
  if (!record || typeof record !== 'object') return undefined
  if (record.kind !== 'grant') return undefined
  const payload = record.payload
  return payload && typeof payload === 'object' ? payload : undefined
}

/** Fetch the project's OAuth discovery metadata as a sanity check. */
async function fetchDiscovery(config, signal) {
  const base = String(config.supabaseUrl).replace(/\/+$/, '')
  const response = await fetch(`${base}/auth/v1/.well-known/oauth-authorization-server`, {
    signal,
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw new Error(`OAuth-Discovery antwortete mit HTTP ${response.status}`)
  const metadata = await response.json()
  if (!metadata.authorization_endpoint || !metadata.token_endpoint) {
    throw new Error('OAuth-Discovery lieferte keine Authorization-/Token-Endpunkte')
  }
  return metadata
}

/** Open one URL in the user's default browser. */
function openInBrowser(url) {
  const platform = process.platform
  try {
    let command
    let args
    if (platform === 'darwin') {
      command = 'open'
      args = [url]
    } else if (platform === 'win32') {
      command = 'cmd'
      args = ['/c', 'start', '', url]
    } else {
      command = 'xdg-open'
      args = [url]
    }
    const child = spawn(command, args, { detached: true, stdio: 'ignore' })
    child.on('error', () => {})
    child.unref()
    return true
  } catch {
    return false
  }
}

/**
 * One OAuth client + local loopback listener + PostgREST accessor for the
 * configured MindViz Notes project.
 */
class MindVizClient {
  constructor(ctx, config) {
    this.ctx = ctx
    this.config = config
    this.server = null
    this.closeTimer = null
    this.pending = new Map()
    this.lastError = null
    this.refreshPromise = null
  }

  get baseUrl() {
    return String(this.config.supabaseUrl).replace(/\/+$/, '')
  }

  get redirectUri() {
    return `http://127.0.0.1:${this.config.redirectPort}${REDIRECT_PATH}`
  }

  /** Release the loopback listener when the plugin unloads. */
  dispose() {
    if (this.closeTimer) {
      clearTimeout(this.closeTimer)
      this.closeTimer = null
    }
    this.pending.clear()
    const server = this.server
    this.server = null
    if (server) {
      try {
        server.close()
      } catch {
        // Already closed.
      }
    }
  }

  async readClient() {
    return payloadOf(await this.ctx.credentials.readRecord(CLIENT_RECORD))
  }

  async hasClient() {
    const client = await this.readClient()
    return typeof client?.client_id === 'string' && client.client_id.length > 0
  }

  async readGrant() {
    return payloadOf(await this.ctx.credentials.readRecord(GRANT_RECORD))
  }

  async storeGrant(payload) {
    // The credential store serializes the payload as JSON and rejects
    // `undefined` members, which token responses routinely omit.
    const clean = toLossless(payload)
    await this.ctx.credentials.modifyRecord(GRANT_RECORD, async () => ({ kind: 'grant', payload: clean }))
  }

  async clearGrant() {
    await this.ctx.credentials.deleteRecord(GRANT_RECORD)
  }

  /** POST one form to the token endpoint, trying the configured client auth. */
  async tokenRequest(form) {
    const client = await this.readClient()
    if (!client?.client_id) {
      throw new Error('Kein OAuth-Client konfiguriert. Bitte zuerst `mindviz_configure` mit Client-ID und Secret ausführen.')
    }

    const attempt = async (headers, body) => {
      const response = await fetch(`${this.baseUrl}/auth/v1/oauth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
        body,
        signal: AbortSignal.timeout(this.config.requestTimeoutMs),
      })
      return { response, text: await response.text() }
    }

    let result
    if (typeof client.client_secret === 'string' && client.client_secret.length > 0) {
      const basic = Buffer.from(`${client.client_id}:${client.client_secret}`).toString('base64')
      result = await attempt({ Authorization: `Basic ${basic}` }, new URLSearchParams(form))
      // The registered token_endpoint_auth_method may be client_secret_post.
      if (!result.response.ok && result.response.status >= 400 && result.response.status < 500) {
        result = await attempt(
          {},
          new URLSearchParams({
            ...form,
            client_id: client.client_id,
            client_secret: client.client_secret,
          }),
        )
      }
    } else {
      result = await attempt({}, new URLSearchParams({ ...form, client_id: client.client_id }))
    }

    let data
    try {
      data = JSON.parse(result.text)
    } catch {
      data = null
    }
    if (!result.response.ok) {
      const detail =
        data?.error_description || data?.msg || data?.message || data?.error || result.text.slice(0, 300)
      throw new Error(`Token-Anfrage fehlgeschlagen (HTTP ${result.response.status})${detail ? `: ${detail}` : ''}`)
    }
    if (!data || typeof data.access_token !== 'string') {
      throw new Error('Token-Endpunkt lieferte keinen access_token')
    }
    return data
  }

  /** Exchange one authorization code and enrich the grant with user info. */
  async exchangeCode(code, verifier) {
    const data = await this.tokenRequest({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.redirectUri,
      code_verifier: verifier,
    })
    const grant = {
      access_token: data.access_token,
      refresh_token: typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
      token_type: data.token_type || 'bearer',
      scope: data.scope,
      expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000,
      obtained_at: new Date().toISOString(),
    }
    try {
      const info = await this.fetchUserinfo(grant.access_token)
      if (info && typeof info === 'object') {
        if (typeof info.email === 'string') grant.email = info.email
        if (typeof info.sub === 'string') grant.sub = info.sub
        if (typeof info.name === 'string') grant.name = info.name
      }
    } catch {
      // Userinfo is optional; the grant is still usable for PostgREST.
    }
    return grant
  }

  /** OIDC userinfo for the grant's access token. */
  async fetchUserinfo(token) {
    const response = await fetch(`${this.baseUrl}/auth/v1/oauth/userinfo`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(this.config.requestTimeoutMs),
    })
    if (!response.ok) throw new Error(`Userinfo antwortete mit HTTP ${response.status}`)
    return response.json()
  }

  /** Rotate the refresh token and store the new grant. */
  async refreshGrant(grant) {
    if (this.refreshPromise) return this.refreshPromise
    this.refreshPromise = (async () => {
      let data
      try {
        data = await this.tokenRequest({
          grant_type: 'refresh_token',
          refresh_token: grant.refresh_token,
        })
      } catch (error) {
        if (/invalid_grant|expired|revoked/i.test(String(error?.message))) {
          await this.clearGrant()
          throw new Error('Die MindViz-Notes-Verbindung ist abgelaufen oder wurde widerrufen. Bitte `mindviz_connect` erneut ausführen.')
        }
        throw error
      }
      const next = {
        ...grant,
        access_token: data.access_token,
        refresh_token: typeof data.refresh_token === 'string' ? data.refresh_token : grant.refresh_token,
        token_type: data.token_type || grant.token_type,
        scope: data.scope || grant.scope,
        expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000,
        refreshed_at: new Date().toISOString(),
      }
      await this.storeGrant(next)
      return next
    })().finally(() => {
      this.refreshPromise = null
    })
    return this.refreshPromise
  }

  /** Return a currently valid access token, refreshing when needed. */
  async accessToken() {
    const grant = await this.readGrant()
    if (!grant?.access_token) {
      throw new Error('Nicht mit MindViz Notes verbunden. Bitte zuerst `mindviz_connect` ausführen.')
    }
    const expiresAt = Number(grant.expires_at) || 0
    if (expiresAt - Date.now() > REFRESH_SKEW_MS) return grant.access_token
    if (!grant.refresh_token) {
      await this.clearGrant()
      throw new Error('Die MindViz-Notes-Sitzung ist abgelaufen. Bitte `mindviz_connect` erneut ausführen.')
    }
    const refreshed = await this.refreshGrant(grant)
    return refreshed.access_token
  }

  /** GET one PostgREST resource with the user's OAuth token. */
  async rest(table, params, init = {}) {
    const token = await this.accessToken()
    const url = new URL(`${this.baseUrl}/rest/v1/${table}`)
    for (const [key, value] of Object.entries(params ?? {})) {
      if (value === undefined || value === null || value === '') continue
      url.searchParams.set(key, String(value))
    }
    const response = await fetch(url, {
      ...init,
      headers: {
        apikey: this.config.anonKey,
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(this.config.requestTimeoutMs),
    })
    const text = await response.text()
    if (!response.ok) throw new Error(restErrorMessage(response.status, text))
    if (!text) return []
    try {
      return JSON.parse(text)
    } catch {
      throw new Error('Supabase REST lieferte keine gültige JSON-Antwort')
    }
  }

  /** POST one row and return the stored representation. */
  async insertRow(table, row) {
    const token = await this.accessToken()
    const response = await fetch(`${this.baseUrl}/rest/v1/${table}`, {
      method: 'POST',
      headers: {
        apikey: this.config.anonKey,
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify([toLossless(row)]),
      signal: AbortSignal.timeout(this.config.requestTimeoutMs),
    })
    const text = await response.text()
    if (!response.ok) throw new Error(restErrorMessage(response.status, text))
    const rows = text ? JSON.parse(text) : []
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new Error(`Supabase REST ${table}: Insert lieferte keine gespeicherte Zeile`)
    }
    return rows[0]
  }

  /** PATCH rows matched by filters and return the updated representation. */
  async updateRows(table, filters, patch) {
    const token = await this.accessToken()
    const url = new URL(`${this.baseUrl}/rest/v1/${table}`)
    for (const [key, value] of Object.entries(filters)) {
      if (value === undefined || value === null || value === '') continue
      url.searchParams.set(key, String(value))
    }
    const response = await fetch(url, {
      method: 'PATCH',
      headers: {
        apikey: this.config.anonKey,
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify(toLossless(patch)),
      signal: AbortSignal.timeout(this.config.requestTimeoutMs),
    })
    const text = await response.text()
    if (!response.ok) throw new Error(restErrorMessage(response.status, text))
    if (!text) return []
    return JSON.parse(text)
  }

  /** The signed-in user's UUID from the grant or the access-token claims. */
  async currentUserId() {
    const grant = await this.readGrant()
    if (typeof grant?.sub === 'string' && grant.sub) return grant.sub
    const token = await this.accessToken()
    const encoded = token.split('.')[1]
    if (encoded) {
      try {
        const claims = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
        if (typeof claims.sub === 'string' && claims.sub) return claims.sub
      } catch {
        // Fall through to the explicit error.
      }
    }
    throw new Error('Benutzer-ID nicht verfügbar. Bitte `mindviz_connect` erneut ausführen.')
  }

  /** Resolve the project that a folder belongs to. */
  async folderProjectId(folderId) {
    const rows = await this.rest('folders', { select: 'id,project_id', id: `eq.${folderId}`, limit: 1 })
    if (!rows.length) throw new Error(`Ordner ${folderId} wurde nicht gefunden`)
    return rows[0].project_id ?? null
  }

  /** Next note position inside one folder/project scope. */
  async nextNotePosition(folderId, projectId) {
    const rows = await this.rest('notes', {
      select: 'position',
      folder_id: folderId ? `eq.${folderId}` : 'is.null',
      project_id: projectId ? `eq.${projectId}` : 'is.null',
      order: 'position.desc',
      limit: 1,
    })
    return (Number(rows[0]?.position) || 0) + 1
  }

  /** Report a CAS miss with the current server version. */
  async conflictError(table, id, label) {
    const rows = await this.rest(table, { select: 'id,updated_at', id: `eq.${id}`, limit: 1 })
    if (!rows.length) throw new Error(`${label} ${id} wurde nicht gefunden`)
    throw new Error(
      `${label} wurde inzwischen geändert (aktuelles updated_at: ${rows[0].updated_at}). Bitte erneut lesen und mit diesem Wert wiederholen.`,
    )
  }

  /** Start the loopback listener once per plugin lifetime. */
  async ensureServer() {
    if (this.server) return
    const port = positiveInteger(this.config.redirectPort, DEFAULT_REDIRECT_PORT, 'redirectPort')
    const server = http.createServer((request, response) => {
      void this.handleCallback(request, response)
    })
    await new Promise((resolve, reject) => {
      const onError = (error) => {
        server.off('listening', onListening)
        if (error?.code === 'EADDRINUSE') {
          reject(
            new Error(
              `Port ${port} ist bereits belegt. Beende den belegenden Prozess oder ändere redirectPort und registriere die neue Callback-URI bei Supabase.`,
            ),
          )
          return
        }
        reject(error)
      }
      const onListening = () => {
        server.off('error', onError)
        resolve()
      }
      server.once('error', onError)
      server.once('listening', onListening)
      server.listen(port, '127.0.0.1')
    })
    this.server = server
    this.closeTimer = setTimeout(
      () => this.closeServer(),
      positiveInteger(this.config.loginTimeoutMs, 600_000, 'loginTimeoutMs'),
    )
    this.closeTimer.unref?.()
  }

  /** Close the loopback listener and cancel the login timeout. */
  closeServer() {
    if (this.closeTimer) {
      clearTimeout(this.closeTimer)
      this.closeTimer = null
    }
    const server = this.server
    this.server = null
    if (server) {
      try {
        server.close()
      } catch {
        // Already closed.
      }
    }
  }

  /** Answer one browser redirect, then exchange or report the result. */
  async handleCallback(request, response) {
    const port = positiveInteger(this.config.redirectPort, DEFAULT_REDIRECT_PORT, 'redirectPort')
    let url
    try {
      url = new URL(request.url || '/', `http://127.0.0.1:${port}`)
    } catch {
      this.respond(response, 400, 'Ungültige Anfrage', 'Die Callback-URL konnte nicht gelesen werden.')
      return
    }
    if (url.pathname !== REDIRECT_PATH) {
      this.respond(response, 404, 'Nicht gefunden', 'Diese Adresse ist kein OAuth-Callback.')
      return
    }

    const state = url.searchParams.get('state') || ''
    const pending = this.pending.get(state)
    if (!pending) {
      this.respond(
        response,
        400,
        'Anmeldung nicht erkannt',
        'Dieser Callback gehört zu keiner offenen Anmeldung. Starte die Verbindung erneut über das Plug-in.',
      )
      return
    }
    this.pending.delete(state)

    const oauthError = url.searchParams.get('error')
    if (oauthError) {
      const description = url.searchParams.get('error_description') || oauthError
      this.lastError = description
      this.respond(response, 400, 'Verbindung abgelehnt', escapeHtml(description))
      this.closeServer()
      return
    }

    const code = url.searchParams.get('code')
    if (!code) {
      this.lastError = 'Der Callback enthielt keinen authorization code.'
      this.respond(response, 400, 'Callback unvollständig', escapeHtml(this.lastError))
      this.closeServer()
      return
    }

    try {
      const grant = await this.exchangeCode(code, pending.verifier)
      await this.storeGrant(grant)
      this.lastError = null
      this.respond(
        response,
        200,
        'MindViz Notes ist verbunden',
        `Angemeldet als <strong>${escapeHtml(grant.email || 'dein Konto')}</strong>.<br>Du kannst dieses Fenster schließen und im Chat fortfahren.`,
      )
    } catch (error) {
      this.lastError = String(error?.message || error)
      this.respond(
        response,
        500,
        'Verbindung fehlgeschlagen',
        `${escapeHtml(this.lastError)}<br>Bitte starte die Verbindung im Chat erneut.`,
      )
    } finally {
      this.closeServer()
    }
  }

  /** Write one small HTML page to the user's browser. */
  respond(response, status, title, body) {
    const html = `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · MindViz Notes</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px;
         font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
         background: #0b1020; color: #e7ecf7; }
  main { max-width: 520px; width: 100%; padding: 32px; border-radius: 20px;
         background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.12);
         box-shadow: 0 20px 60px rgba(0,0,0,.35); }
  .dot { width: 40px; height: 40px; border-radius: 12px; margin-bottom: 20px;
         background: linear-gradient(135deg, #7c5cff, #21c7a8); }
  h1 { margin: 0 0 10px; font-size: 20px; letter-spacing: -.01em; }
  p { margin: 0; color: #b9c3d6; }
  @media (prefers-color-scheme: light) {
    body { background: #f6f7fb; color: #101828; }
    main { background: #fff; border-color: #e4e7ec; box-shadow: 0 20px 60px rgba(16,24,40,.12); }
    p { color: #475467; }
  }
</style>
</head>
<body>
<main>
  <div class="dot"></div>
  <h1>${escapeHtml(title)}</h1>
  <p>${body}</p>
</main>
</body>
</html>`
    response.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'",
    })
    response.end(html)
  }

  /** Build one authorization URL and remember its PKCE verifier. */
  async startLogin() {
    const client = await this.readClient()
    if (!client?.client_id) {
      throw new Error('Kein OAuth-Client konfiguriert. Bitte zuerst `mindviz_configure` ausführen.')
    }
    await this.ensureServer()
    this.pending.clear()

    const verifier = createCodeVerifier()
    const state = createState()
    this.pending.set(state, { verifier, createdAt: Date.now() })

    const url = new URL(`${this.baseUrl}/auth/v1/oauth/authorize`)
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('client_id', client.client_id)
    url.searchParams.set('redirect_uri', this.redirectUri)
    url.searchParams.set('state', state)
    url.searchParams.set('code_challenge', createCodeChallenge(verifier))
    url.searchParams.set('code_challenge_method', 'S256')
    url.searchParams.set('scope', this.config.scope)

    const opened = openInBrowser(url.toString())
    return { url: url.toString(), opened }
  }
}

/* ------------------------------------------------------------------ */
/* Model-facing renderers                                              */
/* ------------------------------------------------------------------ */

function truncateContent(content, maxChars) {
  if (content.length <= maxChars) return content
  return `${content.slice(0, maxChars)}\n… [Inhalt gekürzt: ${content.length - maxChars} Zeichen ausgelassen. max_chars erhöhen oder raw=true verwenden.]`
}

function renderStatus(value) {
  const lines = []
  if (value.connected) {
    lines.push(`MindViz Notes: verbunden${value.email ? ` als ${value.email}` : ''}.`)
    lines.push(
      `Token gültig: ${value.token_valid ? 'ja' : 'nein (wird beim nächsten Aufruf erneuert oder erfordert mindviz_connect)'}`,
    )
    if (value.expires_at) lines.push(`Läuft ab: ${formatTime(value.expires_at)}`)
    if (value.scope) lines.push(`Scopes: ${value.scope}`)
  } else {
    lines.push('MindViz Notes: nicht verbunden.')
    lines.push(
      value.client_configured
        ? 'OAuth-Client ist konfiguriert.'
        : 'OAuth-Client ist noch nicht konfiguriert (mindviz_configure).',
    )
    lines.push('Mit `mindviz_connect` anmelden.')
  }
  if (value.last_error) lines.push(`Letzter Fehler: ${value.last_error}`)
  lines.push(`Callback-URI: ${value.redirect_uri}`)
  return lines.join('\n')
}

function renderConfigure(value) {
  return [
    'MindViz-Notes-OAuth-Client gespeichert.',
    `Token-Authentifizierung: ${value.token_endpoint_auth_method}`,
    `Autorisierung: ${value.authorization_endpoint}`,
    `Token: ${value.token_endpoint}`,
    `Callback-URI: ${value.redirect_uri}`,
    'Nächster Schritt: `mindviz_connect` aufrufen und im Browser anmelden.',
  ].join('\n')
}

function renderConnect(value) {
  if (value.already_connected) {
    return `Bereits verbunden${value.email ? ` als ${value.email}` : ''}. Für eine neue Anmeldung mindviz_connect mit force=true aufrufen.`
  }
  return [
    value.browser_opened
      ? 'Browser geöffnet. Bitte dort anmelden und die Freigabe bestätigen.'
      : 'Bitte diese URL im Browser öffnen und die Freigabe bestätigen:',
    value.authorization_url,
    '',
    `Callback-URI: ${value.redirect_uri}`,
    'Danach `mindviz_status` aufrufen, um die Verbindung zu prüfen.',
  ].join('\n')
}

function renderDisconnect() {
  return 'MindViz-Notes-Anmeldung entfernt. Die Client-Zugangsdaten bleiben gespeichert.'
}

function renderNoteList(title, value) {
  if (!value.items?.length) return `${title}: keine Einträge gefunden.`
  const lines = [`${title} (${value.count}):`]
  for (const item of value.items) {
    const meta = [item.note_type, item.updated_at ? `geändert ${formatTime(item.updated_at)}` : undefined]
      .filter(Boolean)
      .join(' · ')
    lines.push(`- ${item.title || '(ohne Titel)'}${meta ? ` (${meta})` : ''}`)
    if (item.excerpt) lines.push(`  ${item.excerpt}`)
    lines.push(`  id: ${item.id}`)
  }
  return lines.join('\n')
}

function renderNote(value) {
  const lines = [`# ${value.title || '(ohne Titel)'}`]
  const meta = [
    value.note_type,
    value.updated_at ? `geändert ${formatTime(value.updated_at)}` : undefined,
    value.folder_id ? `Ordner ${value.folder_id}` : undefined,
    value.project_id ? `Projekt ${value.project_id}` : undefined,
  ].filter(Boolean)
  lines.push(meta.join(' · '))
  lines.push(`id: ${value.id}`)
  lines.push('')
  lines.push(value.content || '(leer)')
  if (value.truncated) lines.push(`\n[Hinweis: Inhalt bei ${value.content_chars} Zeichen gekürzt.]`)
  return lines.join('\n')
}

function renderFolderList(value) {
  if (!value.items?.length) return 'Keine Ordner gefunden.'
  const lines = [`Ordner (${value.count}):`]
  for (const item of value.items) {
    const parent = item.parent_id ? ` · Elternordner ${item.parent_id}` : ''
    const project = item.project_id ? ` · Projekt ${item.project_id}` : ''
    lines.push(`- ${item.name}${parent}${project}\n  id: ${item.id}`)
  }
  return lines.join('\n')
}

function renderTaskList(value) {
  if (!value.items?.length) return 'Keine Aufgaben im gewählten Filter gefunden.'
  const lines = [`Aufgaben (${value.count}):`]
  for (const item of value.items) {
    const meta = [
      item.status,
      item.priority ? `Priorität ${item.priority}` : undefined,
      item.due_date
        ? item.due_all_day
          ? `fällig am ${formatDate(item.due_date)}`
          : `fällig ${formatTime(item.due_date)}`
        : undefined,
      item.is_starred ? 'markiert' : undefined,
    ].filter(Boolean)
    lines.push(`- ${item.title} (${meta.join(' · ')})`)
    if (item.description) lines.push(`  ${item.description}`)
    lines.push(`  id: ${item.id}`)
  }
  return lines.join('\n')
}

function renderEventList(value) {
  if (!value.items?.length) return 'Keine Kalendereinträge im Zeitfenster gefunden.'
  const lines = [`Kalender ${formatDate(value.from)} – ${formatDate(value.to)} (${value.count}):`]
  for (const item of value.items) {
    const when = item.is_all_day
      ? `${formatDate(item.start_time)} (ganztägig)`
      : `${formatTime(item.start_time)} – ${formatTime(item.end_time)}`
    const extra = [item.location, item.category, item.meeting_url].filter(Boolean).join(' · ')
    lines.push(`- ${when} · ${item.title}${extra ? ` (${extra})` : ''}`)
    if (item.description) lines.push(`  ${item.description}`)
    lines.push(`  id: ${item.id}`)
  }
  return lines.join('\n')
}

function renderDeckList(value) {
  if (!value.items?.length) return 'Keine Lernsets gefunden.'
  const lines = [`Lernsets (${value.count}):`]
  for (const item of value.items) {
    const meta = [
      item.card_count !== undefined ? `${item.card_count} Karten` : undefined,
      item.updated_at ? `geändert ${formatTime(item.updated_at)}` : undefined,
    ]
      .filter(Boolean)
      .join(' · ')
    lines.push(`- ${item.title}${meta ? ` (${meta})` : ''}`)
    if (item.description) lines.push(`  ${item.description}`)
    lines.push(`  id: ${item.id}`)
  }
  return lines.join('\n')
}

function renderCardList(value) {
  if (!value.items?.length) return 'Keine Lernkarten gefunden.'
  const lines = [`Lernkarten (${value.count}):`]
  for (const item of value.items) {
    const meta = [
      item.mastered ? 'gemeistert' : undefined,
      item.due_date ? `fällig ${formatDate(item.due_date)}` : undefined,
      item.interval_days !== undefined ? `Intervall ${item.interval_days} Tage` : undefined,
    ].filter(Boolean)
    lines.push(`- ${item.front} → ${item.back}${meta.length ? ` (${meta.join(' · ')})` : ''}`)
    lines.push(`  id: ${item.id} · Deck ${item.deck_id}`)
  }
  return lines.join('\n')
}

/** Render one successful create/update/cancel result. */
function renderMutation(label, value) {
  const lines = [`${label}${value.title ? `: ${value.title}` : ''}`]
  if (value.id) lines.push(`id: ${value.id}`)
  if (value.status) lines.push(`Status: ${value.status}`)
  if (value.priority) lines.push(`Priorität: ${value.priority}`)
  if (value.due_date) {
    lines.push(`Fällig: ${value.due_all_day ? formatDate(value.due_date) : formatTime(value.due_date)}`)
  }
  if (value.start_time) lines.push(`Beginn: ${formatTime(value.start_time)}`)
  if (value.end_time) lines.push(`Ende: ${formatTime(value.end_time)}`)
  if (value.note_type) lines.push(`Typ: ${value.note_type}`)
  if (value.position !== undefined) lines.push(`Position: ${value.position}`)
  if (value.mastered !== undefined) lines.push(`Gemeistert: ${value.mastered ? 'ja' : 'nein'}`)
  if (value.updated_at) lines.push(`updated_at: ${value.updated_at}`)
  if (value.cancelled === true) lines.push('Termin wurde als abgesagt markiert.')
  return lines.join('\n')
}

/* ------------------------------------------------------------------ */
/* Tool registration                                                   */
/* ------------------------------------------------------------------ */

/** Register every model-facing tool on the plugin context. */
function registerTools(ctx, client) {
  ctx.tools.register(
    defineTool({
      name: 'mindviz_status',
      description:
        'Zeigt, ob dieses Plug-in mit MindViz Notes verbunden ist, welches Konto angemeldet ist und ob der Zugriffstoken noch gültig ist. Vor Datenabfragen aufrufen, wenn der Verbindungsstatus unklar ist.',
      parameters: {},
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderStatus(value) }],
      },
      async execute() {
        const clientRecordPresent = await client.hasClient()
        const grant = await client.readGrant()
        const expiresAt = Number(grant?.expires_at) || 0
        return {
          client_configured: clientRecordPresent,
          connected: Boolean(grant?.access_token),
          token_valid: Boolean(grant?.access_token) && expiresAt > Date.now(),
          email: grant?.email,
          scope: grant?.scope,
          expires_at: expiresAt ? new Date(expiresAt).toISOString() : undefined,
          redirect_uri: client.redirectUri,
          last_error: client.lastError || undefined,
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_configure',
      description:
        'Hinterlegt die OAuth-Client-Zugangsdaten der MindViz-Notes-App (Client-ID und Client-Secret aus Supabase → Authentication → OAuth Apps) im geschützten Credential-Speicher. Das Secret wird nicht in die Konfiguration geschrieben und nicht angezeigt. Ein vorhandenes Grant wird dabei verworfen.',
      parameters: {
        client_id: {
          type: 'string',
          required: true,
          description: 'Die Client-ID der registrierten OAuth-App.',
        },
        client_secret: {
          type: 'string',
          description:
            'Das Client-Secret der OAuth-App. Weglassen oder leer lassen für einen Public Client ohne Secret.',
        },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderConfigure(value) }],
      },
      async execute(args) {
        const clientId = String(args.client_id ?? '').trim()
        if (!clientId) throw new Error('client_id darf nicht leer sein')
        const clientSecret = String(args.client_secret ?? '').trim()
        const discovery = await fetchDiscovery(client.config, AbortSignal.timeout(client.config.requestTimeoutMs))
        await ctx.credentials.modifyRecord(CLIENT_RECORD, async () => ({
          kind: 'grant',
          payload: {
            client_id: clientId,
            ...(clientSecret ? { client_secret: clientSecret } : {}),
            token_endpoint_auth_method: clientSecret ? 'client_secret_basic' : 'none',
            configured_at: new Date().toISOString(),
          },
        }))
        await client.clearGrant()
        return {
          configured: true,
          token_endpoint_auth_method: clientSecret ? 'client_secret_basic' : 'none',
          authorization_endpoint: discovery.authorization_endpoint,
          token_endpoint: discovery.token_endpoint,
          redirect_uri: client.redirectUri,
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_connect',
      description:
        'Startet die OAuth-Anmeldung bei MindViz Notes: öffnet den Browser, wartet auf den lokalen Callback und speichert den Zugriff. Nach der Anmeldung im Browser mit `mindviz_status` prüfen. Ein bereits vorhandenes Grant wird nur mit force=true ersetzt.',
      parameters: {
        force: {
          type: 'boolean',
          description: 'true, um eine bestehende Verbindung zu ersetzen und neu anzumelden.',
        },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderConnect(value) }],
      },
      timeoutMs: 30_000,
      async execute(args) {
        if (args.force !== true) {
          const grant = await client.readGrant()
          if (grant?.access_token) {
            return {
              already_connected: true,
              email: grant.email,
              redirect_uri: client.redirectUri,
              message: 'Bereits verbunden. Mit force=true neu anmelden.',
            }
          }
        }
        const login = await client.startLogin()
        return {
          authorization_url: login.url,
          browser_opened: login.opened,
          redirect_uri: client.redirectUri,
          message: 'Im Browser anmelden und die Freigabe bestätigen; danach mindviz_status aufrufen.',
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_disconnect',
      description:
        'Entfernt die gespeicherte MindViz-Notes-Anmeldung (Zugriffs- und Refresh-Token) aus dem Credential-Speicher. Die Client-Zugangsdaten bleiben erhalten.',
      parameters: {},
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderDisconnect(value) }],
      },
      async execute() {
        client.closeServer()
        client.pending.clear()
        await client.clearGrant()
        return { disconnected: true }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_search_notes',
      description:
        'Durchsucht die Notizen des angemeldeten MindViz-Notes-Kontos nach Titel und Inhalt (Teilstring, ohne Gross-/Kleinschreibung) und liefert Treffer mit Kurzauszug, Typ und ID. Für den Volltext einer Notiz danach mindviz_get_note verwenden.',
      parameters: {
        query: {
          type: 'string',
          required: true,
          description: 'Suchtext für Titel und Notizinhalt.',
        },
        limit: {
          type: 'integer',
          description: 'Maximale Trefferzahl, 1–50 (Standard 10).',
        },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderNoteList('Suchergebnisse', value) }],
      },
      timeoutMs: 30_000,
      async execute(args) {
        const term = sanitizeSearchTerm(args.query)
        if (!term) throw new Error('Die Suchanfrage enthält keine verwertbaren Zeichen')
        const limit = clamp(args.limit, 1, 50, 10)
        const rows = await client.rest('notes', {
          select: 'id,title,note_type,folder_id,project_id,updated_at,content',
          or: `(title.ilike.*${term}*,content.ilike.*${term}*)`,
          order: 'updated_at.desc',
          limit,
        })
        return {
          query: term,
          count: rows.length,
          items: rows.map((row) => ({
            id: row.id,
            title: row.title,
            note_type: row.note_type,
            folder_id: row.folder_id,
            project_id: row.project_id,
            updated_at: row.updated_at,
            excerpt: excerpt(row.content),
          })),
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_get_note',
      description:
        'Liest eine Notiz anhand ihrer ID. Rich-Text-Notizen werden standardmässig als lesbarer Text zurückgegeben (raw=true für das gespeicherte HTML); andere Notiztypen liefern ihren gespeicherten JSON-Inhalt. Lange Inhalte werden gekürzt.',
      parameters: {
        note_id: {
          type: 'string',
          required: true,
          description: 'Die UUID der Notiz.',
        },
        raw: {
          type: 'boolean',
          description: 'true, um den gespeicherten Inhalt (HTML/JSON) statt lesbarem Text zurückzugeben.',
        },
        max_chars: {
          type: 'integer',
          description: 'Maximale Zeichenzahl des Inhalts (Standard 20000, Bereich 1000–100000).',
        },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderNote(value) }],
      },
      timeoutMs: 30_000,
      async execute(args) {
        const noteId = String(args.note_id ?? '').trim()
        if (!noteId) throw new Error('note_id darf nicht leer sein')
        const maxChars = clamp(args.max_chars, 1000, 100_000, client.config.maxNoteChars)
        const rows = await client.rest('notes', {
          select: 'id,title,content,note_type,folder_id,project_id,created_at,updated_at',
          id: `eq.${noteId}`,
          limit: 1,
        })
        const note = rows[0]
        if (!note) throw new Error(`Keine Notiz mit der ID ${noteId} gefunden`)
        let content = String(note.content ?? '')
        if (note.note_type === 'rich-text' && args.raw !== true) content = htmlToText(content)
        const truncated = content.length > maxChars
        return {
          id: note.id,
          title: note.title,
          note_type: note.note_type,
          folder_id: note.folder_id,
          project_id: note.project_id,
          created_at: note.created_at,
          updated_at: note.updated_at,
          raw: args.raw === true,
          truncated,
          content: truncateContent(content, maxChars),
          content_chars: content.length,
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_list_notes',
      description:
        'Listet die zuletzt geänderten Notizen des Kontos auf, optional gefiltert nach Ordner und Notiztyp. Liefert Metadaten ohne Volltext; für den Inhalt mindviz_get_note verwenden.',
      parameters: {
        folder_id: {
          type: 'string',
          description: 'Nur Notizen in diesem Ordner (UUID).',
        },
        note_type: {
          type: 'string',
          enum: ['rich-text', 'drawing', 'mindmap', 'bullet-journal', 'data-sheet', 'pdf-annotation'],
          description: 'Nur Notizen dieses Typs.',
        },
        limit: {
          type: 'integer',
          description: 'Maximale Anzahl, 1–100 (Standard 20).',
        },
        offset: {
          type: 'integer',
          description: 'Anzahl zu überspringender Notizen für die nächste Seite.',
        },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderNoteList('Notizen', value) }],
      },
      timeoutMs: 30_000,
      async execute(args) {
        const limit = clamp(args.limit, 1, 100, 20)
        const offset = clamp(args.offset, 0, 1_000_000, 0)
        const rows = await client.rest('notes', {
          select: 'id,title,note_type,folder_id,project_id,updated_at',
          folder_id: args.folder_id ? `eq.${String(args.folder_id).trim()}` : undefined,
          note_type: args.note_type ? `eq.${args.note_type}` : undefined,
          order: 'updated_at.desc',
          limit,
          offset,
        })
        return {
          count: rows.length,
          offset,
          items: rows.map((row) => ({
            id: row.id,
            title: row.title,
            note_type: row.note_type,
            folder_id: row.folder_id,
            project_id: row.project_id,
            updated_at: row.updated_at,
          })),
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_list_folders',
      description:
        'Listet die Ordner des Kontos mit Name, Elternordner und Projektzuordnung auf. Nützlich, um folder_id-Werte für mindviz_list_notes zu finden.',
      parameters: {},
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderFolderList(value) }],
      },
      timeoutMs: 30_000,
      async execute() {
        const rows = await client.rest('folders', {
          select: 'id,name,parent_id,project_id,position',
          order: 'position.asc',
        })
        return {
          count: rows.length,
          items: rows.map((row) => ({
            id: row.id,
            name: row.name,
            parent_id: row.parent_id,
            project_id: row.project_id,
            position: row.position,
          })),
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_list_tasks',
      description:
        'Listet Aufgaben aus der Aufgabenverwaltung des Kontos auf, mit Status, Priorität, Fälligkeit und Verknüpfungen. Standardmässig ohne erledigte/abgebrochene und ohne archivierte Aufgaben.',
      parameters: {
        status: {
          type: 'string',
          enum: ['todo', 'in_progress', 'waiting', 'completed', 'cancelled'],
          description: 'Nur Aufgaben mit diesem Status.',
        },
        include_completed: {
          type: 'boolean',
          description: 'true, um erledigte und abgebrochene Aufgaben einzuschliessen.',
        },
        include_archived: {
          type: 'boolean',
          description: 'true, um archivierte Aufgaben einzuschliessen.',
        },
        due_from: {
          type: 'string',
          description: 'Frühestes Fälligkeitsdatum als ISO-8601-Zeitpunkt.',
        },
        due_to: {
          type: 'string',
          description: 'Spätestes Fälligkeitsdatum als ISO-8601-Zeitpunkt.',
        },
        limit: {
          type: 'integer',
          description: 'Maximale Anzahl, 1–200 (Standard 50).',
        },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderTaskList(value) }],
      },
      timeoutMs: 30_000,
      async execute(args) {
        const limit = clamp(args.limit, 1, 200, 50)
        const dueFilters = []
        if (args.due_from) dueFilters.push(`due_date.gte.${new Date(args.due_from).toISOString()}`)
        if (args.due_to) dueFilters.push(`due_date.lte.${new Date(args.due_to).toISOString()}`)
        const rows = await client.rest('tasks', {
          select:
            'id,title,description,status,priority,due_date,due_all_day,start_date,completed_at,task_list_id,project_id,note_id,is_starred,is_archived,updated_at',
          status: args.status
            ? `eq.${args.status}`
            : args.include_completed
              ? undefined
              : 'not.in.(completed,cancelled)',
          is_archived: args.include_archived ? undefined : 'eq.false',
          and: dueFilters.length ? `(${dueFilters.join(',')})` : undefined,
          order: 'due_date.asc.nullslast',
          limit,
        })
        return {
          count: rows.length,
          items: rows.map((row) => ({
            id: row.id,
            title: row.title,
            description: row.description ? excerpt(row.description, 240) : undefined,
            status: row.status,
            priority: row.priority,
            due_date: row.due_date,
            due_all_day: row.due_all_day,
            completed_at: row.completed_at,
            task_list_id: row.task_list_id,
            project_id: row.project_id,
            note_id: row.note_id,
            is_starred: row.is_starred,
            updated_at: row.updated_at,
          })),
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_list_events',
      description:
        'Listet Kalendereinträge in einem Zeitfenster auf (Standard: jetzt bis in 30 Tagen). Abgesagte Termine werden ausgelassen.',
      parameters: {
        from: {
          type: 'string',
          description: 'Beginn des Zeitfensters als ISO-8601-Zeitpunkt (Standard: jetzt).',
        },
        to: {
          type: 'string',
          description: 'Ende des Zeitfensters als ISO-8601-Zeitpunkt (Standard: in 30 Tagen).',
        },
        limit: {
          type: 'integer',
          description: 'Maximale Anzahl, 1–200 (Standard 100).',
        },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderEventList(value) }],
      },
      timeoutMs: 30_000,
      async execute(args) {
        const limit = clamp(args.limit, 1, 200, 100)
        const from = args.from ? new Date(args.from) : new Date()
        const to = args.to ? new Date(args.to) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
        if (Number.isNaN(from.getTime())) throw new Error('from ist kein gültiger ISO-8601-Zeitpunkt')
        if (Number.isNaN(to.getTime())) throw new Error('to ist kein gültiger ISO-8601-Zeitpunkt')
        const rows = await client.rest('calendar_events', {
          select:
            'id,title,description,location,start_time,end_time,is_all_day,category,meeting_url,meeting_platform,task_id,note_id,project_id',
          is_cancelled: 'eq.false',
          start_time: `gte.${from.toISOString()}`,
          end_time: `lte.${to.toISOString()}`,
          order: 'start_time.asc',
          limit,
        })
        return {
          from: from.toISOString(),
          to: to.toISOString(),
          count: rows.length,
          items: rows.map((row) => ({
            id: row.id,
            title: row.title,
            description: row.description ? excerpt(row.description, 240) : undefined,
            location: row.location,
            start_time: row.start_time,
            end_time: row.end_time,
            is_all_day: row.is_all_day,
            category: row.category,
            meeting_url: row.meeting_url,
            task_id: row.task_id,
            note_id: row.note_id,
            project_id: row.project_id,
            updated_at: row.updated_at,
          })),
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_list_decks',
      description:
        'Listet die Lernsets (Learn-Decks) des Kontos mit Titel, Beschreibung und Kartenanzahl auf. Für die Karten eines Decks danach mindviz_list_cards verwenden.',
      parameters: {
        limit: {
          type: 'integer',
          description: 'Maximale Anzahl, 1–100 (Standard 50).',
        },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderDeckList(value) }],
      },
      timeoutMs: 30_000,
      async execute(args) {
        const limit = clamp(args.limit, 1, 100, 50)
        let rows
        try {
          rows = await client.rest('learn_decks', {
            select: 'id,title,description,color,created_at,updated_at,learn_cards(count)',
            order: 'updated_at.desc',
            limit,
          })
        } catch {
          rows = await client.rest('learn_decks', {
            select: 'id,title,description,color,created_at,updated_at',
            order: 'updated_at.desc',
            limit,
          })
        }
        return {
          count: rows.length,
          items: rows.map((row) => {
            const aggregate = Array.isArray(row.learn_cards) ? row.learn_cards[0] : undefined
            return {
              id: row.id,
              title: row.title,
              description: row.description,
              color: row.color,
              card_count:
                aggregate && Number.isFinite(Number(aggregate.count)) ? Number(aggregate.count) : undefined,
              updated_at: row.updated_at,
            }
          }),
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_list_cards',
      description:
        'Listet Lernkarten auf, optional nur die Karten eines Decks und optional nur fällige Karten. Vorder- und Rückseite werden gekürzt.',
      parameters: {
        deck_id: {
          type: 'string',
          description: 'Nur Karten dieses Decks (UUID).',
        },
        due_only: {
          type: 'boolean',
          description: 'true, um nur Karten zu zeigen, deren due_date heute oder früher liegt.',
        },
        limit: {
          type: 'integer',
          description: 'Maximale Anzahl, 1–200 (Standard 50).',
        },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderCardList(value) }],
      },
      timeoutMs: 30_000,
      async execute(args) {
        const limit = clamp(args.limit, 1, 200, 50)
        const today = new Date().toISOString().slice(0, 10)
        const rows = await client.rest('learn_cards', {
          select: 'id,deck_id,front,back,mastered,due_date,interval_days,correct_count,incorrect_count',
          deck_id: args.deck_id ? `eq.${String(args.deck_id).trim()}` : undefined,
          due_date: args.due_only === true ? `lte.${today}` : undefined,
          order: 'due_date.asc.nullslast',
          limit,
        })
        return {
          count: rows.length,
          items: rows.map((row) => ({
            id: row.id,
            deck_id: row.deck_id,
            front: excerpt(row.front, 400),
            back: excerpt(row.back, 400),
            mastered: row.mastered,
            due_date: row.due_date,
            interval_days: row.interval_days,
            correct_count: row.correct_count,
            incorrect_count: row.incorrect_count,
          })),
        }
      },
    }),
  )

  /* ------------------------------ writes ------------------------------ */

  ctx.tools.register(
    defineTool({
      name: 'mindviz_create_note',
      description:
        'Erstellt eine neue Rich-Text-Notiz im angemeldeten MindViz-Notes-Konto. Inhalt als einfaches HTML (p, h2/h3, ul/li, strong, em, a, br) übergeben; keine Scripts oder Styles. Die Notiz wird am Ende des Zielordners einsortiert.',
      parameters: {
        title: {
          type: 'string',
          required: true,
          description: 'Titel der neuen Notiz.',
        },
        content_html: {
          type: 'string',
          description: 'Inhalt der Notiz als HTML. Ohne Angabe wird eine leere Notiz erstellt.',
        },
        folder_id: {
          type: 'string',
          description: 'Zielordner (UUID). Ohne Angabe landet die Notiz in der obersten Ebene.',
        },
        project_id: {
          type: 'string',
          description: 'Projekt (UUID). Wird bei gesetztem folder_id aus dem Ordner abgeleitet, wenn weggelassen.',
        },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderMutation('Notiz erstellt', value) }],
      },
      timeoutMs: 30_000,
      async execute(args) {
        const title = String(args.title ?? '').trim()
        if (!title) throw new Error('title darf nicht leer sein')
        const content = String(args.content_html ?? '')
        if (content.length > MAX_WRITE_CHARS) {
          throw new Error(`content_html überschreitet ${MAX_WRITE_CHARS} Zeichen`)
        }
        const userId = await client.currentUserId()
        const folderId = args.folder_id ? String(args.folder_id).trim() : null
        let projectId = args.project_id ? String(args.project_id).trim() : null
        if (folderId && !projectId) projectId = await client.folderProjectId(folderId)
        const position = await client.nextNotePosition(folderId, projectId)
        const row = await client.insertRow('notes', {
          user_id: userId,
          title,
          content,
          folder_id: folderId,
          project_id: projectId,
          position,
          note_type: 'rich-text',
        })
        return {
          created: true,
          id: row.id,
          title: row.title,
          note_type: row.note_type,
          folder_id: row.folder_id,
          project_id: row.project_id,
          position: row.position,
          updated_at: row.updated_at,
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_update_note',
      description:
        'Ändert Titel und/oder Inhalt einer bestehenden Notiz mit Konfliktschutz. expected_updated_at ist der zuletzt gelesene updated_at-Wert aus mindviz_get_note oder mindviz_list_notes; wurde die Notiz inzwischen geändert, schlägt der Aufruf fehl, statt die neuere Version zu überschreiben.',
      parameters: {
        note_id: {
          type: 'string',
          required: true,
          description: 'Die UUID der Notiz.',
        },
        expected_updated_at: {
          type: 'string',
          required: true,
          description: 'Der zuletzt gelesene updated_at-Wert der Notiz.',
        },
        title: {
          type: 'string',
          description: 'Neuer Titel.',
        },
        content_html: {
          type: 'string',
          description: 'Neuer Inhalt als HTML.',
        },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderMutation('Notiz aktualisiert', value) }],
      },
      timeoutMs: 30_000,
      async execute(args) {
        const noteId = String(args.note_id ?? '').trim()
        if (!noteId) throw new Error('note_id darf nicht leer sein')
        const patch = {}
        if (args.title !== undefined) {
          const title = String(args.title).trim()
          if (!title) throw new Error('title darf nicht leer sein')
          patch.title = title
        }
        if (args.content_html !== undefined) {
          const content = String(args.content_html)
          if (content.length > MAX_WRITE_CHARS) {
            throw new Error(`content_html überschreitet ${MAX_WRITE_CHARS} Zeichen`)
          }
          patch.content = content
        }
        if (!Object.keys(patch).length) throw new Error('Keine Änderungen angegeben')
        const rows = await client.updateRows(
          'notes',
          { id: `eq.${noteId}`, updated_at: `eq.${String(args.expected_updated_at)}` },
          patch,
        )
        if (!rows.length) await client.conflictError('notes', noteId, 'Notiz')
        return {
          updated: true,
          id: rows[0].id,
          title: rows[0].title,
          note_type: rows[0].note_type,
          updated_at: rows[0].updated_at,
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_create_task',
      description:
        'Erstellt eine neue Aufgabe in der Aufgabenverwaltung. Pflichtfeld ist nur der Titel; Status, Priorität, Fälligkeit und Verknüpfungen sind optional.',
      parameters: {
        title: { type: 'string', required: true, description: 'Titel der Aufgabe.' },
        description: { type: 'string', description: 'Beschreibung (Klartext).' },
        status: {
          type: 'string',
          enum: ['todo', 'in_progress', 'waiting', 'completed', 'cancelled'],
          description: 'Status, Standard todo.',
        },
        priority: {
          type: 'string',
          enum: ['low', 'medium', 'high', 'urgent'],
          description: 'Priorität, Standard medium.',
        },
        due_date: { type: 'string', description: 'Fälligkeit als ISO-8601-Zeitpunkt.' },
        due_all_day: { type: 'boolean', description: 'true, wenn die Fälligkeit ganztägig ist.' },
        task_list_id: { type: 'string', description: 'Aufgabenliste (UUID).' },
        project_id: { type: 'string', description: 'Projekt (UUID).' },
        note_id: { type: 'string', description: 'Verknüpfte Notiz (UUID).' },
        estimated_minutes: { type: 'integer', description: 'Geschätzter Aufwand in Minuten.' },
        is_starred: { type: 'boolean', description: 'Aufgabe markieren.' },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderMutation('Aufgabe erstellt', value) }],
      },
      timeoutMs: 30_000,
      async execute(args) {
        const title = String(args.title ?? '').trim()
        if (!title) throw new Error('title darf nicht leer sein')
        const userId = await client.currentUserId()
        const row = {
          user_id: userId,
          title,
          status: args.status ?? 'todo',
          priority: args.priority ?? 'medium',
        }
        if (args.description !== undefined) row.description = String(args.description)
        if (args.due_date !== undefined) row.due_date = parseIso(args.due_date, 'due_date')
        if (args.due_all_day !== undefined) row.due_all_day = Boolean(args.due_all_day)
        if (args.task_list_id) row.task_list_id = String(args.task_list_id).trim()
        if (args.project_id) row.project_id = String(args.project_id).trim()
        if (args.note_id) row.note_id = String(args.note_id).trim()
        if (args.estimated_minutes !== undefined) {
          row.estimated_minutes = clamp(args.estimated_minutes, 1, 100_000, 60)
        }
        if (args.is_starred !== undefined) row.is_starred = Boolean(args.is_starred)
        const created = await client.insertRow('tasks', row)
        return {
          created: true,
          id: created.id,
          title: created.title,
          status: created.status,
          priority: created.priority,
          due_date: created.due_date,
          due_all_day: created.due_all_day,
          updated_at: created.updated_at,
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_update_task',
      description:
        'Ändert eine Aufgabe mit Konfliktschutz. expected_updated_at aus mindviz_list_tasks übernehmen. completed=true erledigt die Aufgabe, completed=false öffnet sie wieder. Wurde die Aufgabe inzwischen geändert, schlägt der Aufruf fehl.',
      parameters: {
        task_id: { type: 'string', required: true, description: 'Die UUID der Aufgabe.' },
        expected_updated_at: {
          type: 'string',
          required: true,
          description: 'Der zuletzt gelesene updated_at-Wert der Aufgabe.',
        },
        title: { type: 'string', description: 'Neuer Titel.' },
        description: { type: 'string', description: 'Neue Beschreibung (Klartext).' },
        status: {
          type: 'string',
          enum: ['todo', 'in_progress', 'waiting', 'completed', 'cancelled'],
          description: 'Neuer Status.',
        },
        priority: {
          type: 'string',
          enum: ['low', 'medium', 'high', 'urgent'],
          description: 'Neue Priorität.',
        },
        due_date: { type: 'string', description: 'Neue Fälligkeit als ISO-8601-Zeitpunkt.' },
        due_all_day: { type: 'boolean', description: 'Ganztägige Fälligkeit.' },
        completed: { type: 'boolean', description: 'true erledigt, false öffnet die Aufgabe wieder.' },
        is_starred: { type: 'boolean', description: 'Markierung setzen oder entfernen.' },
        is_archived: { type: 'boolean', description: 'Aufgabe archivieren oder wiederherstellen.' },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderMutation('Aufgabe aktualisiert', value) }],
      },
      timeoutMs: 30_000,
      async execute(args) {
        const taskId = String(args.task_id ?? '').trim()
        if (!taskId) throw new Error('task_id darf nicht leer sein')
        const patch = {}
        if (args.title !== undefined) {
          const title = String(args.title).trim()
          if (!title) throw new Error('title darf nicht leer sein')
          patch.title = title
        }
        if (args.description !== undefined) patch.description = String(args.description)
        if (args.priority !== undefined) patch.priority = args.priority
        if (args.due_date !== undefined) patch.due_date = parseIso(args.due_date, 'due_date')
        if (args.due_all_day !== undefined) patch.due_all_day = Boolean(args.due_all_day)
        if (args.is_starred !== undefined) patch.is_starred = Boolean(args.is_starred)
        if (args.is_archived !== undefined) patch.is_archived = Boolean(args.is_archived)
        if (args.completed === true) {
          patch.status = 'completed'
          patch.completed_at = new Date().toISOString()
        } else if (args.completed === false) {
          patch.status = 'todo'
          patch.completed_at = null
        } else if (args.status !== undefined) {
          patch.status = args.status
          patch.completed_at = args.status === 'completed' ? new Date().toISOString() : null
        }
        if (!Object.keys(patch).length) throw new Error('Keine Änderungen angegeben')
        const rows = await client.updateRows(
          'tasks',
          { id: `eq.${taskId}`, updated_at: `eq.${String(args.expected_updated_at)}` },
          patch,
        )
        if (!rows.length) await client.conflictError('tasks', taskId, 'Aufgabe')
        return {
          updated: true,
          id: rows[0].id,
          title: rows[0].title,
          status: rows[0].status,
          priority: rows[0].priority,
          due_date: rows[0].due_date,
          due_all_day: rows[0].due_all_day,
          updated_at: rows[0].updated_at,
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_create_event',
      description:
        'Erstellt einen Kalendereintrag. start_time ist Pflicht, end_time wird sonst auf eine Stunde nach Beginn gesetzt. Zeiten als ISO-8601 mit Zeitzone übergeben.',
      parameters: {
        title: { type: 'string', required: true, description: 'Titel des Termins.' },
        start_time: { type: 'string', required: true, description: 'Beginn als ISO-8601-Zeitpunkt.' },
        end_time: { type: 'string', description: 'Ende als ISO-8601-Zeitpunkt (Standard: +1 Stunde).' },
        description: { type: 'string', description: 'Beschreibung (Klartext).' },
        location: { type: 'string', description: 'Ort.' },
        is_all_day: { type: 'boolean', description: 'Ganztägiger Termin.' },
        category: { type: 'string', description: 'Kategorie, z. B. Study, Meeting, Deadline.' },
        meeting_url: { type: 'string', description: 'Link zum Online-Meeting.' },
        task_id: { type: 'string', description: 'Verknüpfte Aufgabe (UUID).' },
        note_id: { type: 'string', description: 'Verknüpfte Notiz (UUID).' },
        project_id: { type: 'string', description: 'Projekt (UUID).' },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderMutation('Termin erstellt', value) }],
      },
      timeoutMs: 30_000,
      async execute(args) {
        const title = String(args.title ?? '').trim()
        if (!title) throw new Error('title darf nicht leer sein')
        const start = parseIso(args.start_time, 'start_time')
        const end = args.end_time
          ? parseIso(args.end_time, 'end_time')
          : new Date(new Date(start).getTime() + 3_600_000).toISOString()
        if (new Date(end) <= new Date(start)) throw new Error('end_time muss nach start_time liegen')
        const userId = await client.currentUserId()
        const row = {
          user_id: userId,
          title,
          start_time: start,
          end_time: end,
          is_all_day: Boolean(args.is_all_day),
        }
        if (args.description !== undefined) row.description = String(args.description)
        if (args.location !== undefined) row.location = String(args.location)
        if (args.category !== undefined) row.category = String(args.category)
        if (args.meeting_url !== undefined) row.meeting_url = String(args.meeting_url)
        if (args.task_id) row.task_id = String(args.task_id).trim()
        if (args.note_id) row.note_id = String(args.note_id).trim()
        if (args.project_id) row.project_id = String(args.project_id).trim()
        const created = await client.insertRow('calendar_events', row)
        return {
          created: true,
          id: created.id,
          title: created.title,
          start_time: created.start_time,
          end_time: created.end_time,
          updated_at: created.updated_at,
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_update_event',
      description:
        'Ändert einen Kalendereintrag mit Konfliktschutz. expected_updated_at aus mindviz_list_events übernehmen. Start- und Endzeit werden auch bei Teiländerungen auf eine gültige Reihenfolge geprüft.',
      parameters: {
        event_id: { type: 'string', required: true, description: 'Die UUID des Termins.' },
        expected_updated_at: {
          type: 'string',
          required: true,
          description: 'Der zuletzt gelesene updated_at-Wert des Termins.',
        },
        title: { type: 'string', description: 'Neuer Titel.' },
        description: { type: 'string', description: 'Neue Beschreibung.' },
        location: { type: 'string', description: 'Neuer Ort.' },
        start_time: { type: 'string', description: 'Neuer Beginn als ISO-8601-Zeitpunkt.' },
        end_time: { type: 'string', description: 'Neues Ende als ISO-8601-Zeitpunkt.' },
        is_all_day: { type: 'boolean', description: 'Ganztägiger Termin.' },
        category: { type: 'string', description: 'Neue Kategorie.' },
        meeting_url: { type: 'string', description: 'Neuer Meeting-Link.' },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderMutation('Termin aktualisiert', value) }],
      },
      timeoutMs: 30_000,
      async execute(args) {
        const eventId = String(args.event_id ?? '').trim()
        if (!eventId) throw new Error('event_id darf nicht leer sein')
        const patch = {}
        if (args.title !== undefined) {
          const title = String(args.title).trim()
          if (!title) throw new Error('title darf nicht leer sein')
          patch.title = title
        }
        if (args.description !== undefined) patch.description = String(args.description)
        if (args.location !== undefined) patch.location = String(args.location)
        if (args.category !== undefined) patch.category = String(args.category)
        if (args.meeting_url !== undefined) patch.meeting_url = String(args.meeting_url)
        if (args.is_all_day !== undefined) patch.is_all_day = Boolean(args.is_all_day)
        if (args.start_time !== undefined || args.end_time !== undefined) {
          const current = await client.rest('calendar_events', {
            select: 'start_time,end_time',
            id: `eq.${eventId}`,
            limit: 1,
          })
          if (!current.length) throw new Error(`Termin ${eventId} wurde nicht gefunden`)
          const start =
            args.start_time !== undefined
              ? parseIso(args.start_time, 'start_time')
              : new Date(current[0].start_time).toISOString()
          const end =
            args.end_time !== undefined
              ? parseIso(args.end_time, 'end_time')
              : new Date(current[0].end_time).toISOString()
          if (new Date(end) <= new Date(start)) throw new Error('end_time muss nach start_time liegen')
          patch.start_time = start
          patch.end_time = end
        }
        if (!Object.keys(patch).length) throw new Error('Keine Änderungen angegeben')
        const rows = await client.updateRows(
          'calendar_events',
          { id: `eq.${eventId}`, updated_at: `eq.${String(args.expected_updated_at)}` },
          patch,
        )
        if (!rows.length) await client.conflictError('calendar_events', eventId, 'Termin')
        return {
          updated: true,
          id: rows[0].id,
          title: rows[0].title,
          start_time: rows[0].start_time,
          end_time: rows[0].end_time,
          updated_at: rows[0].updated_at,
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_cancel_event',
      description:
        'Markiert einen Kalendereintrag als abgesagt (is_cancelled=true), statt ihn zu löschen. expected_updated_at aus mindviz_list_events übernehmen.',
      parameters: {
        event_id: { type: 'string', required: true, description: 'Die UUID des Termins.' },
        expected_updated_at: {
          type: 'string',
          required: true,
          description: 'Der zuletzt gelesene updated_at-Wert des Termins.',
        },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderMutation('Termin abgesagt', value) }],
      },
      timeoutMs: 30_000,
      async execute(args) {
        const eventId = String(args.event_id ?? '').trim()
        if (!eventId) throw new Error('event_id darf nicht leer sein')
        const rows = await client.updateRows(
          'calendar_events',
          { id: `eq.${eventId}`, updated_at: `eq.${String(args.expected_updated_at)}` },
          { is_cancelled: true },
        )
        if (!rows.length) await client.conflictError('calendar_events', eventId, 'Termin')
        return {
          cancelled: true,
          id: rows[0].id,
          title: rows[0].title,
          updated_at: rows[0].updated_at,
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_create_deck',
      description: 'Erstellt ein neues Lernset (Deck) im Learn-Bereich.',
      parameters: {
        title: { type: 'string', required: true, description: 'Titel des Lernsets.' },
        description: { type: 'string', description: 'Beschreibung des Lernsets.' },
        color: { type: 'string', description: 'Farbklasse wie bg-accent (Standard).' },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderMutation('Lernset erstellt', value) }],
      },
      timeoutMs: 30_000,
      async execute(args) {
        const title = String(args.title ?? '').trim()
        if (!title) throw new Error('title darf nicht leer sein')
        const userId = await client.currentUserId()
        const row = {
          user_id: userId,
          title,
          description: args.description !== undefined ? String(args.description) : null,
          color: args.color ? String(args.color) : 'bg-accent',
        }
        const created = await client.insertRow('learn_decks', row)
        return {
          created: true,
          id: created.id,
          title: created.title,
          description: created.description,
          color: created.color,
          updated_at: created.updated_at,
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_create_card',
      description:
        'Erstellt eine Lernkarte in einem bestehenden Lernset. Vorderseite und Rückseite sind Pflicht; Markdown wird von der Learn-Ansicht unterstützt.',
      parameters: {
        deck_id: { type: 'string', required: true, description: 'Die UUID des Lernsets.' },
        front: { type: 'string', required: true, description: 'Vorderseite der Karte.' },
        back: { type: 'string', required: true, description: 'Rückseite der Karte.' },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderMutation('Lernkarte erstellt', value) }],
      },
      timeoutMs: 30_000,
      async execute(args) {
        const deckId = String(args.deck_id ?? '').trim()
        if (!deckId) throw new Error('deck_id darf nicht leer sein')
        const front = String(args.front ?? '').trim()
        const back = String(args.back ?? '').trim()
        if (!front || !back) throw new Error('front und back dürfen nicht leer sein')
        const deck = await client.rest('learn_decks', { select: 'id', id: `eq.${deckId}`, limit: 1 })
        if (!deck.length) throw new Error(`Lernset ${deckId} wurde nicht gefunden`)
        const userId = await client.currentUserId()
        const created = await client.insertRow('learn_cards', {
          user_id: userId,
          deck_id: deckId,
          front,
          back,
        })
        return {
          created: true,
          id: created.id,
          deck_id: created.deck_id,
          front: created.front,
          back: created.back,
          mastered: created.mastered,
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'mindviz_update_card',
      description:
        'Ändert Vorder-/Rückseite, Fälligkeit oder den Gemeistert-Status einer Lernkarte. Lernkarten haben keine Versionsspalte; die letzte Änderung gewinnt.',
      parameters: {
        card_id: { type: 'string', required: true, description: 'Die UUID der Lernkarte.' },
        front: { type: 'string', description: 'Neue Vorderseite.' },
        back: { type: 'string', description: 'Neue Rückseite.' },
        mastered: { type: 'boolean', description: 'Gemeistert-Status setzen.' },
        due_date: { type: 'string', description: 'Neues Fälligkeitsdatum (JJJJ-MM-TT oder ISO-8601).' },
      },
      output: {
        schema: { type: 'json' },
        render: (_args, value) => [{ type: 'text', text: renderMutation('Lernkarte aktualisiert', value) }],
      },
      timeoutMs: 30_000,
      async execute(args) {
        const cardId = String(args.card_id ?? '').trim()
        if (!cardId) throw new Error('card_id darf nicht leer sein')
        const patch = {}
        if (args.front !== undefined) {
          const front = String(args.front).trim()
          if (!front) throw new Error('front darf nicht leer sein')
          patch.front = front
        }
        if (args.back !== undefined) {
          const back = String(args.back).trim()
          if (!back) throw new Error('back darf nicht leer sein')
          patch.back = back
        }
        if (args.mastered !== undefined) patch.mastered = Boolean(args.mastered)
        if (args.due_date !== undefined) {
          const date = new Date(args.due_date)
          if (Number.isNaN(date.getTime())) throw new Error('due_date ist kein gültiges Datum')
          patch.due_date = date.toISOString().slice(0, 10)
        }
        if (!Object.keys(patch).length) throw new Error('Keine Änderungen angegeben')
        const rows = await client.updateRows('learn_cards', { id: `eq.${cardId}` }, patch)
        if (!rows.length) throw new Error(`Lernkarte ${cardId} wurde nicht gefunden`)
        return {
          updated: true,
          id: rows[0].id,
          deck_id: rows[0].deck_id,
          front: rows[0].front,
          back: rows[0].back,
          mastered: rows[0].mastered,
          due_date: rows[0].due_date,
        }
      },
    }),
  )
}

/* ------------------------------------------------------------------ */
/* Plugin entry point                                                  */
/* ------------------------------------------------------------------ */

/** Read runtime options from the entry config, with environment fallbacks. */
function resolveOptions(config = {}) {
  const env = process.env
  return {
    supabaseUrl: config.supabaseUrl || env.MINDVIZ_NOTES_SUPABASE_URL || DEFAULT_SUPABASE_URL,
    anonKey: config.anonKey || env.MINDVIZ_NOTES_ANON_KEY || DEFAULT_ANON_KEY,
    redirectPort: positiveInteger(
      config.redirectPort ?? env.MINDVIZ_NOTES_REDIRECT_PORT ?? DEFAULT_REDIRECT_PORT,
      DEFAULT_REDIRECT_PORT,
      'redirectPort',
    ),
    // No `openid`: Supabase only emits an ID token for that scope, and a
    // project still signing JWTs with HS256 fails that step after the code
    // exchange. Email/profile/offline_access are enough for data access.
    scope: config.scope || env.MINDVIZ_NOTES_SCOPE || 'email profile offline_access',
    requestTimeoutMs: positiveInteger(
      config.requestTimeoutMs ?? env.MINDVIZ_NOTES_REQUEST_TIMEOUT_MS ?? 20_000,
      20_000,
      'requestTimeoutMs',
    ),
    loginTimeoutMs: positiveInteger(
      config.loginTimeoutMs ?? env.MINDVIZ_NOTES_LOGIN_TIMEOUT_MS ?? 600_000,
      600_000,
      'loginTimeoutMs',
    ),
    maxNoteChars: positiveInteger(
      config.maxNoteChars ?? env.MINDVIZ_NOTES_MAX_NOTE_CHARS ?? 20_000,
      20_000,
      'maxNoteChars',
    ),
  }
}

/** Plugin entry point. */
export function apply(ctx, config = {}) {
  const client = new MindVizClient(ctx, resolveOptions(config))
  ctx.effect(() => () => client.dispose(), 'mindviz-notes: loopback OAuth listener')
  registerTools(ctx, client)
}
