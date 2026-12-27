# Production Deployment & Cutover

> **Cutover Merge Hold:** **DO NOT MERGE** this PR until [`archnet-cfg`](https://github.com/ervinpopescu/archnet-cfg)
> merges its declarative Solux deployment and adopts `/var/www/solux` on `aslan`. Merging
> earlier stops push-to-main production deploys before `archnet-cfg` takes over.

## Production deployer (`archnet-cfg`)

[`archnet-cfg`](https://github.com/ervinpopescu/archnet-cfg) is the sole `aslan` production
deployer of `/var/www/solux`. It consumes Solux's reproducible Nix static PWA artifact
(`packages.x86_64-linux.site` in `flake.nix`) via a pinned revision in `archnet-cfg`'s
`flake.lock`.

The push-to-main SSH deployment workflow (`.github/workflows/cd.yml`) is retired to avoid
maintaining a dead workflow and to prevent a two-writer race against `archnet-cfg`'s
declarative drift gate on `/var/www/solux`. On Solux, `.github/workflows/ci.yml` continues
to run lint, format, typecheck, unit tests, Playwright E2E, `nix fmt -- --check flake.nix`,
and `nix flake check -L` on pull requests and `main` pushes without touching `aslan`.

## Ownership and rollout boundary

Solux owns the application source, the reproducible static build in `flake.nix`, and the
standalone/local deployment validator and script (`scripts/deploy.js`). `archnet-cfg` owns
the installed host Nginx configuration (routes, security headers, TLS) and production
rollout to `/var/www/solux` on `aslan`. Solux must not edit live `/etc/nginx` or reload host
Nginx; `infra/nginx.conf` is only a standalone local HTTPS proxy for development.

A required web-root, cache, service-worker, lifecycle, or routing change starts as an
application proposal or handoff. Do not copy host Nginx configuration into this
repository or create a second production config. Routing changes require archnet
review and source rollout before the dependent Solux artifact pin is updated. This is an
ownership contract, not an access-control boundary: documentation cannot restrict an
operator or agent with broader host privileges.

### Content Security Policy handoff

The production `connect-src` list is in `archnet-cfg`
(`etc/nginx/snippets/solux-security-headers.conf`). Solux needs these hosts:

| Host | Used for | Without it |
| --- | --- | --- |
| `https://photon.komoot.io` | Place search | Place search does not work. Coordinates, recent places, current location and map taps still do |

Deploy the header change **before** the Solux artifact that needs it.

## Local validation and fallback scripts

- `scripts/deploy.js` stays active for standalone/local target deploys (`npm run deploy` /
  `just deploy`) and for artifact validation (`npm run deploy:check` / `just deploy-check`
  and `validateDist`, which `flake.nix` runs inside `checks.x86_64-linux.site`).
- `scripts/receive-deploy.js` remains in the repository only for historical reference and
  manual fallback; `/usr/local/libexec/receive-deploy.js` on `aslan` can be retired after
  the `archnet-cfg` cutover is adopted.

## Post-merge host cleanup on `aslan` (operator steps)

Run these steps on `aslan` (and in GitHub repo settings) only **after** `archnet-cfg`'s
declarative Solux deployment is merged and adopted and this PR is merged:

1. **Retire `solux-deploy` SSH forced command & GitHub secrets:**
   - Remove the forced-command authorized key for `solux-deploy` (and lock or remove the
     `solux-deploy` system user if nothing else uses it).
   - Remove the `SOLUX_DEPLOY_PRIVATE_KEY` secret and `SOLUX_DEPLOY_HOST_KEY` repository
     variable (and the GitHub `production` environment if no longer used).
2. **Retire `/usr/local/libexec/receive-deploy.js` and receiver state:**
   - Remove `/usr/local/libexec/receive-deploy.js` (and `/usr/local/libexec/deploy.js` if
     not used by any manual operator workflow) and `/var/lib/solux-deploy/` (`staging/`,
     `state/state.json`, `lock`).
3. **Clean up `/var/www/solux` ACLs:**
   - Remove the `solux-deploy` access ACLs from `/var/www/solux` and `/var/www/solux/assets`
     (for example with `setfacl -x u:solux-deploy` / `setfacl -b`, or by restoring the
     pre-CD ACL backup) so ownership and modes align with `archnet-cfg` (`root:root`,
     `0755` directories, `0644` files).

## Reproducible Nix artifact

`flake.nix` defines a pinned, reproducible build of the static PWA (`packages.x86_64-linux.site`,
also exposed as `default`) using Node 24 from `.nvmrc` and `package-lock.json` via `importNpmLock`.
`checks.x86_64-linux.site` validates the built output with `scripts/deploy.js --dry-run`.

The Nix package builds and validates the static artifact; `archnet-cfg` pins a `solux`
revision in `flake.lock` to deploy that artifact to `/var/www/solux` on `aslan`.

To build and inspect the artifact locally:

```sh
nix build .#site --no-link --print-out-paths
nix flake check -L
```
