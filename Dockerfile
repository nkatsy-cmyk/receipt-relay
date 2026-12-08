FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY contracts contracts
COPY src src
COPY web web
ENV HOST=0.0.0.0
EXPOSE 8787
USER node
CMD ["node","src/server.mjs"]
