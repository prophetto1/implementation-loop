# Implementation Loop sandbox image.
# Built from WSL Ubuntu Docker: one disposable container per pipeline run.
# The runner and all stage workers execute inside; the host repo is never touched.
#
# Fake-harness dry runs need only Node. For real workers, install your agent CLI
# and its launcher wrapper here; model API keys are injected at `docker run`
# time, never baked into the image.
FROM node:24-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates python3 \
 && rm -rf /var/lib/apt/lists/*

ENV PIPELINE_SANDBOX=1
WORKDIR /work/repo
