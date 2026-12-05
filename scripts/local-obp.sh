#!/usr/bin/env bash
# Optional: run your own OBP-API (official image) with a House Edge user, consumer and roles,
# then append OBP_* lines to .env so the app uses the "live" OBP backend. Tested on Linux (Docker, host network).
set -euo pipefail
NAME=obp-local; DATA="$PWD/.obp-data"; mkdir -p "$DATA"; chmod 777 "$DATA"
URL="jdbc:h2:/data/obpdb;AUTO_SERVER=TRUE;NON_KEYWORDS=VALUE"
docker rm -f $NAME >/dev/null 2>&1 || true
docker run -d --name $NAME --network host -v "$DATA:/data" -e OBP_HOSTNAME=http://localhost:8080 -e OBP_CONNECTOR=mapped \
  -e OBP_DB_DRIVER=org.h2.Driver -e "OBP_DB_URL=$URL" -e OBP_AUTHUSER_SKIPEMAILVALIDATION=true -e OBP_ALLOW_DIRECT_LOGIN=true \
  openbankproject/obp-api:latest >/dev/null
echo "waiting for OBP-API on :8080 (first boot ~30-60s)…"; until curl -sf localhost:8080/obp/v5.1.0/root >/dev/null; do sleep 3; done
PASS="HouseEdge#$(openssl rand -hex 6)"; KEY=$(openssl rand -hex 20); SECRET=$(openssl rand -hex 20)
UID_=$(curl -s -X POST localhost:8080/obp/v2.0.0/users -H 'Content-Type: application/json' \
  -d "{\"email\":\"houseedge@example.com\",\"username\":\"houseedge\",\"password\":\"$PASS\",\"first_name\":\"House\",\"last_name\":\"Edge\"}" \
  | python3 -c 'import json,sys;print(json.load(sys.stdin)["user_id"])')
sql() { docker exec $NAME java -cp /app/obp-api.jar org.h2.tools.Shell -url "$URL" -user "" -password "" -sql "$1" >/dev/null; }
sql "INSERT INTO CONSUMER (NAME,KEY_C,SECRET,ISACTIVE,DESCRIPTION,DEVELOPEREMAIL,APPTYPE,CONSUMERID,CREATEDBYUSERID,CREATEDAT,UPDATEDAT,PERSECONDCALLLIMIT,PERMINUTECALLLIMIT,PERHOURCALLLIMIT,PERDAYCALLLIMIT,PERWEEKCALLLIMIT,PERMONTHCALLLIMIT) VALUES ('House Edge','$KEY','$SECRET',TRUE,'House Edge local','houseedge@example.com','Confidential','$(uuidgen)','$UID_',NOW(),NOW(),-1,-1,-1,-1,-1,-1)"
grant() { sql "INSERT INTO MAPPEDENTITLEMENT (MENTITLEMENTID,CREATEDAT,UPDATEDAT,MUSERID,MROLENAME,MBANKID,MCREATEDBYPROCESS) VALUES ('$(uuidgen)',NOW(),NOW(),'$UID_','$1','$2','manual')"; }
for r in CanCreateBank CanCreateHistoricalTransaction CanCreateEntitlementAtAnyBank; do grant $r ""; done
for r in CanCreateAccount CanCreateHistoricalTransactionAtBank; do grant $r house-edge-bank; done
{ echo "OBP_BASE_URL=http://localhost:8080"; echo "OBP_USERNAME=houseedge"; echo "OBP_PASSWORD=$PASS"; echo "OBP_CONSUMER_KEY=$KEY"; echo "OBP_CONSUMER_SECRET=$SECRET"; } >> .env
echo "done: OBP-API self-hosted with roles; credentials appended to .env (restart npm start)."
