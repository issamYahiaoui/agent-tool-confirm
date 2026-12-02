# Build context: repository root.  docker build -f examples/nest-backend/Dockerfile .
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY ts/package.json ts/
COPY examples/nest-backend/package.json examples/nest-backend/
RUN pnpm install --frozen-lockfile --filter @countersign-example/nest-backend...
COPY ts ts
COPY examples/nest-backend examples/nest-backend
RUN pnpm --filter agent-tool-confirm build \
  && pnpm --filter @countersign-example/nest-backend build \
  && pnpm --filter @countersign-example/nest-backend deploy --prod --legacy /out

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/node_modules node_modules
COPY --from=build /out/package.json ./
COPY --from=build /repo/examples/nest-backend/dist dist
USER node
EXPOSE 3001
HEALTHCHECK --interval=5s --timeout=3s --retries=10 CMD wget -qO- http://127.0.0.1:3001/health || exit 1
CMD ["node", "--import", "./dist/telemetry.js", "dist/main.js"]
