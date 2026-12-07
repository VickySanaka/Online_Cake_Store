# Database Schema / Data Model

Every microservice owns a separate MongoDB database — no service reads
or writes another's collections directly, satisfying "each microservice
owns its business capability and data persistence mechanism." All five
databases live in the same MongoDB instance for simplicity in this
project, but that's a deployment choice, not a coupling — each could be
a fully separate MongoDB cluster with no code changes.

| Service | Database name |
|---|---|
| auth-service | `cakedelight_auth` |
| catalog-service | `cakedelight_catalog` |
| order-service | `cakedelight_orders` |
| rating-service | `cakedelight_ratings` |
| notification-service | `cakedelight_notifications` |

---

## auth-service — `cakedelight_auth`

### Collection: `users`
| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | Auto-generated |
| `name` | string | |
| `email` | string | Lowercased before storage. **Unique index** — prevents duplicate accounts at the database level, not just in application code |
| `passwordHash` | string | bcrypt hash (10 salt rounds) — the plaintext password is never stored |
| `createdAt` | Date | |

---

## catalog-service — `cakedelight_catalog`

### Collection: `cakes`
| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | Auto-generated — referenced as `cakeId` by order-service and rating-service |
| `name` | string | |
| `description` | string | |
| `category` | string | Used for filtering |
| `price` | number | In ₹ |
| `available` | boolean | Unavailable cakes can't be added to a basket |
| `imageUrl` | string | |

---

## order-service — `cakedelight_orders`

### Collection: `baskets`
One document per customer — `_id` is the customer's ID (not
auto-generated), so there's always at most one basket per person.
| Field | Type | Notes |
|---|---|---|
| `_id` | string | Customer ID (from the verified JWT, injected by the Gateway) |
| `items` | array | Embedded line items (see below) |

**Embedded basket item:**
| Field | Type |
|---|---|
| `cakeId` | string (catalog `_id`) |
| `cakeName` | string — snapshotted at add-time |
| `price` | number — snapshotted at add-time |
| `quantity` | number |

Snapshotting `cakeName`/`price` means a later catalog price change
doesn't retroactively alter what's already in someone's basket — a
deliberate design choice, matching how most real checkout systems work.

### Collection: `orders`
| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | Auto-generated — this is the `orderId` referenced everywhere else |
| `customerId` | string | |
| `items` | array | Same embedded shape as basket items, copied at checkout time |
| `total` | number | |
| `status` | string | Currently always `"CONFIRMED"` on creation |
| `deliveryAddress` | string | Optional, defaults to `"Not provided"` |
| `createdAt` | Date | |

---

## rating-service — `cakedelight_ratings`

### Collection: `ratings`
| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | Auto-generated |
| `cakeId` | string | References catalog-service's `_id` — no foreign key enforcement (separate databases), validity is assumed from the frontend flow |
| `customerId` | string | |
| `customerName` | string | |
| `stars` | number | 1–5 |
| `comment` | string \| null | Optional |
| `createdAt` | Date | Updated on re-rating |

**Unique index on `(cakeId, customerId)`** — this is what makes
"submit a rating" an upsert: a second rating from the same customer for
the same cake updates the existing document instead of creating a
duplicate. Average rating is computed on read via an aggregation
pipeline (`$group` + `$avg`), not stored redundantly.

---

## notification-service — `cakedelight_notifications`

### Collection: `notifications`
| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | Auto-generated |
| `orderId` | string | |
| `customerId` | string | |
| `customerEmail` | string \| null | |
| `channel` | string | Currently always `"EMAIL"` |
| `message` | string | Human-readable summary, not the full email body |
| `status` | string | `"SENT"` (real email delivered), `"LOGGED_ONLY"` (no Gmail credentials configured, or no email on file), or `"FAILED"` |
| `createdAt` | Date | |

This collection is the audit trail satisfying "maintain notification
delivery status" from the brief — you can see exactly which orders got
real emails vs. which fell back to console-only logging.
