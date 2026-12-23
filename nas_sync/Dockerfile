FROM node:22-alpine

RUN apk add --no-cache tzdata \
    && cp /usr/share/zoneinfo/Asia/Kolkata /etc/localtime \
    && echo "Asia/Kolkata" > /etc/timezone

ENV TZ=Asia/Kolkata
ENV NODE_ENV=production

WORKDIR /app

COPY nas_sync/package.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY sync_sql_accounting.js ./
COPY nas_sync/run_loop.sh ./
RUN sed -i 's/\r$//' /app/run_loop.sh \
    && chmod +x /app/run_loop.sh \
    && mkdir -p /app/erp_sync_cache

ENTRYPOINT ["/app/run_loop.sh"]
