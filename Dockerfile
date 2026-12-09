# Multi-stage Dockerfile for MAJAL on Cloud Run
FROM node:22-slim AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build
# Keep the previous builds' hashed /assets/ files for 14 days, so a tab opened before this
# deploy can still load its chunks instead of turning white. Never fails the build.
RUN node scripts/carry-over-retired-assets.mjs dist || true

FROM node:22-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY package*.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/firebase-blueprint.json ./firebase-blueprint.json
COPY --from=builder /app/firestore.rules ./firestore.rules

EXPOSE 3000

USER node

CMD ["node", "dist/server.cjs"]

