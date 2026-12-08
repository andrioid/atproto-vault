FROM node:24-slim
WORKDIR /plc
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.mjs ./
EXPOSE 2582
CMD ["node", "server.mjs"]
