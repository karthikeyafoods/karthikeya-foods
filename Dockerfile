# One image for staging and production; settings come from the environment.
# Railway (and most hosts) build this automatically when it is in the repo.
FROM node:24-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# Where product photos are served from (e.g. an S3 bucket behind CloudFront). Inlined at build time.
ARG NEXT_PUBLIC_MEDIA_BASE_URL=""
ENV NEXT_PUBLIC_MEDIA_BASE_URL=$NEXT_PUBLIC_MEDIA_BASE_URL
# The public site address, so link previews (WhatsApp, Facebook, X) on
# prerendered pages point at the right site. Build stage only; the running
# server still reads SITE_URL from its own environment.
ARG SITE_URL=""
ENV SITE_URL=$SITE_URL
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
# Optional: the database CA bundle (for Amazon RDS, pass
# --build-arg DB_CA_BUNDLE_URL=https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
# and set DATABASE_CA_FILE=/app/certs/db-ca.pem at run time). Other hosts leave it empty.
ARG DB_CA_BUNDLE_URL=""
RUN mkdir -p certs && if [ -n "$DB_CA_BUNDLE_URL" ]; then node -e "fetch(process.argv[1]).then(async (r) => { if (!r.ok) throw new Error('CA download failed: ' + r.status); const t = await r.text(); if (!t.includes('BEGIN CERTIFICATE')) throw new Error('Not a PEM bundle'); require('fs').writeFileSync('certs/db-ca.pem', t); })" "$DB_CA_BUNDLE_URL"; fi

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000
# Everything the server, migrations and the db:* maintenance scripts need.
COPY --from=build /app /app
RUN rm -rf /app/.data /app/tests /app/backups && chown -R node:node /app
USER node
EXPOSE 3000
# Apply pending migrations (one deploy at a time), then serve.
CMD ["sh", "-c", "node scripts/migrate-deployed.mjs && exec node_modules/.bin/next start -H 0.0.0.0 -p ${PORT}"]
