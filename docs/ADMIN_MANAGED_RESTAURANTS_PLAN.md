# Admin-managed restaurants and rider errands — implementation plan

## Goal

Let authorized administrators create and manage restaurants and their products from the admin dashboard. Customers can browse and order from these restaurants. After a successful payment, the order goes straight into rider dispatch as an errand: the assigned rider buys the listed food from the restaurant and delivers it to the customer. These restaurants are approved for this fulfillment path when an admin publishes them; they do not need a separate vendor account or vendor approval.

This document is a handoff plan. It records the intended behavior and implementation sequence; no code changes are included here.

## Current implementation status (2026-12-19)

- Implemented: explicit `STANDARD` / `ADMIN_ERRAND` fulfillment mode, admin restaurant and product API/UI, publication only after a pickup pin and an available product exist, customer catalog and checkout compatibility, payment-confirmed errand dispatch, idempotent per-order purchase float, rider offer and collection flow without vendor pickup OTP, customer delivery-code completion, cancellation recovery state, and finance recovery audit endpoint.
- Implemented: admin errand purchase operations page for finance-authorized staff to inspect transfer state and record reconciled recovery.
- Remaining: replace the admin creator's user relation currently used as the restaurant owner with a dedicated system ownership model; add restaurant archive semantics, broader restaurant search/filtering and active-order warnings; support purchase receipt/actual-spend reconciliation and partial spend; add API integration and payment webhook retry tests; complete database and end-to-end mobile verification.
- Safety boundary: the recovery action records that recovery was reconciled; it does not execute or verify a bank transfer. The finance operator must enter the external reconciliation reference/details.
- Publishing requires a valid pickup pin and at least one available menu product. Schedule-specific operating hours, automatic opening/closing, and store archival are not implemented.

## Existing architecture to preserve

- `Vendor`, `Product`, and `Order` already represent restaurants, catalog items, and customer orders. `Order.vendorId` is required, and order items keep price/name snapshots.
- Normal vendor orders move through vendor acceptance/preparation and become dispatchable at `READY_FOR_PICKUP`.
- Dispatch uses a `Delivery` and rider offers. Rider delivery views include the restaurant address and ordered item snapshots.
- `Wallet` and `WalletTransaction` use integer minor units and can link ledger entries to an order.
- Admin vendor list/review routes already exist and use server-side permissions.

Prefer extending these concepts over introducing a second order/catalog system. Inspect the current checkout payment callback, dispatch worker/routes, permission registry, and customer catalog queries before coding; the details may have changed since this plan was written.

## Product rules

1. An administrator with the dedicated restaurant-management permission can create, edit, publish/unpublish, and archive an admin-managed restaurant and maintain its products.
2. Publishing makes the restaurant available to customers without vendor application/review. It remains clearly marked as admin-managed in admin tooling.
3. Admin-managed restaurants do not receive orders in the vendor workspace and do not use vendor acceptance, preparation, or pickup OTP steps.
4. A customer checks out normally. Only after payment is confirmed does the API create/activate rider dispatch automatically.
5. The rider offer identifies this as a restaurant errand and includes the pickup address, ordered products/quantities, customer drop-off, and the amount available for the purchase.
6. The rider receives the full food order amount to pay the vendor at pickup, collects the food, and delivers it to the customer. There is no vendor pickup code. The existing customer delivery code is the only order code; the rider confirms it with the customer, and successful confirmation completes the order.
7. Normal vendor orders and their approval, fulfillment, and settlement flows remain unchanged.
8. API authorization and state transitions enforce these rules. Hiding buttons in the dashboard/mobile app is not an authorization control.

## Money and completion policy

- After verified payment, transfer the full food order amount to the assigned rider so the rider can pay the vendor at pickup. This is purchase money, separate from rider delivery earnings; delivery and service fees continue to follow their existing policies.
- Record the purchase transfer against the order and make it idempotent and auditable. It must not be counted as withdrawable rider earnings.
- The rider pays the vendor and delivers the food. Do not require a vendor pickup code or a second purchase-completion code.
- The existing customer delivery code is the single proof code. The rider confirms it with the customer at handoff; successful confirmation completes the delivery and order.
- If the order is cancelled, dispatch fails, the vendor cannot fulfill it, or the rider has already paid, use an auditable recovery/refund path. Do not silently lose or duplicate the transferred purchase money.

