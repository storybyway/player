import { serverKnowledgeApiUrl } from '@anime/shared/knowledge'
import { readBody } from '../../lib/request-body.server'
import { translate as t } from './locale'
import { escape } from './markup'
import { globalHome } from './paths'
import { promotionLink } from './promotion.server'
import { globalPage } from './public.server'
import { globalSiteOrigin } from './site.server'
import walletScript from './wallet-client.js?raw'

export const accountPath = globalHome + 'account'
const cookieName = '__Host-folio_global_reader'
const walletPath = accountPath + '/wallet/'
const challengeCookie = '__Host-folio_global_wallet'
const baseSepolia = '84532'
const sessionPattern = /^[0-9a-f]{64}$/
const readerPattern = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/

export function globalWalletEnabled() {
  return process.env.WALLET_CHAIN_ID === baseSepolia
}

function accountPage(body: string, status = 200) {
  const response = globalPage(accountPath, t('account'), body, status, undefined, false)
  response.headers.set('Cache-Control', 'private, no-store')
  response.headers.set('Referrer-Policy', 'no-referrer')
  return response
}

function form(email = '', status = 200, message?: string, verify = false) {
  const emailField = `<label for="reader-email">${t('email')}</label>
<input id="reader-email" type="email" name="email" maxlength="254" autocomplete="email" value="${escape(email)}" required>`
  const codeField = `<label for="reader-code">${t('code')}</label>
<input id="reader-code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required>`
  const wallet = globalWalletEnabled() && !verify ? `<section>
<h2>${t('walletSignIn')}</h2><p>${t('walletNetwork')}</p>
<button type="button" id="wallet-sign-in" data-chain="${baseSepolia}">${t('walletConnect')}</button>
<p id="wallet-sign-in-status" role="status"></p>
<script src="${walletPath}client.js" defer></script></section>` : ''
  return accountPage(`${wallet}<h2>${t('emailSignIn')}</h2>${message ? `<p role="status">${escape(message)}</p>` : ''}
<form method="post" action="${accountPath}">${emailField}${verify ? codeField : ''}
<button name="action" value="${verify ? 'verify' : 'code'}">${verify ? t('verifyCode') : t('sendCode')}</button>
${verify ? `<button name="action" value="code" formnovalidate>${t('sendCode')}</button>` : ''}
</form>`, status)
}

function secureCookie(name: string, value: string, maxAge: number) {
  return `${name}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=Lax`
}

function redirect(token: string, maxAge: number) {
  return new Response(null, {
    status: 303,
    headers: {
      Location: accountPath,
      'Cache-Control': 'private, no-store',
      'Set-Cookie': secureCookie(cookieName, token, maxAge),
    },
  })
}

function upstream(action: string, token?: string, payload?: object, reader?: string) {
  return fetch(new URL('/api/v1/global-reader/' + action, serverKnowledgeApiUrl()), {
    method: action === 'session' ? 'GET' : 'POST',
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(reader ? { 'X-Reader-ID': reader } : {}),
      ...(payload ? { 'Content-Type': 'application/json' } : {}),
    },
    body: payload ? JSON.stringify(payload) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  })
}

function readCookie(request: Request, name: string) {
  const entries = request.headers.get('cookie')?.split(';') ?? []
  const entry = entries.find(value => value.trim().startsWith(name + '='))
  const value = entry?.trim().slice(name.length + 1)
  return value && sessionPattern.test(value) ? value : undefined
}

