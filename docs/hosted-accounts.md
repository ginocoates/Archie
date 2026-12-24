# Hosted Archie accounts

The default local web editor works with browser files. Set `ARCHIE_WEB_MODE=hosted` for the private account experience. Hosted library rows open the owner’s saved models.

## Deployment configuration

| Variable | Value |
| --- | --- |
| `ARCHIE_PUBLIC_ORIGIN` | The canonical HTTPS origin of the app, without a path. |
| `ARCHIE_OIDC_ISSUER` | Trusted managed OpenID Connect issuer. |
| `ARCHIE_OIDC_CLIENT_ID`, `ARCHIE_OIDC_CLIENT_SECRET` | Confidential client values from the provider. Supply the secret server-side. |
| `ARCHIE_OIDC_RECOVERY_URL` | Managed recovery page on the issuer's HTTPS origin. It must restore access to the same provider identity. |
| `ARCHIE_DATABASE_URL` | PostgreSQL URL for the application runtime role. URI options are not accepted. |
| `ARCHIE_DATABASE_CA` | Optional PEM certificate authority for the database. Peer verification is always required outside loopback tests. |

Register exactly `<public origin>/auth/callback` with the identity provider. Enable self-service registration via [OIDC `prompt=create`](https://openid.net/specs/openid-connect-prompt-create-1_0.html), the authorization-code flow, S256 PKCE and confidential client authentication using `client_secret_basic`. See the [OpenID code-flow specification](https://openid.net/specs/openid-connect-core-1_0.html#CodeFlowAuth) and the [OpenID client's verification APIs](https://github.com/panva/openid-client). The provider owns credentials and recovery. The browser’s short-lived login binding expires by itself; the server consumes each login transaction once. Keep a recovered account's issuer and subject stable; a new subject is a different owner even when its email matches.

Run the SQL migrations under `apps/web/db/migrations` in filename order as the migration owner. Create `archie_runtime` as a non-inheriting, no-DDL login with no elevated database roles, then apply `apps/web/db/runtime-grants.sql` as the migration owner or database administrator. Use the runtime connection at application launch, not the migration login. Set an equivalent restricted default schema on the dedicated application database. Hosted runtime connections use certificate-verified [PostgreSQL TLS](https://node-postgres.com/features/ssl). Configure reverse proxy, hosting access and monitoring logs so the callback query, pre-authentication cookie, session cookies, secret environment settings and raw provider replies are not captured. Private pages and auth responses must not be cached by an edge or reverse proxy.

No production service is involved in the local acceptance suite. After building the web workspace, run `pnpm exec playwright test --config tests/acceptance/playwright.private-accounts.config.ts`. It uses a disposable local PostgreSQL 16 container and loopback protocol test provider. The explicit test flag accepts loopback HTTP only; do not set it in hosted deployments.

## Hosted model data

The model editor uses a private save endpoint and advances the revision once per accepted action. If another editor has saved first, reopen the drawing before editing again. Retrying an unresolved online save reuses its original request and finishes against the original receipt; it does not submit a second edit.

The hosted editor keeps Undo and Redo for the current opening. Reopening a saved drawing or resuming a browser draft starts with fresh history. Local file editing remains separate.

To verify the hosted editor with disposable identity and PostgreSQL fixtures after building the web workspace, run `pnpm exec playwright test --config tests/acceptance/playwright.hosted-models.config.ts`.

To delete a hosted model, open its review from the library and check the model name and drawing list. Cancel before submitting to keep the model. If confirmation has been sent but its result is unknown, retry that same review to verify the outcome. If the original tab closed with a deletion pending, use **Pending deletions** in the library. Archie checks the exact earlier request and stops it if the model is still there. If the outcome cannot be verified, keep the drawing under **Pending browser drafts**, export it or continue it separately. A stale review requires a new preview. A late save or destination receipt cannot recreate a deleted model.

The database rejects expired review tokens. To discard expired review metadata, periodically remove rows from `archie_hosted_deletion_reviews` where `expires_at <= now()`, or clean up expired web sessions to remove their reviews as well.


## Offline browser recovery

Once Archie has cached the public editor and opened a hosted drawing, edits made offline show **Pending in this browser**. Reopen the same drawing in the same browser profile to choose a draft. Separate tabs can hold separate drafts; resuming a draft transfers write access to that tab. **Open saved drawing** opens the latest acknowledged version in a separate editing session without taking over any draft. Once reconnected, Archie saves pending edits against the revision they started from. If the hosted revision changed, Archie preserves the draft and offers a separate recovered copy. It does not overwrite the hosted version.

Only the public editor shell and its static assets are cached by the service worker. Drafts live in browser storage, scoped to the signed-in owner. Sign-out locks access on that profile without deleting drafts. Sign back in as the same owner to resume them. Clearing the site's browser data removes drafts. Use **Export editable model** before closing if the status is **Unsaved locally** or says offline reopening is unavailable.

To check offline recovery after building the web workspace, run `pnpm exec playwright test --config tests/acceptance/playwright.hosted-offline-recovery.config.ts`.

When a recovered copy’s result is unknown, use **Check copy** to confirm the same request. You can export its frozen drawing or choose **Continue as a local draft** to keep working separately. That new drawing appears under **Local drafts** in the library, even if the hosted original is deleted. It stays in this browser until you explicitly publish it. A deleted copy is not restored by retrying its original request.

To verify this flow against disposable hosted services, run `pnpm exec playwright test --config tests/acceptance/playwright.hosted-reconnect-copy.config.ts` after building the web workspace.


## Import a desktop drawing

In the model library, choose **Import editable model…** and select the YAML from desktop Archie. The import creates a separate hosted model. The original file is not changed, and the imported model preserves the drawing’s internal references rather than inheriting the sender’s account or session.

If the import result is unconfirmed, **Check import** rechecks that same request. You can also find the pending file under **Local drafts** after reopening the browser. The importer checks both the portable-file limit and the hosted request limit before sending the drawing.

[Hosted restore and rollback rehearsal](hosted-restore.md)
