# Global deployment

Provision a separate database, web origin, assets origin, session namespace, service credentials and monitoring. Route public H5 only to Global services. Preserve the domestic production configuration and prior migrations. Disable domestic authentication, callback and native purchase routes in the planned Global profile.

Configuration decisions include SITE_URL, DEFAULT_LOCALE, SUPPORTED_LOCALES, WALLET_CHAIN_ID, WALLET_RPC_URL, WALLETCONNECT_PROJECT_ID, TREASURY_ADDRESS, PAYMENT_TOKEN_ADDRESS, PAYMENT_TOKEN_DECIMALS, PAYMENT_CONFIRMATIONS, PAYMENT_ORDER_TTL, EMAIL_PROVIDER and EMAIL_PROVIDER_API_KEY. Keep private RPC and email credentials server-side.

App Promotion needs an enable flag, approved region rules, landing, iOS and Android URLs, a validated deep link and allowlisted UTM attribution. Show unavailable messaging when the region or device has no approved destination. Review QR content and confirm that account identities remain separate.

Run migrations on empty and upgraded staging databases before deploying. Verify public routes and metadata without cookies, check session boundaries, confirm event watcher lag and rehearse reconciliation and restore. Keep payment disabled until testnet acceptance and legal review.

**Decision Required** — confirm Global operating entity, target markets, approved images and App Promotion links. Validate regional payment rules, sanctions obligations, privacy, consumer protection and accessibility before commercial release.

## Public catalog staging

Set `FOLIO_GLOBAL_PUBLIC_ONLY=true` and `SITE_URL` to the HTTPS origin of the staging host. Run the existing reader-api service with `KNOWLEDGE_API_URL` pointed at the Global content API. Route the staging host directly to the reader-api through a TLS ingress that exposes only this service. The existing domestic gateway can still handle domestic redirects and must not be used as the isolation boundary. Verify a root redirect to /en/, English HTML and /en/sitemap.xml. The public-only reader process does not expose auth, domestic callbacks or native APIs. A rollout without `SITE_URL` leaves English production routes disabled.

App Promotion is disabled by default. When enabled, set `DOMESTIC_APP_REGIONS` to comma-separated two-letter region codes and configure only approved HTTPS destinations. The page uses explicit visitor region selection for download availability. Links include fixed UTM values and a placement from an allowlist. The QR code returns to the same region-specific Folio Global landing page. The deep-link setting accepts HTTPS universal links. Account placement awaits the Global account page.

Enable email with `FOLIO_GLOBAL_READER=true` in both Go API and reader-api after provisioning the separate Global reader database. The web listener requires `FOLIO_GLOBAL_PUBLIC_ONLY=true` and HTTPS `SITE_URL` for the Global session cookie. The Go service exposes only the Global reader endpoints and omits domestic reader payment callbacks in this profile. Keep Gin private behind the Global reader-api. Before opening registration, configure ingress throttling for account POST requests, verify independent reader credentials, and rehearse email delivery with `EMAIL_PROVIDER=mailpit` or the approved provider. Use `EMAIL_PROVIDER=resend`, `EMAIL_PROVIDER_API_KEY` and `AUTH_EMAIL_FROM` in the Go service environment for Resend.
