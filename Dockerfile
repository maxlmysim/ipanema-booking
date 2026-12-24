FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY *.mjs *.sql ./
COPY public ./public
COPY test ./test
USER node
CMD ["node", "server.mjs"]
