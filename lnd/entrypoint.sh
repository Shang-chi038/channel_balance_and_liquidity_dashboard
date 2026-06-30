#!/bin/sh
set -e

LND_DIR=/root/.lnd
WALLET_PASSWORD="${WALLET_PASSWORD:-liquidDemo2024!}"

# Always use the config baked into the image (not whatever is in the volume)
mkdir -p $LND_DIR
cp /etc/lnd/lnd.conf $LND_DIR/lnd.conf

# Start LND in the background
lnd &
LND_PID=$!

# Wait for the REST API to be reachable
echo ">>> Waiting for LND REST API..."
i=0
until curl -sk https://localhost:8080/v1/state > /dev/null 2>&1; do
  i=$((i+1))
  if [ $i -ge 90 ]; then
    echo ">>> LND did not start in time. Exiting."
    exit 1
  fi
  sleep 2
done
echo ">>> LND is up."

# Get current wallet state
STATE=$(curl -sk https://localhost:8080/v1/state | grep -o '"state":"[^"]*"' | cut -d'"' -f4)
echo ">>> Wallet state: $STATE"

# Base64-encode the wallet password (LND expects this)
PASS_B64=$(echo -n "$WALLET_PASSWORD" | base64)

if [ "$STATE" = "NON_EXISTING" ]; then
  echo ">>> Initializing new wallet..."
  SEED_JSON=$(curl -sk https://localhost:8080/v1/genseed)
  MNEMONIC=$(echo "$SEED_JSON" | grep -o '"cipher_seed_mnemonic":\[[^]]*\]')

  curl -sk -X POST https://localhost:8080/v1/initwallet \
    -H "Content-Type: application/json" \
    -d "{\"wallet_password\":\"$PASS_B64\",$MNEMONIC}" > /dev/null

  echo ">>> Wallet initialized. Waiting for macaroon..."
  sleep 10

elif [ "$STATE" = "LOCKED" ]; then
  echo ">>> Unlocking wallet..."
  curl -sk -X POST https://localhost:8080/v1/unlockwallet \
    -H "Content-Type: application/json" \
    -d "{\"wallet_password\":\"$PASS_B64\"}" > /dev/null
  echo ">>> Wallet unlocked."
  sleep 5
fi

# Print credentials to logs so you can copy them into the dashboard env vars
MACAROON_PATH="$LND_DIR/data/chain/bitcoin/testnet/admin.macaroon"
echo ""
echo "=========================================="
echo "COPY THESE INTO YOUR DASHBOARD ENV VARS:"
echo "=========================================="
echo "LND_MACAROON_HEX=$(od -A n -t x1 -v $MACAROON_PATH | tr -d ' \n')"
echo "LND_TLS_CERT=$(base64 -w0 $LND_DIR/tls.cert)"
echo "=========================================="
echo ""

wait $LND_PID