## Suggested data model

Use the existing `Vendor` and `Product` records so customer catalog and order-item snapshots remain compatible. Add an explicit server-owned field such as `fulfillmentMode: STANDARD | ADMIN_ERRAND` to `Vendor` (or an equivalent discriminant) rather than inferring behavior from owner identity, status, or a display label.

- Keep vendor identity/ownership constraints valid. If `ownerId` cannot safely represent an admin-managed record, use a deliberate system owner relation or migrate it to support a nullable owner with a database constraint requiring an owner for `STANDARD` and forbidding vendor login ownership for `ADMIN_ERRAND`. Do not silently point records at an arbitrary administrator account.
- Add an explicit errand purchase transfer reference to the order or a related purchase record. Record the amount transferred, transfer state, and actor/timestamps. Use integer minor units, idempotency keys, and immutable audit events. Receipt evidence may support reconciliation and exceptions, but it is not a second code or a prerequisite to customer-code completion.
- Store restaurant location/contact and operating hours using existing fields/relations; validate coordinates and address before publish because dispatch needs a usable pickup location.
- Preserve order item name/price snapshots. Later catalog edits must not change an active errand.
- Add Prisma migration and update seed/demo data only through explicit non-production seed commands.

## API and authorization work

1. Add fine-grained permissions (for example `restaurants.read`, `restaurants.manage`, and optionally `restaurants.publish`) and assign them through the existing admin role/permission system.
2. Add admin endpoints for listing, creating, editing, publishing/unpublishing, and archiving admin-managed restaurants; add nested product CRUD and availability management. Validate strings, integer prices, image URLs/media, unique slugs, hours, address, and coordinates at the API boundary.
3. Ensure public/customer catalog endpoints return published admin-managed restaurants and available products, while vendor-owned catalog endpoints cannot access or mutate them.
4. Update checkout to derive fulfillment mode from the persisted restaurant record, never a client-supplied flag. Store an order snapshot of relevant fulfillment/price terms if needed for safe historical behavior.
5. On verified payment success, in one idempotent transaction transfer the full food order amount to the rider purchase ledger and dispatch delivery for `ADMIN_ERRAND` orders. Do not create the delivery or transfer on an unverified client response. Ensure webhook retries cannot create duplicate deliveries or transfers.
6. Reuse the rider-offer system, but enforce eligibility, online/approved rider rules, distance/service-area constraints, and dispatch retry/timeout behavior. If no rider accepts, alert operations and preserve the paid order for reassignment; do not silently mark it complete or lose the reserved funds.
7. Add rider endpoints to accept/decline and proceed through delivery. Use the existing customer delivery code as the only code and complete the order when it is confirmed. Validate assigned rider identity and legal order/delivery transitions on every mutation.
8. Update cancellation, refund, rider reassignment, payment reversal, and support/admin override paths for each errand/purchase state. All financial writes must be idempotent and auditable.

## Dashboard and app work

### Admin dashboard

- Add a Restaurants section with search, status, fulfillment mode, and product counts.
- Provide create/edit forms for restaurant profile, address/location, contact details, hours, images, and publish state.
- Provide product management for name, description, category, price in naira converted to integer minor units, image, availability, stock if applicable, and add-ons if supported by customer ordering.
- Show that these are admin-managed rider errands. Show active errand orders, purchase float, actual spend, receipt status, and exceptions to permitted staff.
- Confirm destructive/archive actions and prevent archiving a restaurant with active orders unless it is only unpublished for new orders.

### Customer experience

