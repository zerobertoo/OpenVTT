FROM node:24-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./

FROM base AS build
COPY packages ./packages
RUN pnpm install --frozen-lockfile && pnpm --filter @openvtt/client build

FROM base
COPY packages ./packages
COPY systems ./systems
RUN pnpm install --frozen-lockfile --prod --filter "@openvtt/server..."
COPY --from=build /app/packages/client/dist ./packages/client/dist

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    OPENVTT_DB=/data/openvtt.db
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://localhost:3000/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

WORKDIR /app/packages/server
# Starts as root only to hand the data directory to `node` (older images and restored backups leave root-owned files).
ENTRYPOINT ["/bin/sh", "-c", "if [ \"$(id -u)\" = 0 ]; then find /data ! -user node -exec chown -h node:node {} + && exec setpriv --reuid=node --regid=node --init-groups \"$0\" \"$@\"; fi; exec \"$0\" \"$@\""]
CMD ["node", "--import", "tsx", "src/main.ts"]
