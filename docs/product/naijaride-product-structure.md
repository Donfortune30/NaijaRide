# NaijaRide product structure

## Product direction

Use the public Bolt Nigeria rider and driver experience as a usability reference, not as a visual or brand clone. Keep NaijaRide's own identity, Nigeria-first defaults, and combined ride-hailing and haulage model.

## Passenger app

Primary navigation:
1. **Home** — map-led trip start, pickup and destination autocomplete, ride/haulage selector, service category, upfront estimate, schedule option, request confirmation.
2. **Activity** — active/upcoming requests first, then completed and cancelled trips; each trip opens details, status timeline, fare, partner details, support and rating actions where those capabilities exist.
3. **Settings** — profile summary and grouped settings:
   - Account: personal information, verified phone, account status.
   - Safety: emergency assistance, active-trip SOS, location sharing and trusted contacts when implemented.
   - Payments: payment methods and receipts when payment integrations are live.
   - Preferences: automatically detected country/currency, language, notifications and accessibility.
   - Saved places: Home, Work and other frequently used locations.
   - Help & support: trip-specific help, issue reporting and support inbox.
   - Legal: terms, privacy and safety guidance.

## Driver and haulier app

Role-aware navigation:
1. **Home** — online/offline availability, map/current location, active trip, incoming requests and clear accept/decline decisions.
2. **Jobs / Activity** — new, accepted, active, scheduled and completed work, with status controls and navigation.
3. **Earnings** — daily/weekly totals, trip-level breakdown, commission and payout status once a ledger and payout integration are implemented.
4. **Settings** — partner profile, vehicle and documents, verification status, safety, app preferences, help and sign out.

Hauliers additionally need cargo details, vehicle capacity/category, quotes, delivery status and proof of delivery.

## Admin and operations

Keep the operations console as a separate web application. Its primary areas are overview, live trips and haulage, people/accounts, partner and vehicle verification, service zones, pricing, safety incidents, audit log, support, payments and platform configuration. Every navigation item must open a working view; do not expose inert menu items.

## Interaction principles

- Show the next useful action prominently; keep secondary actions in contextual menus.
- Display fare estimates before confirmation and distinguish estimates from final charges.
- Keep trip state and partner identity visible throughout active journeys.
- Make safety actions reachable during active trips; never imply that an SOS queue is an emergency dispatch service.
- Request foreground location only when needed and explain why it is used.
- Make driver document requirements, upload state, expiry and review status easy to inspect.
- Keep controls usable on small Android screens, with clear loading, empty, error and success states.
- Never expose payment, earnings, saved-place, notification or trusted-contact controls until the backing functionality exists.

## Rollout status

- Implemented: role-aware passenger/partner flows, request history/job board, vehicle onboarding and documents, fare quote, live trip location, SOS incident reporting, and initial Settings hub.
- Implemented in PR #39: service-zone management and ride/haulage coverage enforcement when zones are configured; operations audit log.
- In progress in PR #40: structured mobile Settings screens for account, safety and app preferences.
- Next: map-first passenger home, stronger trip detail/activity timeline, driver availability and dispatch UX, and a real earnings ledger before exposing earnings totals.
