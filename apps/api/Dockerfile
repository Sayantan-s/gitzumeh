# DevTrack API and worker: one image, two entrypoints (architecture.md §4).
#   docker build -f apps/api/Dockerfile -t devtrack-api .        (from the repo root)
#   API:    docker run devtrack-api
#   Worker: docker run devtrack-api node dist/worker.js
# Run `prisma migrate deploy` as a release step, not on every replica start.

FROM node:24-bookworm-slim AS build
WORKDIR /repo
COPY package.json yarn.lock ./
COPY apps/api/package.json apps/api/package.json
RUN corepack enable && yarn install --frozen-lockfile --ignore-scripts
COPY apps/api apps/api
WORKDIR /repo/apps/api
RUN yarn build

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /repo
COPY package.json yarn.lock ./
COPY apps/api/package.json apps/api/package.json
RUN corepack enable && yarn install --frozen-lockfile --production --ignore-scripts && yarn cache clean
COPY --from=build /repo/apps/api/dist apps/api/dist
COPY --from=build /repo/apps/api/prisma apps/api/prisma
COPY --from=build /repo/apps/api/prisma.config.ts apps/api/prisma.config.ts
WORKDIR /repo/apps/api
ARG GIT_SHA=unknown
ENV OBSERVE_SERVICE_VERSION=$GIT_SHA
USER node
EXPOSE 3002
CMD ["node", "dist/main.js"]
