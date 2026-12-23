# Deploy your own copy

The site runs on the free plans of Cloudflare and Neon.

1. Create a Neon project. Run `migrations/0001_case_events.sql` as its owner.
2. Create the role that the website uses, with a password of your own: `create role website login password '...'`. Then run `migrations/0002_website_role.sql`.
3. Set `placement.region` in `wrangler.jsonc` to the region of your database.
4. Put the two public keys of your own Clerk application in `src/web/clerk.ts`. In Clerk, add `email` (`{{user.primary_email_address}}`) and `email_verified` (`{{user.email_verified}}`) to the session token.
5. Remove `SENTRY_DSN` from `wrangler.jsonc`, or put your own there.
6. Publish the site: `bun install && bun run deploy`. Wrangler asks you to sign in the first time.
7. Give the Worker the pooled connection string of the `website` role: `bunx wrangler secret put DATABASE_URL`.
8. Open `/api/health`. It must say `"provenSchedules": 8`.

A new address can take a minute to answer. Until then Cloudflare shows a page of its own.

## Go back to an earlier version

`bunx wrangler rollback` restores the last version of the code. Case history is not affected, because it lives in Postgres and only grows.
