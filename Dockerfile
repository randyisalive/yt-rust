# Stage 1: Build React + TypeScript frontend
FROM node:22-alpine AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig.json vite.config.ts CHANGELOG.md ./
COPY public ./public
COPY src ./src
RUN npm run build

# Stage 2: Build headless Rust server binary (yt-server)
FROM rust:1-bookworm AS backend
WORKDIR /app
COPY Cargo.toml ./
COPY crates ./crates
COPY src-tauri ./src-tauri
ENV CARGO_PROFILE_RELEASE_LTO=false \
    CARGO_PROFILE_RELEASE_CODEGEN_UNITS=4 \
    CARGO_BUILD_JOBS=2
RUN cargo build --release -p yt-server

# Stage 3: Minimal production runtime image
FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
RUN useradd -m -u 1000 ytrust && mkdir -p /data /app/logs && chown -R ytrust:ytrust /data /app
WORKDIR /app
COPY --from=backend /app/target/release/yt-server /app/yt-server
COPY --from=frontend /app/dist /app/dist
USER ytrust
ENV YT_HOST=0.0.0.0 \
    YT_PORT=3010 \
    YT_DATA_DIR=/data \
    YT_LOG_DIR=/app/logs \
    YT_STATIC_DIR=/app/dist
EXPOSE 3010
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3010/api/health || exit 1
ENTRYPOINT ["/app/yt-server"]
