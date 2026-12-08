# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
#
# Build the bundle first, from the repository root:  pnpm agent-relay:build
# then:  docker build -t bdobb-agent-relay server/agent-relay
FROM node:22-alpine
WORKDIR /app
COPY dist/relay.mjs ./relay.mjs
ENV BDOBB_RELAY_HOST=0.0.0.0 BDOBB_RELAY_PORT=8787
EXPOSE 8787
USER node
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8787/health || exit 1
CMD ["node", "relay.mjs"]
