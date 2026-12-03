# Build context: repository root.  docker build -f examples/web/Dockerfile .
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY examples/web/package.json examples/web/
RUN pnpm install --frozen-lockfile --filter @countersign-example/web
COPY examples/web examples/web
# The colour and type tokens are shared with the site.
COPY site/style/tokens.css site/style/tokens.css
RUN pnpm --filter @countersign-example/web build

FROM node:22-alpine
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build /repo/examples/web/.next/standalone ./
COPY --from=build /repo/examples/web/.next/static examples/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "examples/web/server.js"]
