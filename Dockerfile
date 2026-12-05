# One image for staging and production; settings come from the environment.
# Railway (and most hosts) build this automatically when it is in the repo.
FROM node:24-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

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
