# Sandbox image: runs all challenge code, for every runtime (Node and Python;
# Java is added with its challenge). A challenge's packages are not in the
# image: setup installs them into a volume mounted read-only at run time.
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates curl procps python3 python3-venv make g++ \
 && rm -rf /var/lib/apt/lists/*

# Containers run as the host user's UID, which has no passwd entry and no home.
# HOME is a tmpfs at run time; the directory exists so the mount point is there.
RUN mkdir -p /workspace /out /home/sandbox && chmod 1777 /home/sandbox /out
ENV HOME=/home/sandbox \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    CI=true \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PATH=/opt/venv/bin:$PATH

# Terminal startup file (prompt and command markers for the session log).
COPY bashrc /etc/lab/bashrc

# Bump together with imageVersion in server/src/config.ts and scripts/lib.mjs.
LABEL lab.image.version="3"

WORKDIR /workspace
CMD ["sleep", "infinity"]
