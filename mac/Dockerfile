# Jarvis netværksbro i Docker (Raspberry Pi, NAS, Linux-server).
# Kræver netværk i "host"-tilstand – ellers kan broen ikke høre enhederne på dit netværk (mDNS/SSDP er multicast).
#
#   docker compose -f mac/docker-compose.bridge.yml up -d        (første gang med JARVIS_PAIR_CODE=KODE)
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends net-tools iputils-ping \
    && rm -rf /var/lib/apt/lists/* && useradd -m -u 1000 jarvis && mkdir /data && chown jarvis /data
COPY --chown=jarvis . /src
RUN pip install --no-cache-dir /src
USER jarvis
ENV JARVIS_MAC_HOME=/data PYTHONUNBUFFERED=1
VOLUME /data
# Parrer med koden fra appen første gang (Mere → Enheder → Broer → Lav kode), kører derefter for altid.
ENTRYPOINT ["sh", "-c", "if ! grep -q '\"token\": \"jdv_' /data/config.json 2>/dev/null; then [ -n \"$JARVIS_PAIR_CODE\" ] || { echo 'Sæt JARVIS_PAIR_CODE=KODE (fra appen) første gang'; exit 1; }; jarvis-mac pair \"$JARVIS_PAIR_CODE\" --name \"${JARVIS_BRIDGE_NAME:-Netværksbro}\" || exit 1; fi; exec jarvis-mac run"]
