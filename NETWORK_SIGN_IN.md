# Killeя Amøng Us website sign-in

The game is in development. The Network catalog advertises it with no launch link.

Website entry uses the CrashØut Network OAuth authorization code flow with PKCE, state and a signed ID token. Both the game page and the lobby APIs require the site's own Network session cookie. Lobby seat tokens are additionally bound to the verified Network subject. A returning signed-in player can enter the same lobby code to recover their seat. Existing development seat tokens lack Network ownership and do not grant access.

## Worker configuration

Register a separate confidential OAuth client in CrashØut Network with the exact HTTPS callback on the intended staging site, ending in `/api/auth/network/callback`. Configure `CRASHOUT_OIDC_CLIENT_ID`, `CRASHOUT_OIDC_CLIENT_SECRET`, `CRASHOUT_OIDC_REDIRECT_URI` and a random Worker secret `NETWORK_SESSION_SECRET` of at least 32 bytes. Keep these values in Worker configuration and secrets.

Run `npm ci` and `npm test`. Before any public release, verify sign-in and a private multiplayer match on the intended Worker. Confirm that unauthenticated visitors and other Network players cannot reuse a player's seat token.
