# Docker & Kubernetes Guide

Covers all 8 pieces: mongodb, event-bus, catalog-service, order-service,
rating-service, notification-service, auth-service, api-gateway, frontend.

## Prerequisites
- Docker Desktop installed and running
- For Kubernetes: enable Kubernetes in Docker Desktop settings, OR install
  minikube/kind separately. `kubectl` must be on your PATH.

## Option A — Docker Compose (easiest, good for local testing)

Gmail credentials aren't in the repo (they're secrets). Create a `.env`
file next to `docker-compose.yml` (same folder as this guide):
```
GMAIL_USER=your-real-gmail@gmail.com
GMAIL_APP_PASSWORD=your16digitapppassword
```
Docker Compose reads this automatically. If you skip it, notifications
still work but only log to the console instead of sending real email
(same fallback behavior as running locally).

From the project root:
```bash
docker compose up --build
```

This builds all 9 images (8 services + MongoDB pulled from Docker Hub)
and starts them wired together. Wait for the logs to settle, then seed
the catalog (only needed once — the volume persists after that):
```bash
docker compose exec catalog-service node seed.js
```

Test the full flow exactly as when running locally, except now
everything goes through the Gateway on port 5000:
```bash
curl http://localhost:5000/api/catalog/cakes
curl -X POST http://localhost:5000/api/auth/register -H "Content-Type: application/json" -d "{\"name\":\"Test\",\"email\":\"test@test.com\",\"password\":\"test123\"}"
# copy the "token" from the response, then:
curl -X POST http://localhost:5000/api/order/basket/items -H "Authorization: Bearer PASTE_TOKEN" -H "Content-Type: application/json" -d "{\"cakeId\":\"PASTE_A_CAKE_ID\",\"quantity\":1}"
```
Or just open **http://localhost:4000** in a browser — the frontend
already points at `http://localhost:5000`.

Stop everything with `Ctrl+C`, then `docker compose down` to remove
containers (add `-v` to also delete the MongoDB volume and lose seeded
data).

## Option B — Kubernetes

### 1. Build the images locally (no registry needed for local clusters)
```bash
docker build -t cake-delight/catalog-service:latest ./catalog-service
docker build -t cake-delight/order-service:latest ./order-service
docker build -t cake-delight/rating-service:latest ./rating-service
docker build -t cake-delight/notification-service:latest ./notification-service
docker build -t cake-delight/event-bus:latest ./event-bus
docker build -t cake-delight/auth-service:latest ./auth-service
docker build -t cake-delight/api-gateway:latest ./api-gateway
docker build -t cake-delight/frontend:latest ./frontend
```
(MongoDB uses the public `mongo:7` image — no build needed for it.)

If using **minikube**, point your shell's Docker client at minikube's
Docker daemon FIRST, then run the builds above:
```bash
eval $(minikube docker-env)                 # macOS/Linux
minikube docker-env | Invoke-Expression     # Windows PowerShell
```

### 2. Create the secrets (JWT_SECRET + Gmail credentials)
```bash
kubectl create secret generic cake-delight-secrets \
  --from-literal=JWT_SECRET=cakedelight-dev-secret-change-in-production \
  --from-literal=GMAIL_USER=your-real-gmail@gmail.com \
  --from-literal=GMAIL_APP_PASSWORD=your16digitapppassword
```
(Alternative: edit `k8s/secrets.yaml` with your own base64 values and
`kubectl apply -f k8s/secrets.yaml` instead — see the comments in that
file. Either way, do this before step 3.)

### 3. Apply everything else
```bash
kubectl apply -f k8s/mongodb.yaml
kubectl apply -f k8s/
```
(Applying mongodb.yaml first isn't strictly required — readiness probes
handle ordering — but it avoids a few harmless "waiting" retries in the
other pods' logs.)

### 4. Seed the catalog (one-time Job)
```bash
kubectl apply -f k8s/seed-job.yaml
kubectl logs job/catalog-seed        # should show "Seeded 7 cakes..."
kubectl delete job catalog-seed      # clean up; re-apply anytime to reseed
```

### 5. Check everything came up
```bash
kubectl get pods
kubectl get services
```
All pods should show `Running` and full readiness (e.g. `2/2`).

### 6. Reach the app

**minikube:**
```bash
minikube service frontend --url
minikube service api-gateway --url
```

**Docker Desktop Kubernetes:**
```
Frontend:    http://localhost:30400
API Gateway: http://localhost:30500
```
Open the frontend URL in a browser — its `app.js` expects the Gateway on
`localhost:5000` by default; Docker Desktop's NodePort won't match that
automatically. Easiest fix for a demo: `kubectl port-forward
svc/api-gateway 5000:5000` in a separate terminal so the frontend's
hardcoded URL works unmodified.

### 7. Watch notification-service react to a checkout
```bash
kubectl logs -f deployment/notification-service
```
Place an order through the frontend or via curl — you'll see the
`[NOTIFICATION]` line appear in the log stream in real time, and (if
Gmail credentials are set) a real email.

### Cleaning up
```bash
kubectl delete -f k8s/
kubectl delete secret cake-delight-secrets
```

## Design notes for your report

- **Service discovery**: every service finds others by Kubernetes Service
  DNS name (e.g. `http://catalog-service:4001`, `http://mongodb:27017`)
  — no hardcoded IPs, satisfying "service discovery handled through
  Kubernetes."
- **Single entry point**: only `api-gateway` and `frontend` are exposed
  via NodePort. Every other service — including `order-service` and
  `rating-service`, which used to be reachable directly — is `ClusterIP`
  only now, matching the brief's "API Gateway acts as the single entry
  point" requirement.
- **Readiness/liveness probes**: every Deployment probes `/health` (or
  MongoDB's ping), so Kubernetes won't route traffic to a pod that isn't
  ready, and restarts pods that go unhealthy — this is the "fault
  tolerance" the rubric asks for.
- **Independent scaling**: `catalog-service`, `order-service`,
  `rating-service`, `auth-service`, and `api-gateway` all run 2 replicas
  (stateless, safe to scale). `event-bus`, `notification-service`,
  `mongodb`, and `frontend` are intentionally kept at 1 replica:
  - `event-bus` keeps subscriptions in memory — replicas would each have
    an incomplete subscriber list.
  - `notification-service` would send duplicate emails per replica,
    since each would independently subscribe to the same event.
  - `mongodb` here is a single instance for simplicity, not a replica
    set — fine for a class project, but a real deployment would use a
    managed MongoDB (Atlas) or a proper replica set for durability.
  These are good, honest things to call out in your report as known
  limitations with a clear fix path (swap event-bus for RabbitMQ/Kafka,
  which handle exactly this with consumer groups).
- **Secrets management**: `JWT_SECRET` and the Gmail credentials are
  stored as a Kubernetes `Secret`, not hardcoded into the Deployment
  YAML — satisfies basic secret-handling hygiene, and mirrors how you'd
  do it in a real cluster (though a real production setup would use a
  proper secrets manager, not a base64-encoded Kubernetes Secret, which
  is only obfuscated, not encrypted, at rest by default).
- **One-time seeding via a Job**: `catalog-service` no longer seeds
  itself on every container start, because with `replicas: 2` both pods
  would race to clear and reinsert the same collection. `k8s/seed-job.yaml`
  runs the seed script exactly once instead — the correct Kubernetes
  pattern for "run this task once," as opposed to a long-running Deployment.
