# The observatory in a container (compose.yaml): web, board, relay, helper and recorder. It drives the creature
# containers through the host's container socket, as the helper does on a bare host, and loads the
# creatures' firewall into the host (host network, NET_ADMIN).
FROM docker.io/library/node:26-bookworm-slim
COPY --from=docker.io/library/docker:cli /usr/local/bin/docker /usr/local/bin/docker
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git openssl nftables util-linux sqlite3 \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --user-group --home-dir /nonexistent --shell /usr/sbin/nologin keeper \
 && useradd --system --user-group --home-dir /nonexistent --shell /usr/sbin/nologin keeper-relay \
 && useradd --system --user-group --home-dir /nonexistent --shell /usr/sbin/nologin keeper-probe \
 && useradd --create-home --shell /bin/bash creature \
 && usermod -aG creature keeper
# what the test of a model runs, as keeper-probe
RUN npm install --prefix /opt/pi --ignore-scripts --no-audit --no-fund --save-exact @earendil-works/pi-coding-agent@1.11.0 \
 && chmod -R a+rX /opt/pi \
 && npm cache clean --force \
 && rm -rf /root/.npm
COPY keeper/ /opt/keeper/
COPY deploy/container/firewall.nft /opt/keeper/deploy/firewall.nft
COPY deploy/container/observatory-entry.sh /usr/local/sbin/observatory-entry
RUN rm -rf /opt/keeper/test /opt/keeper/node_modules && chmod 0755 /usr/local/sbin/observatory-entry
ENV KEEPER_DATA=/var/lib/keeper CREATURE_DATA=/var/lib/creature CREATURES_DIR=/var/lib/creatures CREATURES_ENV_DIR=/etc/creatures \
    LIVES_DIR=/var/lib/creature-lives HELPER_SOCKET=/run/keeper/helper.sock CREATURE_HOME=/home/creature \
    CONTAINER_RUNTIME=docker CREATURE_IMAGE=localhost/creature SCREENSHOTS=off \
    WEB_HOST=0.0.0.0 WEB_PORT=8080 BOARD_HOST=0.0.0.0 BOARD_PORT=8090 BOARD_FED_PORT=8443 \
    RELAY_HOST=0.0.0.0 RELAY_PORT=8091
CMD ["/usr/local/sbin/observatory-entry"]
