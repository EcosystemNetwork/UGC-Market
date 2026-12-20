# UGC Market server: long-lived Node process with ffmpeg. DATABASE_URL must point at Postgres.
# Mount a volume at /data (uploads, deliveries and rendered videos live there unless S3 is set).
FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core fontconfig openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
# vitest (dev only) wants newer @types/node than the app pins; harmless at runtime.
RUN npm ci --legacy-peer-deps --no-audit --no-fund && npx prisma generate
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Build-time placeholders only; the real values come from the host's environment.
RUN DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build SESSION_SECRET=build-only npm run build
ENV NODE_ENV=production
# db push refuses destructive changes unless told otherwise, so a risky schema change stops the deploy.
CMD ["sh", "-c", "npx prisma db push --skip-generate && exec npx next start -H 0.0.0.0 -p ${PORT:-3000}"]
