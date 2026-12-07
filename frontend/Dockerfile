# frontend Dockerfile
# Note: the browser (not this container) is what actually calls the API
# Gateway — app.js has the Gateway URL baked in as http://localhost:5000,
# which works because Docker Compose/K8s both expose the Gateway on the
# HOST's port 5000. No env var wiring needed here; this container only
# serves static files.
FROM node:22-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY . .

EXPOSE 4000

CMD ["node", "server.js"]
