# Hosted mode as one container: the server, and the pages it serves. How to try it: README.md, "Hosted mode".
# Secrets are never part of the image. They are given to the container when it starts.

FROM node:22-bookworm-slim AS page
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --ignore-scripts --no-audit --no-fund -w web
COPY web web
# The painted sky of the landing page, which the app shows too.
COPY site/sky.webp site/
RUN npm run build -w web

FROM node:22-bookworm-slim
WORKDIR /app
# The server uses git to put rounds together and to compare files.
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
# No install scripts: they build the terminals of local mode, which hosted mode does not have.
RUN npm ci --ignore-scripts --omit=dev --no-audit --no-fund -w server && npm cache clean --force
COPY server/tsconfig.json server/
COPY server/src server/src
COPY challenges challenges
COPY templates templates
COPY site site
# The names of the prepared images at E2B are worked out from these files.
COPY sandbox sandbox
COPY --from=page /app/web/dist web/dist
# The one folder the server writes to. It holds working copies; the rounds themselves are in the database.
RUN mkdir attempts-hosted && chown node:node attempts-hosted
USER node
ENV NODE_ENV=production REHEARSE_MODE=hosted
EXPOSE 4310
# Without the database, so that watching does not keep it awake.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.API_PORT || 4310}/api/health/live`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# The commit it was made from, so that anybody can see which version is online. Last, because it changes every time.
ARG REVISION=
ENV REVISION=$REVISION
WORKDIR /app/server
# Node itself, not npm, gets the signal to stop. The server needs up to 40 seconds after it.
CMD ["node", "--import", "tsx", "src/index.ts"]
