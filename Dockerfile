FROM node:22-alpine

WORKDIR /app
COPY package.json server.mjs index.html ./
COPY preview.png gameplay.png leaderboard.png favicon.svg robots.txt ./

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
ENV DATA_FILE=/app/data/leaderboard.json

RUN mkdir -p /app/data
VOLUME ["/app/data"]
EXPOSE 3000

USER node
CMD ["node", "server.mjs"]
