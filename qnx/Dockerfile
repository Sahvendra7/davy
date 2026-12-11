# The Linux that QNX's compiler and image builder run in. QNX itself is mounted, never copied in.
FROM ubuntu:22.04
RUN apt-get update && apt-get install -y --no-install-recommends make file openssh-client && rm -rf /var/lib/apt/lists/*
ENV HOME=/home/dev
RUN mkdir -p /home/dev/.qnx && chmod 777 /home/dev /home/dev/.qnx
WORKDIR /davy
