# API Documentation

All client traffic goes through the **API Gateway** at `http://localhost:5000`.
Routes are prefixed by service: `/api/catalog/*`, `/api/order/*`,
`/api/rating/*`, `/api/auth/*`, `/api/notification/*`. The Gateway strips
the prefix before forwarding, so `/api/catalog/cakes` reaches
catalog-service as `GET /cakes`. Direct service ports (4001–4006) are
shown too, for testing services in isolation.

**Auth**: routes marked 🔒 require `Authorization: Bearer <token>`,
obtained from `/api/auth/login` or `/api/auth/register`. The Gateway
verifies the token and injects `x-customer-id` / `x-customer-name` /
`x-customer-email` headers for the downstream service — you never send
those yourself.

---

## Auth Service — `/api/auth` (direct: `:4006`)

### POST /register
Create an account.
```json
// Request body
{ "name": "Alice", "email": "alice@example.com", "password": "min6chars" }
```
```json
// 201 Response
{
  "token": "eyJhbGciOi...",
  "user": { "id": "64f...", "name": "Alice", "email": "alice@example.com" }
}
```
`409` if the email is already registered. `400` if any field is missing
or the password is under 6 characters.

### POST /login
```json
// Request body
{ "email": "alice@example.com", "password": "min6chars" }
```
Response: same shape as `/register`. `401` on wrong email or password
(the message is deliberately identical for both, so it doesn't leak
which emails are registered).

### GET /me 🔒
Returns the profile for the token's owner — used by the frontend to
check "am I still logged in?" on page load without re-sending a
password. `401` if the token is missing, invalid, or expired.

---

## Catalog Service — `/api/catalog` (direct: `:4001`)

### GET /cakes
List cakes. All query parameters are optional and combine with AND:

| Param | Type | Behavior |
|---|---|---|
| `name` | string | Case-insensitive substring match |
| `category` | string | Exact match |
| `minPrice` | number | `price >= minPrice` |
| `maxPrice` | number | `price <= maxPrice` |

Example: `GET /api/catalog/cakes?category=Chocolate&maxPrice=600`

### GET /cakes/:id
Single cake by its MongoDB `_id`. `404` if not found, `400` if `:id`
isn't a valid ObjectId.

### POST /cakes
Add a new cake. **Not authenticated** in the current build — see the
note in the README about locking this to an admin role in a production
version.
```json
// Request body
{
  "name": "Strawberry Shortcake",
  "description": "Layers of vanilla sponge with strawberries",
  "category": "Fruit",
  "price": 579,
  "available": true,
  "imageUrl": "https://..."
}
```
`name`, `category`, `price` are required; `description`/`available`/`imageUrl`
are optional (`available` defaults to `true`).

---

## Order Service — `/api/order` 🔒 all routes (direct: `:4002`)

Basket is one document per customer, keyed by their verified customer ID
— never trust a client-supplied ID; that's the Gateway's job (see
`api-gateway`).

### GET /basket
Returns `{ customerId, items: [...], total }`.

### POST /basket/items
Add a cake to the basket. Validates against Catalog Service over REST
first (service-to-service communication) and snapshots the cake's
current name/price. Adding the same cake twice increments quantity
instead of duplicating.
```json
{ "cakeId": "64f...", "quantity": 2 }
```

### PUT /basket/items/:cakeId
```json
{ "quantity": 3 }
```
`404` if that cake isn't in the basket. Use DELETE to remove instead of
setting quantity to 0.

### DELETE /basket/items/:cakeId
`204` on success, `404` if not found.

### POST /checkout
Converts the current basket into an order, clears the basket, and
publishes an `order.completed` event (see EVENT_CONTRACT.md). `400` if
the basket is empty.
```json
// Request body (optional)
{ "deliveryAddress": "123 Main St, Hyderabad" }
```
```json
// 201 Response
{
  "orderId": "64f...",
  "customerId": "...",
  "items": [...],
  "total": 1198,
  "status": "CONFIRMED",
  "deliveryAddress": "...",
  "createdAt": "..."
}
```

### GET /orders
List the caller's own past orders, newest first.

### GET /orders/:id
Single order detail with line items.

---

## Rating Service — `/api/rating` (direct: `:4003`)

### POST /cakes/:cakeId/ratings 🔒
```json
{ "stars": 5, "comment": "Loved it!" }
```
One rating per customer per cake — submitting again **updates** the
existing rating (upsert) instead of creating a duplicate, enforced by a
unique index on `(cakeId, customerId)`. `stars` must be an integer 1–5.

### GET /cakes/:cakeId/ratings
Public. All individual ratings for a cake, newest first.

### GET /cakes/:cakeId/ratings/summary
Public. `{ cakeId, count, average }` — `average` is rounded to 1 decimal,
`null` if there are no ratings yet.

---

## Notification Service — `/api/notification` (direct: `:4004`)

### POST /events
**Not called by clients** — this is the callback URL the Event Bus
delivers `order.completed` events to. See EVENT_CONTRACT.md.

### GET /notifications
All notification records (admin/demo view — not scoped per-customer in
the current build).

### GET /notifications/order/:orderId
Notifications for one specific order.

---

## Event Bus — internal only, not routed through the Gateway (`:4005`)

### POST /subscribe
```json
{ "eventType": "order.completed", "callbackUrl": "http://notification-service:4004/events" }
```
Called once by notification-service on startup.

### POST /publish
```json
{ "eventType": "order.completed", "payload": { ... } }
```
Called by order-service after a successful checkout. Fans out to every
subscriber's callback URL.

---

## Health checks

Every service exposes `GET /health` → `{ "status": "UP", "service": "..." }`.
Used by Docker/Kubernetes readiness and liveness probes.
