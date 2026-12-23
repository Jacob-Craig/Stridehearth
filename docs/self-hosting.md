# Self-hosting a Stridehearth Server

Stridehearth is published as a container image for `linux/amd64` and `linux/arm64` at
`ghcr.io/jacob-craig/stridehearth` (ADR-0009). Pulling it needs no login. A Server needs PostgreSQL with PostGIS
and Redis alongside it. [`deploy/compose.yaml`](../deploy/compose.yaml) runs all three.

## Quick start

```sh
cd deploy
cp .env.example .env      # set POSTGRES_PASSWORD
docker compose pull
docker compose up -d
```

Open <http://localhost:8080>. The first account to register becomes the Administrator. On a closed Server, the
Administrator adds anyone else with invite links (ADR-0011).

The sample binds the port to `127.0.0.1`, so the Server is reachable only from the host itself. For access from
other machines, see [Exposing the Server](#exposing-the-server).

The first start can take a few minutes, because database migrations run before the app answers. The container
shows `starting` until its first successful healthcheck. The healthcheck passes only once the app can reach both
PostgreSQL and Redis. Failed checks during the 3-minute start period don't count. After it, three failed checks in
a row (30 seconds apart) turn the container `unhealthy`. `docker compose ps` shows the health, and
`docker compose logs -f stridehearth` shows progress.

## Registration Mode and the Administrator

A Server's Registration Mode decides who can create an account (ADR-0011). It is set with
`STRIDEHEARTH_REGISTRATION_MODE` in `.env`, and the sample's default is `closed`.

- **`closed`** (default). Only the first account on an empty Server can register itself. Everyone else needs an
  Invite. The sign-in screen says the Server is closed.
- **`open`**. Anyone who can reach the Server can create an account. Each account gets a storage and an upload quota:
  see [Quotas](#quotas), which also says what they do not cover.

The first account ever registered becomes the **Administrator**. Register it yourself straight after the first start,
before anyone else can reach the Server: until it exists, anyone who reaches the sign-up page can claim it. A Server
has at most one Administrator.

On a closed Server the Administrator adds people from the **Invites** page (`/invites`). An Invite is a single-use
link that lets one person choose their own username and password. It expires after 7 days, can be revoked before it
is used, and is shown only once, when you create it, so copy it then. Anyone with the link can use it. Invites work
the same way on an open Server.

Changing the mode means editing `.env` and running `docker compose up -d`, which recreates the Stridehearth
container. Existing accounts are unaffected. Any value other than `closed` or `open` stops the Server from starting.

## Quotas

Two limits stop one account filling the Server (ADR-0019). Both are per athlete, and the Administrator has them too.

| Variable | Open Server | Closed Server | Accepts |
| --- | --- | --- | --- |
| `STRIDEHEARTH_QUOTA_STORAGE_PER_ATHLETE` | `10GB` | no limit | A whole number and a unit, `KB`, `MB`, `GB` or `TB` (1 GB is 1024 MB), or `none` |
| `STRIDEHEARTH_QUOTA_UPLOADS_PER_DAY` | `2000` | no limit | A whole number of files, at least 1, or `none` |

A value you set applies whatever the Registration Mode; the defaults in the table apply when it is unset. Any other
value stops the Server from starting. The startup log states the limits in force, and warns when an open Server has
one set to `none`.

- **Storage** counts an athlete's Activities and everything kept with them. An hour's run with full sensor data takes
  about 0.2 MB, so 10 GB is roughly 50,000 hours. Indexes and PostgreSQL's own overhead come on top, so allow more disk
  than the sum of the quotas in use. An Import Batch is also refused if its unpacked files, with those still waiting to
  be imported, are larger than the room left.
- **Uploads** counts files, not requests: a `.zip` of 300 `.fit` files counts as 300, and files that cannot be read or
  were imported before count too. The day is the 24 hours from the athlete's first upload. An import that would go over
  is refused whole, and the message says how many files still fit. The default lets an athlete bring over two full
  archives (1,000 files each) a day. Counts are kept in Redis, so while Redis is unreachable single uploads are not
  counted, and Import Batches cannot run.

An athlete at their storage limit can still read, edit one at a time and delete everything they have. They cannot
upload, add an Activity by hand or edit in bulk until they delete some or you raise the limit. Lowering a limit never
deletes anything.

**Before opening a Server to the public internet**, know what this does not cover:

- The quotas limit each account, not the Server. The number of accounts is limited only by the sign-up limit (10
  attempts an hour from one address), so watch the disk, and lower the storage quota if it is small.
- Email addresses are not verified, so an account can be registered with an address its owner does not control.
- Put it behind TLS and set `SERVER_FORWARD_HEADERS_STRATEGY` as in [Exposing the Server](#exposing-the-server).
  Without it, sign-in and sign-up limits are shared by everyone behind the proxy.

## Image tags

| Tag | What it is |
| --- | --- |
| `X.Y.Z` | One Release. Pin this on a Server. |
| `X.Y`, `X`, `latest` | Floating tags that move to the highest Release in their range. |
| `edge` | The latest build of `main`, replaced on every merge. It is the pre-release channel. |
| `@sha256:…` | One exact image, whatever tags later point at. |

Pin an exact version or digest. A floating tag combined with an auto-updater can apply a One-way Release (one with
irreversible migrations) without anyone choosing to (ADR-0010).

The sample pins every image by digest, and the Stridehearth image by its version as well
(`:X.Y.Z@sha256:…`). Upgrading means editing the pin yourself:

- **Stridehearth.** Change the version and the digest together to move to the Release you want, after reading its
  notes. Docker pulls by the digest when both are given, so changing only the version leaves you on the old image.
  `docker buildx imagetools inspect ghcr.io/jacob-craig/stridehearth:X.Y.Z` prints a Release's digest. A One-way Release cannot be undone without a backup, and the Server
  takes one for you: see [Backups and going back](#backups-and-going-back).
- **PostgreSQL (PostGIS) and Redis.** Update the tag and digest when you choose to. You can copy them from the
  latest `deploy/compose.yaml` in this repository, which is kept current. Before copying, compare the PostgreSQL
  major version in the tag (for example `18` in `18-3.6`) with the one your Server runs, and copy only within the
  same major, unless you mean to do the dump and restore below. The Server's automatic backup covers only its own
  schema upgrades, not a PostGIS image change, so take a manual backup first (`docker compose exec -T postgres
  pg_dumpall -U "$POSTGRES_USER" > backup.sql`) before pulling a new PostGIS image. A major PostgreSQL version (for
  example 18 to 19) cannot read the old data directory without a dump and restore.

## Upgrading

Upgrade by hand, on a day you can spare a few minutes. Some Releases are One-way Releases: they contain database
migrations that the previous Release cannot read. The Server's automatic backup makes going back possible, but only
back to the state at the moment of the upgrade.

1. **Read the release notes** for every Release between yours and the one you want, and look for a One-way Release.
2. **Pick the version.** Edit the `image:` line of the `stridehearth` service to the exact version, for example
   `ghcr.io/jacob-craig/stridehearth:X.Y.Z`. Write down the previous value: you need it to go back.
3. **Pull and start.** From the directory holding your compose file:

   ```sh
   docker compose pull
   docker compose up -d
   docker compose logs -f stridehearth
   ```

   If the new Release has pending migrations, the Server first writes a `pg_dump` (see
   [Backups and going back](#backups-and-going-back)), then migrates. Wait for `docker compose ps` to show
   `healthy`.
4. **Check it.** Sign in and look at some activities. If something is wrong, go back as described below.

Your data lives in the named volumes, so `docker compose pull` and `docker compose up -d` never lose it.
`docker compose down -v` does delete the volumes, so never add `-v` unless you mean to wipe the Server.

### Auto-updaters and `latest`

Do not point an auto-updater (Watchtower, Diun in auto-apply mode, Renovate or Dependabot with auto-merge, or
anything that runs `docker compose pull` on a schedule) at a floating tag such as `latest`, `X` or `X.Y`. The updater
would pull a new Release and start it without you reading its notes, and if that Release is a One-way Release its
migrations run on your data, and the only way back is the restore described below, which loses what you recorded
since. If you use an auto-updater anyway, pin an exact `X.Y.Z` or digest, which it will leave alone (and exclude the
`stridehearth` container from it, for example with Watchtower's `com.centurylinklabs.watchtower.enable=false`
label), and upgrade by hand as above.

A digest pin is also something an updater has to be taught to move. Renovate and Dependabot update a digest only
when the reference carries a tag as well (`image:tag@sha256:…`) and the tool is configured to track digests (for
Renovate, the `docker:pinDigests` preset; for Dependabot, the `docker` ecosystem pointed at your compose file). A bare
`@sha256:…` reference is never updated by them, so treat it as a manual upgrade.

## Backups and going back

When a Stridehearth upgrade has pending database migrations, the Server first writes a `pg_dump` of its database to
`/app/backups` (the `backups` volume in the sample), named like
`stridehearth-v26-to-v28-20260304T050607Z.dump`: the schema versions it was taken between, then a UTC timestamp. It
keeps the latest three. If the dump fails, for example because the directory is not writable, the Server logs why,
applies no migration and does not start. A restart with nothing to migrate, and a first start on an empty database,
write no backup. The image bundles the PostgreSQL 18 client for this, which can dump PostgreSQL 18 and older
servers. A host directory mounted at `/app/backups` must be writable by uid 10001 (`chown 10001:10001 <dir>`).

`pg_dump` connects with the same settings as the Server, read from `SPRING_DATASOURCE_URL`,
`SPRING_DATASOURCE_USERNAME` and `SPRING_DATASOURCE_PASSWORD`. A plain `jdbc:postgresql://host:port/database` URL
needs nothing more. For other URLs:

- **Credentials.** `SPRING_DATASOURCE_USERNAME` and `SPRING_DATASOURCE_PASSWORD` win over `user=` and `password=` in
  the URL, which win over `user:password@` before the host. Percent-encode any `@`, `:`, `/` or `%` in them.
- **TLS.** `sslmode=` is passed on as it is. `ssl=true` alone means `verify-full`, while `ssl=true` with
  `sslfactory=org.postgresql.ssl.NonValidatingFactory` means `require`. `sslrootcert`, `sslcert` and `sslkey` are
  passed on. A PKCS#8 DER `sslkey` (the form the JDBC driver reads) is turned into the PEM form `pg_dump` needs for
  the length of the dump. An *encrypted* DER key cannot be handed to `pg_dump`, so the Server refuses to back up and
  does not start: give it an unencrypted key, kept readable only by uid 10001.
- **Several hosts** (`jdbc:postgresql://a:5432,b:5432/database`). The backup always dumps the primary, whichever host
  is listed first. If the URL also says `targetServerType=secondary`, `preferSecondary`, `slave` or `preferSlave`,
  the Server refuses to back up and does not start, because migrations have to run on the primary. Use
  `targetServerType=primary`, or list only the primary.
- A URL with a malformed `%` escape is refused the same way, naming the problem.

To go back to the Release you ran before a One-way Release, restore the dump taken at that upgrade, then run the old
Release. The dump replaces the whole database, so anything recorded since the upgrade is lost. Redis is not backed up
or restored: its state (such as rate-limit counters) starts over. Sign-in sessions live in the Server's memory, so
everyone has to sign in again after any restart or upgrade anyway.

`POSTGRES_USER` and `POSTGRES_DB` default to `stridehearth` in the sample compose file. Run these from the directory
holding your compose file, with the variables set in your shell (or typed in place):

```sh
# 1. List the dumps, and pick the one named for the upgrade you are undoing.
docker compose exec stridehearth ls -l /app/backups

# 2. Stop the Server and copy that dump out.
docker compose stop stridehearth
docker compose cp stridehearth:/app/backups/stridehearth-v26-to-v28-20260304T050607Z.dump ./restore.dump

# 3. Replace the database with it.
docker compose exec -T postgres dropdb -U "$POSTGRES_USER" --force "$POSTGRES_DB"
docker compose exec -T postgres createdb -U "$POSTGRES_USER" --template=template0 "$POSTGRES_DB"
docker compose exec -T postgres pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --exit-on-error < restore.dump
```

Create the database from `template0` so it is empty: the dump creates the PostGIS extension itself, and a template
that already has it would make `pg_restore --exit-on-error` stop. Then pin the Stridehearth image in your compose file
to the previous Release (the one you ran before the upgrade), and only then run `docker compose up -d`. Starting the
new image again would migrate the restored database forward once more.

If the Server container is gone (after `docker compose down`, for example), the dumps are still in the `backups`
volume, named `<project>_backups` (the project is the compose directory's name; `docker volume ls` shows it). Start
PostgreSQL with `docker compose up -d postgres`, replace steps 1 and 2 with the following, and carry on with step 3:

```sh
docker run --rm -v <project>_backups:/b:ro alpine ls -l /b
docker run --rm -v <project>_backups:/b:ro -v "$PWD":/out alpine cp /b/<dump-file-name> /out/restore.dump
```

Use your own dump's file name. The dumps are unencrypted copies of every athlete's data, kept on the same disk as the
database, so they do not protect against losing that disk. Copy them off the host (to a backup you trust) on a
schedule you choose.

## Repairing damaged FIT files (optional)

Stridehearth can try to repair a damaged FIT file on import with Garmin's Activity Repair Tool. The tool is not in the
image, because it is Garmin's separately licensed tool, so you download it yourself. To turn it on:

1. Download `ActivityRepairTool.jar` from Garmin's [fit-sdk-tools](https://github.com/garmin/fit-sdk-tools)
   repository (or the FIT SDK) on the host, for example to `./fit/ActivityRepairTool.jar`.
2. Mount it into the Stridehearth container, read-only, and point the Server at it. In `compose.yaml`, under the
   `stridehearth` service:

   ```yaml
       environment:
         FIT_REPAIR_TOOL_PATH: '/opt/fit/ActivityRepairTool.jar'
       volumes:
         - './fit/ActivityRepairTool.jar:/opt/fit/ActivityRepairTool.jar:ro'
   ```

   (Add the `FIT_REPAIR_TOOL_PATH` line to the existing `environment:` block and the mount to the existing `volumes:`
   list. The sample has both as comments.)
3. Run `docker compose up -d`.

The Server runs the tool with the container's own Java. If the path does not point to a file, the Server logs
`FIT repair tool not found` and carries on with repair turned off, so check the logs if repair does not seem to
work. A repair that fails or takes more than 30 seconds is skipped, and the file is reported as damaged.

A file cut short (for example when a watch's battery died mid-run) loses its summary. The tool rebuilds it, but
without the sport, so a repaired file is imported as a Workout. The athlete can change its sport on the Activity
page. Tested with `ActivityRepairTool.jar` 21.223.0.

## Environment variables

The image holds no configuration and no default credentials. Settings come from the container's environment. Any
Spring Boot property can be set this way: upper-case it and replace `.` and `-` with `_`. For example,
`stridehearth.import.concurrency` becomes `STRIDEHEARTH_IMPORT_CONCURRENCY`. The defaults are in
[`src/main/resources/application.yaml`](../src/main/resources/application.yaml).

### Required

The app refuses to start without these.

| Variable | Example |
| --- | --- |
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://postgres:5432/stridehearth` |
| `SPRING_DATASOURCE_USERNAME` | `stridehearth` |
| `SPRING_DATASOURCE_PASSWORD` | (secret) |
| `SPRING_DATA_REDIS_HOST` | `redis` |

### Commonly set

| Variable | Default | Notes |
| --- | --- | --- |
| `STRIDEHEARTH_REGISTRATION_MODE` | `closed` | `closed` lets only the first account register itself, and `open` lets anyone sign up (ADR-0011). Any other value stops the Server from starting. |
| `STRIDEHEARTH_QUOTA_STORAGE_PER_ATHLETE` | `10GB` if open, `none` if closed | The most one athlete may store. See [Quotas](#quotas). |
| `STRIDEHEARTH_QUOTA_UPLOADS_PER_DAY` | `2000` if open, `none` if closed | The most files one athlete may upload a day. See [Quotas](#quotas). |
| `SERVER_FORWARD_HEADERS_STRATEGY` | unset | Set it to `native` behind a reverse proxy. See below. |
| `SPRING_DATA_REDIS_PORT` | `6379` | |
| `SERVER_PORT` | `8080` | The image's healthcheck follows it. If you change it, change the container side of the compose `ports` mapping to match (for example `127.0.0.1:8080:9090`). |
| `FIT_REPAIR_TOOL_PATH` | empty | Optional path to Garmin's `ActivityRepairTool.jar`. Empty disables FIT repair. |

Never set `SPRING_PROFILES_ACTIVE=dev` on a Server. That profile has a known database password and opens
registration.

### Tuning

| Variable | Default | Notes |
| --- | --- | --- |
| `STRIDEHEARTH_HEATMAP_DRAW_THREADS` | `0` | How many threads may draw one busy Heatmap tile, counting the request's own. `0` means half the processors the container sees, at least 1, so one busy tile leaves CPU for imports and other work. The threads come from one pool shared by every tile, so concurrent tiles share them. `1` draws every tile on its request's thread alone. Lower it to leave CPU for other work on a shared host. A tile looks the same whatever the setting. |

## External weather (optional)

By default Stridehearth makes no outbound network call. The only temperature it knows for an Activity is the one the
device recorded. An Activity without one has no Ambient Temperature, so it gets no Heat Derating and counts as no heat
exposure. As the Operator you can opt in to look it up from the [Open-Meteo](https://open-meteo.com/) historical (ERA5)
archive. Athletes cannot turn it on for themselves.

| Variable | Default | Notes |
| --- | --- | --- |
| `STRIDEHEARTH_WEATHER_PROVIDER` | `none` | `none` sends nothing. `open-meteo` enables the lookup. Any other value also sends nothing. |
| `STRIDEHEARTH_WEATHER_ARCHIVE_LAG` | `P6D` | How old an Activity must be before it is looked up, as an ISO-8601 duration. The archive has no data for the last five days or so. |
| `STRIDEHEARTH_WEATHER_LOOKUPS_PER_RUN` | `100` | The most Activities looked up in one run. |
| `STRIDEHEARTH_WEATHER_RUN_BUDGET` | `PT2M` | The longest one run keeps looking up, as an ISO-8601 duration. Activities left over wait for the next run. |
| `STRIDEHEARTH_WEATHER_INTERVAL_MS` | `60000` | The pause between the end of one run and the start of the next, in milliseconds. |
| `STRIDEHEARTH_WEATHER_INITIAL_DELAY_MS` | `60000` | How long after start-up the first run waits, in milliseconds. |
| `STRIDEHEARTH_WEATHER_FAILURE_RETRY_AFTER` | `P30D` | How long an Activity the provider could not answer for waits before it is looked up again, as an ISO-8601 duration. |
| `STRIDEHEARTH_WEATHER_OPEN_METEO_BASE_URL` | `https://archive-api.open-meteo.com` | Where requests go. Change it only for a mirror or a self-hosted Open-Meteo. |
| `STRIDEHEARTH_WEATHER_OPEN_METEO_TIMEOUT` | `PT10S` | The connect and read timeout of one request, as an ISO-8601 duration. |

Only `STRIDEHEARTH_WEATHER_PROVIDER` usually needs setting. The others are read only while it is `open-meteo`.

What it sends, to `archive-api.open-meteo.com`, for each Activity without a device temperature that has a GPS start
point: its start point rounded to 0.1 degrees (about 11 km) and the UTC date it started. It never sends the route, the
athlete or anything else about the Activity. The Server's IP address is visible to Open-Meteo, as with any request.
Check Open-Meteo's terms for your use (the free API is for non-commercial use).

Lookups run in the background after an import has committed, about once a minute and up to 100 Activities or two
minutes at a time, so a slow or unreachable provider never delays or fails an import. When the provider is down, slow
or rate-limited, the run stops and the Activity is looked up again at the next run. When the provider answers that it
has nothing for the Activity (it rejects the request, answers with something that is not JSON, or has no value for
that hour), the Activity is kept with no weather and looked up again after 30 days. Once weather is found, the
Activity is never looked up again. The archive trails real time by about five days, so recent Activities wait. The
result (temperature, dew point, humidity and wind) is kept with the Activity and deleted with it. Switching the
setting back to `none` stops new lookups and keeps what was cached.

## Exposing the Server

The app serves plain HTTP. Sign-in passwords and session cookies cross that connection, so don't expose it to an
untrusted network without TLS.

- **Remote or internet access.** Keep the `127.0.0.1` binding and run a TLS-terminating reverse proxy on the same
  host (for example Caddy, Traefik or nginx) that forwards to `http://127.0.0.1:8080`. Also set
  `SERVER_FORWARD_HEADERS_STRATEGY=native` (see below).
- **Proxy in another container.** Put the proxy on the compose network and forward it to `http://stridehearth:8080`.
  Then the `ports` entry can be removed altogether.
- **Trusted LAN only.** Change the mapping to `'8080:8080'` to listen on every interface.

## Tips

- **Reverse proxy.** Behind a reverse proxy, set `SERVER_FORWARD_HEADERS_STRATEGY=native`. Sign-in and sign-up
  limits are then counted for each client's address from `X-Forwarded-For`, not for the proxy's address. Without
  it, every athlete shares one budget. With it, `X-Forwarded-For` is believed from any private-network address, so
  leave it unset when clients can reach the Server directly, or they can choose their own address.
- **Uploads volume.** The app runs as uid 10001 and writes only to `/app/temp-batches`, where import uploads are
  staged, and to `/app/backups` (below). A named volume mounted at either takes the right owner automatically. A host
  directory mounted there must be writable by uid 10001 (`chown 10001:10001 <dir>`).
- **Backups volume.** `/app/backups` holds the pre-migration `pg_dump`s; see
  [Backups and going back](#backups-and-going-back). Keep it on a volume, or the dumps go with the container.
- **Apple Silicon and other arm64 hosts.** The Stridehearth image runs natively. The sample uses
  `imresamu/postgis`, a multi-architecture PostGIS build, because `postgis/postgis` publishes only amd64. That image
  would run under emulation on arm64.
- **Health.** `/actuator/health` returns `UP` or `DOWN` with no details. It reports `DOWN` while PostgreSQL or Redis
  is unreachable. It is the only actuator endpoint exposed.
- **Building from source.** Run `docker build -t stridehearth .` at the repository root, then set `image:
  stridehearth` in the compose file.
