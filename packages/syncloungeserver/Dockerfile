# base environment
FROM node:24.24.0-alpine3.25@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f as base-stage
RUN mkdir /app && chown -R node:node /app
WORKDIR /app

# dependency environment
FROM base-stage as dependency-stage
RUN apk add --no-cache python3 make g++
USER node
COPY --chown=node:node package*.json ./
RUN SKIP_BUILD=true npm ci

# build environment
FROM --platform=$BUILDPLATFORM dependency-stage as build-stage
COPY --chown=node:node . .
RUN npm run build

# prod dependency environment
FROM dependency-stage as production-dependency-stage
RUN npm prune --production

# production environment
FROM base-stage as production-stage
# Apply Alpine fixes newer than the base digest and omit build-only npm tooling.
RUN apk upgrade --no-cache busybox busybox-binsh ssl_client \
    && apk add --no-cache tini \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

USER node
COPY --chown=node:node --from=production-dependency-stage /app/node_modules node_modules
COPY --chown=node:node --from=build-stage /app/dist .

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["/app/index.js"]
