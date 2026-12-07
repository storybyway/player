import QRCode from 'qrcode'
import { escape } from './markup'
import { globalHome } from './paths'
import { translate as t } from './locale'

export const promotionPath = globalHome + 'app'

export function promotionEnabled() {
  return process.env.APP_PROMOTION_ENABLED === 'true'
}

function configuredLink(value: string | undefined) {
  if (!value) return
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && !url.username && !url.password) return url
  } catch {
    return
  }
}

const placements = ['home', 'work', 'account'] as const
type Placement = (typeof placements)[number]

export function promotionLink(placement: Placement) {
  return promotionEnabled()
    ? `<aside><a href="${promotionPath}?from=${placement}">${t('app')}</a></aside>`
    : ''
}

export async function promotionContent(request: URL, origin: string) {
  const rawSource = request.searchParams.get('from')
  const source = placements.find(placement => placement === rawSource) ?? 'direct'
  const regions = [...new Set((process.env.DOMESTIC_APP_REGIONS ?? '').split(',')
    .map(region => region.trim().toUpperCase()).filter(region => /^[A-Z]{2}$/.test(region)))].sort()
  const region = request.searchParams.get('region') ?? ''
  const labels = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' })
  const options = regions.flatMap(code => {
    const label = labels.of(code)
    return label ? [`<option value="${code}"${code === region ? ' selected' : ''}>${escape(label)}</option>`] : []
  })

  const destinations = [
    [t('appWebsite'), configuredLink(process.env.DOMESTIC_APP_LANDING_URL)],
    [t('appIOS'), configuredLink(process.env.DOMESTIC_APP_IOS_URL)],
    [t('appAndroid'), configuredLink(process.env.DOMESTIC_APP_ANDROID_URL)],
    [t('appOpen'), configuredLink(process.env.DOMESTIC_APP_DEEP_LINK)],
  ] as const
  const links = destinations.flatMap(([label, url]) => {
    if (!url) return []
    url.searchParams.set('utm_source', 'folio_global')
    url.searchParams.set('utm_medium', 'referral')
    url.searchParams.set('utm_campaign', 'domestic_app')
    url.searchParams.set('utm_content', source)
    return [`<li><a href="${escape(url.href)}" rel="noreferrer">${label}</a></li>`]
  })
  const regionForm = options.length && links.length ? `<form action="${promotionPath}">
<label for="app-region">${t('appRegion')}</label>
<select id="app-region" name="region" required>
<option value="">${t('appSelect')}</option>${options.join('')}</select>
<input type="hidden" name="from" value="${source}"><button>${t('appCheck')}</button>
</form>` : ''
  const available = regions.includes(region) && links.length
  if (!available) return `<p>${t('appSeparate')}</p>${regionForm}<p>${t('appUnavailable')}</p>`

  const qrUrl = new URL(promotionPath, origin)
  qrUrl.searchParams.set('from', source)
  qrUrl.searchParams.set('region', region)
  const qr = await QRCode.toString(qrUrl.href, { type: 'svg', width: 180 })
  return `<p>${t('appSeparate')}</p>${regionForm}<ul>${links.join('')}</ul>
<figure aria-hidden="true">${qr}<figcaption>${t('appScan')}</figcaption></figure>`
}