export async function globalAccount(request: Request) {
  const token = readCookie(request, cookieName)
  if (request.method === 'GET' || request.method === 'HEAD') {
    if (!token) return form()
    try {
      const session = await upstream('session', token)
      if (session.status === 401) return redirect('', 0)
      if (!session.ok) return form('', 503, t('authUnavailable'))
      const { id } = await session.json()
      if (typeof id !== 'string' || !readerPattern.test(id)) return form('', 503, t('authUnavailable'))
      return accountPage(`<p>${t('signedIn')}</p>
<form method="post" action="${accountPath}"><input type="hidden" name="reader" value="${id}">
<button name="action" value="logout">${t('signOut')}</button></form>${promotionLink('account')}`)
    } catch {
      return form('', 503, t('authUnavailable'))
    }
  }
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD, POST' } })
  if (request.headers.get('origin') !== globalSiteOrigin() ||
      request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded')
    return new Response(null, { status: 403, headers: { 'Cache-Control': 'private, no-store' } })
  let params: URLSearchParams
  try {
    params = new URLSearchParams(await readBody(request, 2048))
  } catch {
    return new Response(null, { status: 413, headers: { 'Cache-Control': 'private, no-store' } })
  }
  const action = params.get('action')
  try {
    if (action === 'logout') {
      if (!token) return redirect('', 0)
      const reader = params.get('reader') ?? ''
      if (!readerPattern.test(reader)) return form('', 400, t('authUnavailable'))
      const res = await upstream('logout', token, undefined, reader)
      return res.ok || res.status === 401 ? redirect('', 0) : form('', 503, t('authUnavailable'))
    }
    if (action !== 'code' && action !== 'verify') return form('', 400, t('emailInvalid'))
    if (token) return redirect(token, 2592000)
    const email = params.get('email')?.trim().slice(0, 255) ?? ''
    if (!email || email.length > 254) return form('', 400, t('emailInvalid'))
    const code = params.get('code') ?? ''
    if (action === 'verify' && !/^[0-9]{6}$/.test(code)) return form(email, 400, t('codeInvalid'), true)
    const res = await upstream(action, undefined, action === 'verify' ? { email, code } : { email })
    if (res.status === 400) return form(email, 400, t(action === 'verify' ? 'codeInvalid' : 'emailInvalid'), action === 'verify')
    if (res.status === 429) {
      const response = form(email, 429, t('tryLater'), true)
      response.headers.set('Retry-After', '60')
      return response
    }
    if (!res.ok) return form(email, 503, t('authUnavailable'), action === 'verify')
    if (action === 'code') return form(email, 200, t('codeSent'), true)
    const result = await res.json()
    if (typeof result.token !== 'string' || !sessionPattern.test(result.token)) return form(email, 503, t('authUnavailable'), true)
    return redirect(result.token, 2592000)
  } catch {
    return form('', 503, t('authUnavailable'))
  }
}

export async function globalWallet(request: Request, action: string) {
  const headers = new Headers({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' })
  const reply = (status: number) => new Response(null, { status, headers })
  if (action === 'client.js' && ['GET', 'HEAD'].includes(request.method)) {
    headers.set('Content-Type', 'text/javascript; charset=utf-8')
    return new Response(walletScript, { headers })
  }
  if (action !== 'challenge' && action !== 'verify') return reply(404)
  if (request.method !== 'POST') return reply(405)
  if (request.headers.get('origin') !== globalSiteOrigin() ||
      request.headers.get('content-type')?.split(';')[0] !== 'application/json') return reply(403)
  if (readCookie(request, cookieName)) return reply(409)
  let payload: Record<string, unknown>
  try {
    payload = JSON.parse(await readBody(request, 2048))
    if (!payload || Array.isArray(payload) || typeof payload !== 'object') return reply(400)
  } catch {
    return reply(400)
  }
  const nonce = readCookie(request, challengeCookie)
  if (action === 'verify' && !nonce) return reply(400)
  try {
    const res = await upstream('wallet/' + action, undefined, action === 'challenge'
      ? { address: payload.address, chainId: payload.chainId }
      : { nonce, signature: payload.signature })
    if (res.status === 429) headers.set('Retry-After', '60')
    if (!res.ok) return reply([400, 429].includes(res.status) ? res.status : 503)
    const data = await res.json()
    if (action === 'challenge') {
      if (typeof data.nonce !== 'string' || !sessionPattern.test(data.nonce) || typeof data.message !== 'string') return reply(503)
      headers.set('Set-Cookie', secureCookie(challengeCookie, data.nonce, 300))
      headers.set('Content-Type', 'application/json')
      return new Response(JSON.stringify({ message: data.message }), { status: 201, headers })
    }
    if (typeof data.token !== 'string' || !sessionPattern.test(data.token)) return reply(503)
    headers.append('Set-Cookie', secureCookie(challengeCookie, '', 0))
    headers.append('Set-Cookie', secureCookie(cookieName, data.token, 2592000))
    return reply(204)
  } catch {
    return reply(503)
  }
}
