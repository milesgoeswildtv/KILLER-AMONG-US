# NetwØrk progression adapter

The server reports terminal outcomes for hosted LOCKDOWN V3 and BLACKOUT when payout eligibility is established from authoritative seats. LOCKDOWN emits match completion. BLACKOUT also emits verified match results and escapes. Match IDs, NetwØrk OAuth subjects and event types form stable retry identifiers. Local play and bots do not generate awards.

Set `NETWORK_PROGRESSION_ENABLED=true`, point `NETWORK_PROGRESSION_URL` at the staging NetwØrk Edge Function, and set `NETWORK_PROGRESSION_ADAPTER_KEY` as a Worker secret. The NetwØrk Edge Function holds the SHA-256 digest. See the central [adapter contract](https://github.com/milesgoeswildtv/crashout-network/blob/main/docs/NETWORK_GAME_EVENTS_V1.md) for event availability, eligibility and verification before launch.

## Hosted staging

`wrangler.toml` defines `killer-among-us-staging` with its own Durable Objects, Supabase issuer, OAuth callback and event endpoint. The staging Supabase project is `ehoiimqjovoecqjgpksl`. Use that project's publishable key for the staging NetwØrk web build.

1. Host the staging NetwØrk web build with SPA routing for `/oauth/consent`. Configure staged Auth to use that site URL and consent path. Enable the project's `public.custom_access_token_hook` before enabling the OAuth server. Give the staging game its own confidential OAuth client with the exact staging callback. Use test accounts in the staging Auth project.
2. Set `CRASHOUT_OIDC_CLIENT_ID`, `CRASHOUT_OIDC_CLIENT_SECRET`, and `NETWORK_PROGRESSION_ADAPTER_KEY` as secrets on the staging Worker. Set `CRASHOUT_KILLER_AMONG_US_ADAPTER_KEY_SHA256` to the digest of that staging adapter key in the staging Supabase project.
3. Build with `npm run build:realtime` and `node scripts/build-rooms.mjs`. Run `npx wrangler deploy --env staging --dry-run` and confirm the stage bindings before deploying with `npx wrangler deploy --env staging`. Check that sign-in redirects to the staging issuer and that the staging event endpoint rejects an unsigned request.
4. Enable the economy and only the LOCKDOWN match-completion source event in staging. Finish an eligible hosted match with at least three verified test accounts. Check one accepted match-completion event per eligible player, deduplication on retry and one mission claim per player, reconciled against the CØIN and XP ledgers.
