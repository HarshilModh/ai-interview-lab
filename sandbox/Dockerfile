# Sandbox image: runs all challenge code. Node only for now; Java and Python
# are added with their challenges.
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates curl procps python3 make g++ \
 && rm -rf /var/lib/apt/lists/*

# Containers run as the host user's UID, which has no passwd entry and no home.
# HOME is a tmpfs at run time; the directory exists so the mount point is there.
RUN mkdir -p /workspace /out /home/sandbox && chmod 1777 /home/sandbox /out
ENV HOME=/home/sandbox \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    CI=true

# Terminal startup file (prompt and command markers for the session log).
COPY bashrc /etc/lab/bashrc

# Bump together with imageVersion in server/src/config.ts and scripts/lib.mjs.
LABEL lab.image.version="2"

WORKDIR /workspace
CMD ["sleep", "infinity"]
