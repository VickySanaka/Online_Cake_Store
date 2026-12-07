# Cake Delight — Cloud Native Microservices Capstone

## Progress so far
- [x] auth-service — MongoDB, registration, login, bcrypt password hashing, JWT
- [x] api-gateway — single entry point, verifies JWT, routes to every service
- [x] catalog-service — MongoDB, cake listing, filtering, details
- [x] order-service — MongoDB, basket, checkout, publishes order.completed event
- [x] event-bus — lightweight pub/sub over HTTP (simulated message broker)
- [x] rating-service — MongoDB, submit/update ratings, average calculation
- [x] notification-service — MongoDB, subscribes to order.completed, sends REAL email via Gmail SMTP
- [x] frontend — plain HTML/CSS/JS single-page app with real login/register (browse, basket, checkout, orders, ratings)
- [x] Docker + Kubernetes — see DOCKER_K8S_GUIDE.md (covers MongoDB, auth-service, api-gateway, frontend — fully updated)
- [x] API documentation — docs/API_DOCUMENTATION.md
- [x] Database schema — docs/DATABASE_SCHEMA.md
- [x] Event/message contract — docs/EVENT_CONTRACT.md
- [ ] Short end-to-end demo recording — not yet done, see note at bottom

All core deliverables from the capstone brief are now covered except the
demo recording.

## Architecture: how auth + the Gateway fit together

The frontend talks ONLY to the API Gateway (port 5000) — never directly to
any other service. The Gateway has two jobs:

1. **Routing** — forwards `/api/catalog/*` → catalog-service, `/api/order/*`
   → order-service, `/api/rating/*` → rating-service, `/api/auth/*` →
   auth-service, `/api/notification/*` → notification-service.
2. **Authentication** — `/api/order/*` and `/api/rating/*` require a valid
   login token (JWT). The Gateway verifies the token and injects TRUSTED
   `x-customer-id` / `x-customer-name` / `x-customer-email` headers before
   forwarding — it strips and ignores anything the client tried to set
   itself. This is why order-service and rating-service didn't need to
   change: they already trusted those headers; now the Gateway guarantees
   they're correct instead of just self-reported.

`/api/catalog/*` and `/api/auth/*` are public — you can browse cakes and
register/log in without a token. Everything else requires being logged in.

**auth-service** and **api-gateway** must share the same `JWT_SECRET` (see
each one's `.env.example`) — a working default is built in so the project
runs out of the box, but change it before using this beyond a class project.

## Running services locally

### Easiest way — one click, one terminal

First time only, install everything:
```bash
npm run install-all
```

Then either:
- **Click the ▶️ next to "start"** in VS Code's **NPM SCRIPTS** panel (Explorer
  sidebar, below your file tree — expand it if collapsed), or
- Press **Ctrl+Shift+B** (runs the default build task), or
- **Terminal menu → Run Task... → "Start Cake Delight (all services)"**

This starts all 8 services together in one terminal, each line prefixed
with its service name in its own color (`[catalog]`, `[gateway]`, etc.) so
you can still tell which log came from where. **Ctrl+C once stops
everything** — no need to close 8 terminals individually.

Requires MongoDB already running in the background (installed as a
Windows service, so it should already be up — see the MongoDB setup
notes earlier in this conversation if not).

If you'd rather see logs, or need to restart just ONE broken service
without restarting everything, run it in its own terminal instead — see
below.

### Manual way — one terminal per service

Each service needs its own terminal (they run at the same time). **Start
in this order** — auth-service and event-bus first (things depend on
them), api-gateway last (it needs everything else already listening).

**Terminal 1 — Catalog Service (port 4001)**
```bash
cd catalog-service
npm install
npm run seed
npm start
```

**Terminal 2 — Event Bus (port 4005)**
```bash
cd event-bus
npm install
npm start
```

**Terminal 3 — Order Service (port 4002)**
```bash
cd order-service
npm install
npm start
```
Order Service depends on Catalog Service (to validate cakes) and Event Bus (to publish
order.completed) — start those first.

