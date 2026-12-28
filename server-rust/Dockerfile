# Multi-stage ultra-lightweight build for LocalWebtor Rust Backend
FROM rust:1.83-slim-bookworm AS builder

RUN apt-get update && apt-get install -y --no-install-recommends pkg-config libssl-dev ca-certificates && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY server-rust/Cargo.toml server-rust/Cargo.lock* ./
COPY server-rust/src ./src

RUN cargo build --release

FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates ffmpeg && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=builder /app/target/release/localwebtor-server /usr/local/bin/localwebtor-server
COPY public /app/public

ENV PORT=3000
ENV HOST=0.0.0.0
ENV PUBLIC_DIR=/app/public
ENV SAVED_DIR=/app/downloads
ENV LOW_DISK_MODE=1
ENV IDLE_TTL_MINUTES=15

EXPOSE 3000

CMD ["localwebtor-server"]
