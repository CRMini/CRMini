# Build on the same Linux family as the runtime (native better-sqlite3 binding).
FROM node:22-bookworm AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
    npm_config_nodedir=/usr/local
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    CRM_DB_DRIVER=postgres \
    CRM_ASSETS_DIR=/app/data/assets \
    HOSTNAME=0.0.0.0 \
    PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
# The PostgreSQL migration CLI reads these files at runtime; Next does not trace them.
COPY --from=build --chown=node:node /app/database/postgresql ./database/postgresql
USER node
EXPOSE 3000
CMD ["node", "server.js"]
