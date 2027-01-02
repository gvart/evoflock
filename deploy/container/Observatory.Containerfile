# The observatory in a container (compose.yaml): web, board, helper and recorder, and the relay in one of its own. It drives the creature
# containers through the host's container socket, as the helper does on a bare host, and loads the
# creatures' firewall into the host (host network, NET_ADMIN).
FROM docker.io/library/node:26-bookworm-slim AS observatory
COPY --from=docker.io/library/docker:cli /usr/local/bin/docker /usr/local/bin/docker
# Ids of our own: the files they own are the host's too, where the numbers a system gives out (0-60000) are someone
# else's. 65536-99999 is given out by nobody: below are the creatures (60000 + number) and systemd, above the
# containers' ranges.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git openssl nftables util-linux sqlite3 tzdata \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --gid 70001 keeper && useradd --no-log-init --system --uid 70001 --gid 70001 --home-dir /nonexistent --shell /usr/sbin/nologin keeper \
 && groupadd --gid 70002 keeper-relay && useradd --no-log-init --system --uid 70002 --gid 70002 --home-dir /nonexistent --shell /usr/sbin/nologin keeper-relay \
 && groupadd --gid 70003 keeper-probe && useradd --no-log-init --system --uid 70003 --gid 70003 --home-dir /nonexistent --shell /usr/sbin/nologin keeper-probe \
 && groupadd --gid 70004 creature && useradd --no-log-init --create-home --uid 70004 --gid 70004 --shell /bin/bash creature \
 && usermod -aG creature keeper
# what the test of a model runs, as keeper-probe
COPY deploy/container/pi/ /opt/pi/
# one lost connection among some hundred ends npm, so it gets three tries
RUN { for i in 1 2 3; do [ "$i" = 1 ] || sleep 10; npm ci --prefix /opt/pi --ignore-scripts --omit=dev --no-audit --no-fund && break; done; test -x /opt/pi/node_modules/.bin/pi; } \
 && chmod -R a+rX /opt/pi \
 && npm cache clean --force \
 && rm -rf /root/.npm
COPY keeper/ /opt/keeper/
COPY deploy/container/firewall.nft /opt/keeper/deploy/firewall.nft
COPY deploy/container/observatory-entry.sh /usr/local/sbin/observatory-entry
COPY deploy/container/observatory-ids.sh /usr/local/sbin/observatory-ids
COPY deploy/update-engine.sh /usr/local/sbin/update-engine
RUN rm -rf /opt/keeper/test /opt/keeper/node_modules && chmod 0755 /usr/local/sbin/observatory-entry /usr/local/sbin/observatory-ids /usr/local/sbin/update-engine
ENV KEEPER_DATA=/var/lib/keeper CREATURE_DATA=/var/lib/creature CREATURES_DIR=/var/lib/creatures CREATURES_ENV_DIR=/etc/creatures \
    LIVES_DIR=/var/lib/creature-lives HELPER_SOCKET=/run/keeper/helper.sock CREATURE_HOME=/home/creature \
    CONTAINER_RUNTIME=docker CREATURE_IMAGE=localhost/creature SCREENSHOTS=off BARE_HOST=off \
    WEB_HOST=0.0.0.0 WEB_PORT=8080 BOARD_HOST=0.0.0.0 BOARD_PORT=8090 BOARD_FED_PORT=8443 \
    RELAY_HOST=0.0.0.0 RELAY_PORT=8091
CMD ["/usr/local/sbin/observatory-entry"]

# The whole house in one container (--target house), for a computer that is not a server: what the desktop app starts under
# "This computer". Windows and Mac have no Linux to put the observatory on, and compose.yaml wants a Linux host's network
# and folders. Here the observatory gets a container runtime of its own, so that nothing of it is on the computer but this
# container and one volume. See deploy/house/house-entry.sh.
FROM observatory AS house
COPY --from=docker.io/library/docker:29-dind /usr/local/bin/ /usr/local/bin/
COPY --from=docker.io/library/docker:29-dind /usr/local/libexec/docker/cli-plugins/docker-buildx /usr/local/libexec/docker/cli-plugins/
RUN apt-get update \
 && apt-get install -y --no-install-recommends iptables rsync tini \
 && rm -rf /var/lib/apt/lists/*
# what the creatures' image is built from, and the engine they are born with
COPY deploy/ /opt/evoflock/deploy/
COPY engine/ /opt/evoflock/engine/
COPY deploy/house/house-entry.sh /usr/local/sbin/house-entry
RUN rm -rf /opt/evoflock/engine/node_modules /opt/evoflock/engine/test && chmod 0755 /usr/local/sbin/house-entry
ENV EVOFLOCK_PLACE=docker
STOPSIGNAL SIGTERM
ENTRYPOINT ["tini", "--", "/usr/local/sbin/house-entry"]
CMD []

# without --target: the observatory alone
FROM observatory
