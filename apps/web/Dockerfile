FROM node:22-slim AS base
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages ./packages
COPY apps/web ./apps/web
RUN corepack enable && pnpm install --frozen-lockfile
WORKDIR /app/apps/web
# Dummy URL: Next imports db at build to collect page data; no connection is made.
RUN DATABASE_URL=postgres://build:build@localhost:5432/build pnpm build
EXPOSE 3000
CMD ["pnpm", "start"]
