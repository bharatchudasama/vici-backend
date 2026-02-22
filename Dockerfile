# ============================================================
# VICI Backend — Production Multi-Stage Dockerfile
# Architecture: Stateless NestJS — "Launch on Railway, Scale to AWS ECS"
# Usage:
#   Build:   docker build -t vici-backend .
#   Run:     docker run -p 3000:3000 --env-file .env vici-backend
# ============================================================

# ── Stage 1: Install ALL dependencies (including devDeps for build) ─────────
FROM node:20-alpine AS deps
WORKDIR /app

# Install dependencies first (layer-cached unless package files change)
COPY package*.json ./
RUN npm ci

# ── Stage 2: Compile TypeScript ──────────────────────────────────────────────
FROM node:20-alpine AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Compile to /app/dist
RUN npm run build

# ── Stage 3: Minimal production runner ───────────────────────────────────────
FROM node:20-alpine AS runner
WORKDIR /app

# Security hardening: non-root user (Railway and ECS both support this)
RUN addgroup --system --gid 1001 nodejs \
 && adduser  --system --uid 1001 nestjs

ENV NODE_ENV=production
ENV PORT=3000

# Install ONLY production dependencies (no devDeps, no build tools)
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy compiled application
COPY --from=builder /app/dist ./dist

# Copy static demo UI (served at GET / by ServeStaticModule)
COPY --from=builder /app/public ./public

# Drop privileges — container is fully stateless (no local disk writes)
USER nestjs

EXPOSE 3000

# Health check: required for Railway routing and AWS ALB target group
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["node", "dist/main"]
