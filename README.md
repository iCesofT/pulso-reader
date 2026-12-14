# Pulso Reader

RSS feed manager + read-later/bookmarks, self-hosted, single-user.

## Run

```bash
cp .env.example .env
docker compose up --build
```

App: http://localhost:3000
Meilisearch: http://localhost:7700

Ollama (optional), two options — set `OLLAMA_BASE_URL` in `.env`:

- Ollama in Docker: `OLLAMA_BASE_URL=http://ollama:11434`, then
  `docker compose --profile ollama up -d`
- Ollama already running on the host: `OLLAMA_BASE_URL=http://host.docker.internal:11434`
  (no profile needed). On Linux the host Ollama must listen on all
  interfaces: `OLLAMA_HOST=0.0.0.0`.

The value is only the default for the `ollama_base_url` setting; a value
saved in `/settings` overrides it.

Edit `.env` **before** your first `docker compose up` if you want
non-default credentials — `POSTGRES_PASSWORD` and `MEILI_MASTER_KEY` in
that file are read by `docker-compose.yml` via `${VAR:-default}`
interpolation (docker compose auto-loads `.env` from this directory),
so changing them there actually changes what the containers use.
Changing `.env` after the `pgdata`/`meilidata` volumes already exist
won't retroactively change stored credentials — recreate the volumes
(`docker compose down -v`) if you need to rotate them.

## Development (without Docker for web/worker)

```bash
docker compose up -d postgres meilisearch
pnpm install
pnpm --filter db generate && pnpm --filter db migrate
pnpm --filter web dev
pnpm --filter worker dev
```

## Testing

Tests run against a **dedicated test database**, never the dev
database — every test file's `afterAll` truncates whole tables, which
would destroy real data if pointed at `pulso_reader`. Create the
test database once (same Postgres server/container, separate
database):

```bash
docker exec -it <postgres-container> psql -U pulso -d pulso_reader -c "CREATE DATABASE pulso_reader_test;"
DATABASE_URL=postgres://pulso:pulso@localhost:5434/pulso_reader_test pnpm --filter db migrate
```

Then run tests as usual:

```bash
pnpm test
```

Each package's `test` script already points `DATABASE_URL` (and, where
needed, `MEILI_HOST`/`MEILI_MASTER_KEY`) at `pulso_reader_test` —
you don't need to set it yourself. A `vitest.setup.ts` in every package
that runs tests hard-fails immediately if `DATABASE_URL` doesn't
contain `_test`, as a guard against accidentally pointing tests at the
dev/compose database. Root `pnpm test` also runs packages sequentially
(not in parallel) since some tests across packages touch the same
settings keys.

## License

Copyright (C) 2026 iCesofT

Licensed under the [GNU Affero General Public License v3.0 or later](LICENSE).
If you run a modified version of Pulso Reader as a network service, you
must make your modified source code available to its users.
