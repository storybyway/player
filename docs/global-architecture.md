# Folio Global architecture

Audit baseline is `storybyway/player@2f882b9`. The tracked tree has no AGENTS.md. The reader H5, API, Agent, workbench, sync, shared contracts, migration registry and gateway have distinct deployment roles.

| Area | Current implementation | Global boundary |
| --- | --- | --- |
| Public H5 | TanStack Start in development. Production Nginx serves a Vite SPA and proxies public requests to the Node reader API for crawlable HTML. Existing titles, navigation and SEO are Chinese. | Serve English public routes against the same published read models. Give the Global deployment its own origin and sitemap. |
| Reader identity | Gin reader handlers use email codes, WeChat, native Apple and hashed sessions. Resend and local Mailpit already exist. | Reuse UUID and session patterns within a separate Global database. Disable domestic routes at the gateway and service. |
| Membership | Alipay membership orders, StoreKit purchases, reader plan periods and credit usage exist alongside a separate historical billing ledger. Prices in the reader plan use CNY fen. | Isolate China providers and historical rows. New Global orders feed independent entitlements and ledger entries via a single transaction. |
| Time and formatting | Reader quota SQL includes an Asia/Shanghai day boundary. Workbench has China-specific operational presentation. Supplier reconciliation uses UTC. | Set quota semantics explicitly, keep financial timestamps in UTC and localize presentation separately. |
| Content and Agent | Go owns published editions and reader data. Sync imports and publishes approved content. Pi Durable owns execution checkpoints and usage receipts. | Reuse stable work, character, chapter, scene and passage references. Keep AI runtime and publication ownership. Review human-facing prompt language independently. |
| Delivery | Gateway and image helpers use configured or placeholder origins, including domestic account redirects. CI builds static web assets, tests Go with PostgreSQL and runs gateway smoke checks. | Create a Global host, credentials, image delivery and database. Verify both SSR and the production ingress path. |

The migration ledger includes the historical baseline through 065 and incremental migrations through 085, including growth, exploration, story branches, reader credits, StoreKit subscriptions and companion packs. Preserve applied migrations. Review downstream production scripts and iOS routes whenever changing shared reader queries.

The highest-risk dependencies are portable identity, transfer-to-order association, finality, concurrent credit consumption, and translation rights. Import only approved content and assets across markets. Exclude reader and payment data from content export.
