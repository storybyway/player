# Web3 payments

Evaluate Base with native USDC for low fees and established EVM tooling. Ethereum mainnet generally has more costly confirmation. Native tokens expose users to price movement. USDT availability and wallet or exchange support vary by network and market. Compare on-ramp access, native gas requirements, issuer constraints, RPC finality semantics and refund cost before approval. Use Base Sepolia as a candidate test environment.

Orders own an immutable snapshot of fiat minor units, quoted token units, chain, token, payer, treasury, expiry and product version. Keep order creation idempotent per reader and request key. Reused keys with different payloads conflict. Persist candidate attempts separately and enforce unique settlement ownership by chain, hash and event index.

A direct transfer does not carry a trusted order ID. For launch, serialize active quotes by chain, token, treasury, payer and exact amount. Reject ambiguous historical or expired matches, including repeated quotes whose payment windows could overlap. Persist the first observed block and quote start block. Send ambiguous funds to reconciliation. Require strong explicit association before unattended fulfillment.

Authenticate RPC chain ID and verify canonical receipt, successful execution, exact ERC-20 Transfer log, token, payer, treasury and integer amount. Record block hash and log index. The watcher scans bounded ranges with a persisted cursor, rechecks recent blocks and retries provider failures with backoff and an independent fallback. Store submitted, confirming, settled, expired and review states. Before finality a reorg returns the attempt to pending. A post-settlement reorg triggers incident review and audited entitlement correction. Handle wrong chain, token and treasury as unmatched, failed transaction as failed attempt, and underpayment, overpayment, late or duplicate deposits as manual review. Reconcile even if the client never submitted a hash.

Settle the payment, record audit events and grant entitlement once in the same PostgreSQL transaction. Refund records track requested, approved, executed and verified states. Verify a distinct outgoing transfer and record membership adjustments. Treasury execution stays with an authorized human and independently audited custody.

**Decision Required** — approve chain, issuer, treasury custody, finality policy and operating jurisdictions before enabling settlement. No mainnet transfer is needed for implementation.

## Read-only testnet verification

Base Sepolia with test USDC is approved for development. The read-only verifier targets chain 84532 and the native test USDC contract at `0x036cbd53842c5426634e7929541ec2318f3dcf7e` (six token decimals). Use `go -C apps/api run ./cmd/verify-testnet-payment -tx … -payer … -units … -created … -expires … -confirmations …` with `WALLET_RPC_URL` and `TREASURY_ADDRESS` set in the server-side environment. It checks the chain, transaction receipt, ERC-20 log, participating addresses, amount, block timestamp, depth and the finalized block. The command reports evidence for a supplied quote and sends no transactions. Order linkage, watcher persistence, fallback RPC, and entitlement settlement remain follow-up work.
