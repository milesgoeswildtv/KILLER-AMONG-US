# Degen Killers Club HQ playtest

[Open the staging game](https://killer-among-us-staging.afterdarklabs.workers.dev/realtime/). The game prompts for CrashØut NetwØrk sign-in before creating or joining a room. A host can fill open seats with bots to try a full lobby.

## What players see

The Killer sees their own Killer rig and the five Degen slots. Each Degen sees only the five Degen slots. The server filters the lineup for the signed-in seat, including during the countdown. A Degen and the Killer can select the same character's respective variants. Changing character clears Ready. The host starts after all six connected seats are ready.

A connected player can wait without making periodic HTTP sync requests. The room wakes clients on changes. A last-tab disconnect clears readiness and reserves the seat for 100 seconds. After that, the server releases it and transfers host if necessary. A quiet lobby expires one hour after creation under the game's existing rule.

[Desktop Killer view](hq-ready-room/Killer-HQ-Desktop.jpg) · [Phone Degen view](hq-ready-room/Degen-HQ-Phone.jpg)

## Measured traffic

The candidate gameplay build was commit `a8d2908dba46958ce04868530ffbb8517613caab` on the feature branch. The load sample ran against the bundled Worker in local workerd. Each seat used a separate local sign-in, game token and HQ socket. The active clients submitted movement and checked that the authoritative response acknowledged each input sequence.

| Metric | One six-player match | Two concurrent six-player matches |
| --- | ---: | ---: |
| Active sample | 20 seconds | 20 seconds |
| Successful input requests | 1,508 | 3,010 |
| Responses slower than the 80 ms input interval | 0 | 10 |
| Failed inputs | 0 | 0 |
| Input to acknowledged response, p95 | 15.81 ms | 27.86 ms |
| Guest join, p95 | 38.91 ms (5 joins) | 43.08 ms (10 joins) |
| Requests per second | 75.4 | 150.5 |
| Request / response body bytes | 175,030 / 5,114,380 | 349,364 / 10,350,728 |
| Room checkpoint writes during active window | 20 | 38 |
| Refresh frames / checkpoint writes during preceding 11.2 seconds of idle HQ | 0 / 0 | 0 / 0 |

The idle desktop and phone browsers also recorded zero HTTP sync requests over 11.2 seconds. The previous 290 ms polling loop would have generated about 74,500 HTTP requests per full waiting-room hour. Connecting, choosing, changing readiness, reconnecting and starting still use requests.

The active client targets one request every 80 ms. For an hour at 100% active occupancy, that projects to about 450,000 HTTP requests with 10 players, 900,000 with 20, 2.25 million with 50, and 4.5 million with 100. Multiply by the fraction of time actually in a match and the number of hours played. For example, 50 connected players spending half of a one-hour session in matches generate about 1.125 million active-play requests, plus lobby and account actions. The first scaling target is the in-match HTTP input loop.

Round-trip timings include local dispatch, simulation, projection and response reading. Byte counts exclude transport headers and asset downloads. Write counts came from a temporary probe of room checkpoint writes during the sample windows. This run did not measure hosted CPU, provider-billed operations, Internet latency, or account-wide quota headroom. For a 50-player launch decision, repeat on staging with representative signed-in clients and compare Workers, Durable Objects and account telemetry over the same window.

## Verification

- 105 root tests, 99 realtime tests and four Worker integration tests passed. The Worker tests covered six authenticated seats, private Degen snapshots, bot fill, simultaneous joins, capacity, duplicate start, quiet waiting, duplicate tabs, reconnects and host succession.
- Two Chromium clients exercised Ready and Unready and the existing role rigs at desktop and phone widths. A full local Worker restart restored the account's active match, seat, role and original deadline from persisted state.
- Cloudflare staging version `90d807d6-903d-464a-adf9-6fea096c51a9` served the new root and realtime pages, client JavaScript, a Killer rig, a character dossier, a downloadable card, the montage and its poster. Each response matched the build bytes. The staging roster returned 12 characters, signed-out room creation returned 401, and sign-in redirected to the staging Network issuer. Completing a real account sign-in and playing a full hosted match remain unverified.
- The artwork build replaces 59 published card and dossier images, including downloadable PNGs. The original files remain build inputs. Internal Worker names, account callbacks, progression events and role/rig identifiers retain their existing values for compatibility.
- Production release and billing are separate owner decisions. The previous staging version is `5724a84d-f52f-45b1-814a-89869cce7a87`. The staging rollback rehearsal was not run. An operator can select that previous version under the staging Worker's **Deployments** tab if a rollback is needed.

## Repeat the checks

Use Node 24 and install both locked dependency sets. Build the game, then start the project's local development Worker with local play enabled. In a second terminal, point the checks at that local origin.

```sh
npm ci
npm run build
npm test
npm --prefix prototypes/vertical-slice-001 run test:realtime
npm run dev
```

```sh
export KAU_BASE_URL=http://127.0.0.1:8787
node --test tests/realtime-worker.mjs
node scripts/measure-realtime-capacity.mjs 1 20
node scripts/measure-realtime-capacity.mjs 2 20
```