- Show published admin-managed restaurants through the existing restaurant discovery/detail/cart flow.
- Explain before checkout that a rider will purchase the food from the restaurant and deliver it. Keep fees and total transparent.
- Show errand progress (finding rider, rider going to restaurant, purchase recorded, rider delivering) without exposing internal ledger details.
- Keep normal vendor order copy and behavior unchanged.

### Rider experience

- Mark the offer and delivery as a restaurant errand and show the purchase float separately from delivery earnings.
- Show the restaurant address, contact information if provided, item list, customer destination, and any notes.
- Show the full food purchase amount separately from delivery earnings and make clear it is purchase money, not withdrawable earnings.
- Do not ask for a vendor pickup code. The only code is the customer delivery code; successful confirmation completes the order. Provide an exception flow for a closed restaurant, unavailable items, price mismatch, or rider cancellation.

## Implementation sequence

1. **Audit current flows:** trace customer discovery/checkout, payment verification, delivery offer creation and dispatch retries, rider screens, wallet ledger, refunds/cancellation, admin permissions, and upload handling. Write down current invariants before editing.
2. **Decide money policy:** approve the definition of “full amount,” purchase-float ownership, actual-spend reconciliation, tips/fees, over-budget handling, cancellations after purchase, and no-rider timeout behavior.
3. **Model and migration:** add fulfillment discriminant and errand purchase/ledger state; migrate existing vendors to `STANDARD`; add constraints and indexes; regenerate Prisma client.
4. **Server foundation:** implement admin authorization/CRUD and validation, public catalog inclusion, order snapshots, payment-confirmed direct dispatch, idempotent float accounting, rider purchase proof, and updated cancellation/refund transitions.
5. **Admin UI:** build restaurant and product management, publication controls, and operational errand visibility.
6. **Customer and rider UI:** expose restaurant discovery/checkout disclosure, errand-specific offer details, purchase receipt flow, and order progress.
7. **Operational safety:** add audit trail, notifications for dispatch/purchase exceptions, reconciliation reporting, and support/admin recovery actions.
8. **Verification and rollout:** add unit, API integration, migration, and end-to-end coverage; verify existing standard-vendor flows; test payment webhook retries and refund idempotency in non-production; deploy schema/API before clients; release behind a feature flag; enable for a small admin-managed catalog; reconcile ledger and support cases before widening rollout.

## Acceptance criteria

- An authorized admin can create a restaurant and products, publish it, and edit/unpublish it. Unauthorized admin roles and vendor accounts are rejected by the API.
- Published restaurants appear to customers; draft/unpublished restaurants do not appear in public catalog or accept new orders.
- A paid admin-managed order creates exactly one rider dispatch and transfers the full food order amount to the rider purchase ledger even if payment callbacks retry. An unpaid/failed order creates neither.
- The rider offer clearly identifies the errand and exposes only the order data needed to fulfill it. Regular vendors cannot see or act on this order.
- There is no vendor pickup code. The existing customer delivery code is the only code, and confirming it completes the errand order.
- Every rider purchase transfer, refund, and adjustment is linked to the order, idempotent, auditable, and represented in integer minor units.
- Cancellation, no-rider timeout, restaurant closure, out-of-stock, rider reassignment, partial spend, and payment reversal each leave the order and ledger in a valid recoverable state.
- Existing standard-vendor checkout, acceptance, pickup proof, dispatch, and settlement behavior remains covered and unchanged.
- Production never receives demo records or mock-payment settlement behavior.

## Questions to resolve during implementation kickoff

1. The rider receives the full food order amount for vendor payment; delivery and service fees remain governed by existing policies.
2. The customer delivery code is the only code. Confirming it at handoff completes the order; there is no vendor pickup code or separate purchase-completion code.
3. What should happen if the restaurant is closed, a rider cannot find it, or no rider accepts within the dispatch timeout, especially if the rider has already paid?




- The rider gets the full food order amount to pay the vendor.
- There is no vendor pickup code.
- The existing customer delivery code is the only code; confirming it completes the order.
- The purchase transfer is tracked separately from rider delivery earnings, with cancellation and refund recovery paths.

I left delivery and service fees under their existing policies
