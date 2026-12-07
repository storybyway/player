# Global migration plan

1. Inventory public paths, schemas, market-specific integrations and production ingress. Keep a release checklist per phase and preserve the domestic deployment.
2. Add English discovery and stable localized paths. Backfill approved translations by entity ID and revision, keeping original text visible with a translation status. Validate canonical URLs and sitemap against deployed HTML.
3. Give Global its own PostgreSQL database and cookie origin. Verify that account creation, linking and sessions cannot cross deployments before enabling wallet or email authentication.
4. Add provider-neutral payment orders and reconciliation. Confirm a test network and token, then validate normal and adversarial state transitions with deterministic RPC fixtures and an authorized test wallet.
5. Connect payment settlement and membership grants transactionally. Exercise concurrent credit reservation, retry and refund paths with PostgreSQL.
6. Extend localized reading and AI interaction, enable configured App Promotion and verify accessibility and mobile wallet return flows.
7. Rehearse fresh migration, backup and restore under staging credentials. Run application, gateway, SSR and live staging checks before launch.

Add schema through the existing ordered registry. Start with a content-only copy, preserve primary keys and published revisions, and compare row counts and stable routes. Build Global data in its own schema lifecycle. Roll back application versions with features disabled while retaining financial records and reconciliation jobs. Restore into a separate database first.
