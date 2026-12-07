# Event Contract — Order Completion Notifications

This documents the asynchronous, event-driven communication path between
`order-service` and `notification-service`, satisfying the brief's
"message/event contract for order completion notifications" deliverable.

## Architecture

```
order-service  --publish-->  event-bus  --deliver-->  notification-service
   (checkout)                (broker)                  (sends email)
```

`order-service` and `notification-service` never call each other
directly — neither knows the other's address. Both only know about
`event-bus`. This is the decoupling the brief means by "event-driven
notifications": if notification-service is down, checkout still
succeeds (the publish is wrapped in try/catch and failure is logged,
not thrown); if event-bus is briefly down, the same applies.

`event-bus` itself is a minimal HTTP-based pub/sub — not RabbitMQ/Kafka
— built this way to demonstrate the pattern without requiring extra
infrastructure for a class project. See the README for the note on
swapping in a real broker later; the calling code on both ends wouldn't
need to change, only `event-bus`'s implementation.

## Event type

**`order.completed`** — the only event type currently defined.

## Publish

**Who:** `order-service`, immediately after a successful `POST /checkout`.

**Where:** `POST http://event-bus:4005/publish`

**Envelope:**
```json
{
  "eventType": "order.completed",
  "payload": { "...": "see schema below" }
}
```

**Payload schema:**
| Field | Type | Description |
|---|---|---|
| `orderId` | string (ObjectId) | The newly created order's ID |
| `customerId` | string | Verified customer ID (from the Gateway-injected header) |
| `customerEmail` | string \| null | Recipient for the confirmation email — `null` if not available |
| `total` | number | Order total in ₹ |
| `status` | string | Always `"CONFIRMED"` at publish time |
| `deliveryAddress` | string | Defaults to `"Not provided"` if the customer didn't enter one |
| `items` | array | Line items: `[{ cakeId, cakeName, price, quantity }]` |

**Example:**
```json
{
  "eventType": "order.completed",
  "payload": {
    "orderId": "66f1a2b3c4d5e6f7a8b9c0d1",
    "customerId": "66e0a1b2c3d4e5f6a7b8c9d0",
    "customerEmail": "alice@example.com",
    "total": 1198,
    "status": "CONFIRMED",
    "deliveryAddress": "123 Main St, Hyderabad",
    "items": [
      { "cakeId": "64f...", "cakeName": "Chocolate Truffle", "price": 599, "quantity": 2 }
    ]
  }
}
```

## Subscribe

**Who:** `notification-service`, once on startup (retries every 2
seconds, up to 5 attempts, in case event-bus isn't ready yet).

**Where:** `POST http://event-bus:4005/subscribe`
```json
{ "eventType": "order.completed", "callbackUrl": "http://notification-service:4004/events" }
```

## Delivery

`event-bus` fans the event out to every subscriber's `callbackUrl` via
`POST`, with the same envelope shape it received (`{ eventType, payload }`).
Delivery to each subscriber is independent (`Promise.allSettled`) — one
failing subscriber doesn't block delivery to others, or the response
back to the publisher.

## Consumer behavior (notification-service)

On receiving `order.completed` at `POST /events`:
1. Build a human-readable confirmation message.
2. Attempt to send a real email via Gmail SMTP (if `customerEmail` is
   present and Gmail credentials are configured) — otherwise log the
   would-be email to the console instead of failing.
3. Record the attempt in the `notifications` collection with a `status`
   of `SENT`, `LOGGED_ONLY`, or `FAILED` (see DATABASE_SCHEMA.md).

Any other `eventType` delivered to `/events` is acknowledged with
`{ ignored: true }` rather than erroring — this keeps the endpoint
forward-compatible if more event types are added later (e.g.
`order.cancelled`) without a breaking change to the contract.
