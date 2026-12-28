# Dockerfile listo para Coolify (build context = raíz del repositorio trocoTV)
FROM rust:1.83-slim-bookworm AS builder

RUN apt-get update && apt-get install -y --no-install-recommends pkg-config libssl-dev ca-certificates && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY server-rust/Cargo.toml server-rust/Cargo.lock* ./
COPY server-rust/src ./src

RUN cargo build --release

FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl ffmpeg && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=builder /app/target/release/localwebtor-server /usr/local/bin/localwebtor-server
COPY public /app/public

RUN mkdir -p /app/downloads /tmp/trocotv-cache

ENV PORT=3000
ENV HOST=0.0.0.0
ENV PUBLIC_DIR=/app/public
ENV DOWNLOAD_DIR=/tmp/trocotv-cache
ENV SAVED_DIR=/app/downloads
ENV LOW_DISK_MODE=1
ENV IDLE_TTL_MINUTES=15

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/api/health || exit 1

CMD ["localwebtor-server"]
