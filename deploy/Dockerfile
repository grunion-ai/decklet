FROM node:22-alpine
WORKDIR /app
COPY package.json template.html deck.html ./
COPY bin ./bin
COPY lib ./lib
ENV DECKLET_DATA=/data
CMD ["node", "bin/serve.mjs", "deck.html", "--host", "0.0.0.0"]
