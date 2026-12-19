FROM node:24-slim AS build
WORKDIR /app

COPY package*.json ./
COPY client/package*.json ./client/
RUN npm install && npm --prefix client install

COPY . .
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3001
ENV DATA_DIR=/app/data

COPY package*.json ./
RUN npm install --omit=dev

COPY server ./server
COPY --from=build /app/client/dist ./client/dist
COPY data/screensavers ./data/screensavers

EXPOSE 3001
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3001/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "server/index.js"]
