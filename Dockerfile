# Obraz produkcyjny: Node 24, bez zależności z npm.
# Wolumen /app/data jest montowany w chmurze; przy pierwszym starcie
# serwer kopiuje do niego gotowy indeks z /app/seed/stops.json.
FROM node:24-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package.json ./
COPY server.mjs ./
COPY lib ./lib
COPY public ./public
COPY scripts ./scripts
COPY seed ./seed

RUN mkdir -p /app/data

ENV PORT=8080
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.mjs"]