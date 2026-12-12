# NetwØrk progression adapter

The server reports terminal outcomes for hosted LOCKDOWN V3 and BLACKOUT when payout eligibility is established from authoritative seats. LOCKDOWN emits match completion. BLACKOUT also emits verified match results and escapes. Match IDs, NetwØrk OAuth subjects and event types form stable retry identifiers. Local play and bots do not generate awards.

Set `NETWORK_PROGRESSION_ENABLED=true`, point `NETWORK_PROGRESSION_URL` at the staging NetwØrk Edge Function, and set `NETWORK_PROGRESSION_ADAPTER_KEY` as a Worker secret. The NetwØrk Edge Function holds the SHA-256 digest. See the central [adapter contract](https://github.com/milesgoeswildtv/crashout-network/blob/main/docs/NETWORK_GAME_EVENTS_V1.md) for event availability, eligibility and verification before launch.
