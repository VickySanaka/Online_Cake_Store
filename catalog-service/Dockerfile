# catalog-service Dockerfile
FROM node:22-alpine

WORKDIR /app

# Install deps first for better layer caching
COPY package.json ./
RUN npm install --omit=dev

# Copy application code
COPY . .

EXPOSE 4001

# NOTE: seeding is NOT run automatically here anymore. With multiple
# replicas (see k8s/catalog-service.yaml, replicas: 2), every pod running
# `node seed.js` on startup would race to clear + reinsert the same
# collection simultaneously. Seed once via `npm run seed` locally, or via
# the one-time Kubernetes Job in k8s/seed-job.yaml.
CMD ["node", "index.js"]
