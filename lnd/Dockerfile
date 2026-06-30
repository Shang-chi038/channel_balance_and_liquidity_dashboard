FROM lightninglabs/lnd:v0.18.4-beta

COPY lnd.conf /root/.lnd/lnd.conf
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 8080 9735 10009

ENTRYPOINT ["/entrypoint.sh"]