## Trying it out

```bash
# Add item to basket (customer identified by header for now, no auth yet)
curl -X POST http://localhost:4002/basket/items \
  -H "Content-Type: application/json" -H "x-customer-id: alice" \
  -d "{\"cakeId\":1,\"quantity\":2}"

# View basket
curl -H "x-customer-id: alice" http://localhost:4002/basket

# Checkout — creates order, clears basket, publishes order.completed event
curl -X POST -H "x-customer-id: alice" http://localhost:4002/checkout

# View past orders
curl -H "x-customer-id: alice" http://localhost:4002/orders
```

**Terminal 4 — Rating Service (port 4003)**
```bash
cd rating-service
npm install
npm start
```

```bash
# Submit a rating for cake 1 (1-5 stars). Re-rating the same cake updates
# your previous rating instead of creating a duplicate.
curl -X POST http://localhost:4003/cakes/1/ratings \
  -H "Content-Type: application/json" -H "x-customer-id: alice" \
  -d "{\"stars\":5,\"comment\":\"Amazing!\"}"

# All ratings for a cake
curl http://localhost:4003/cakes/1/ratings

# Average + count for a cake
curl http://localhost:4003/cakes/1/ratings/summary
```

**Terminal 5 — Notification Service (port 4004)**

Start this AFTER event-bus is already running — it subscribes itself to
"order.completed" on startup.

```bash
cd notification-service
npm install
npm start
```

You should see: `Subscribed to order.completed events on the event bus`

**Terminal 6 — Auth Service (port 4006)**
```bash
cd auth-service
npm install
npm start
```
You should see: `Connected to MongoDB: cakedelight_auth` then `Auth service running on port 4006`

**Terminal 7 — API Gateway (port 5000)**

Start this LAST — after every other backend service is already running.
```bash
cd api-gateway
npm install
npm start
```
You should see it print the routing table, e.g. `/api/order -> http://localhost:4002`

**Terminal 8 — Frontend (port 4000)**
```bash
cd frontend
npm install
npm start
```
Open your browser to **http://localhost:4000** — click **Login / Register**,
create an account, then browse cakes, add to basket, checkout (enter a
delivery address; the confirmation email goes to the address you
registered with), and rate cakes from past orders.

## Full end-to-end flow (all 5 services running)

```bash
# 1. Add a cake to the basket
curl -X POST http://localhost:4002/basket/items \
  -H "Content-Type: application/json" -H "x-customer-id: alice" \
  -d "{\"cakeId\":1,\"quantity\":2}"

# 2. Checkout — this publishes order.completed, which Notification Service
#    picks up automatically (watch its terminal for a [NOTIFICATION] line)
curl -X POST -H "x-customer-id: alice" http://localhost:4002/checkout

# 3. See the notification that was generated
curl http://localhost:4004/notifications
```

Order Service and Notification Service never call each other directly —
everything flows through the event bus. This is the event-driven
architecture the capstone brief asks for.

## Architecture note: why an event-bus folder instead of RabbitMQ?

The brief asks for event-driven/asynchronous communication for order-completion
notifications. Running RabbitMQ requires extra infrastructure (Docker container, broker
config) that isn't essential to demonstrating the *pattern*. `event-bus/` is a minimal
HTTP pub/sub: services subscribe with a callback URL, publishers POST an event, the bus
fans it out. This keeps Order Service and Notification Service fully decoupled (neither
calls the other directly) while staying simple to run.

If you want extra credit, swapping this for real RabbitMQ later is a contained change —
only `event-bus/`, and the publish/subscribe calls in order-service and
notification-service, would need to change.

## Last thing before submission: the demo recording

The brief's final deliverable is a "short demonstration of the end-to-end
application flow." A simple screen recording (OBS Studio, or Windows'
built-in Xbox Game Bar via `Win+G`) walking through: register → login →
browse/filter cakes → add to basket → adjust quantity → checkout → check
inbox for the confirmation email → rate a cake from My Orders, covers
every functional requirement in one take. 3-5 minutes is plenty.
