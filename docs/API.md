# GlowGo Convex API — Web/Flutter client contract

Backend is LIVE at http://127.0.0.1:3210 (local). Types generated in `convex/_generated/`.
Web app symlinks `apps/web/src/convex` → repo-root `convex`. Auth: `@convex-dev/auth` 0.0.95 —
use `ConvexAuthProvider` (convex/react client) + `useAuthActions()`/`useConvexAuth()` from
`@convex-dev/auth/react`. All mutations require a logged-in session; queries return [] for
anonymous except the public ones.

## Queries (convex/queries.ts)
- `queries:searchProviders {lat, lng, radiusKm?, minRating?, maxPriceCents?, service?}` → [{providerId, userId, businessName, tagline, photoUrl, avgRating, ratingCount, bookingCount, lat, lng, distanceKm, priceFrom, verified, nextSlot(ms|null)}] — PUBLIC
- `queries:providerSlots {providerUserId, date:"YYYY-MM-DD", durationMin}` → number[] ms epochs — PUBLIC
- `queries:providerDetail {userId}` → {profile, services[], addons[], reviews[]} | null — PUBLIC
- `queries:myBookings {asProvider:boolean}` → bookings + serviceName/otherName/businessName — AUTH
- `queries:bookingDetail {bookingId}` → {booking, service, clientName, providerName, businessName, providerPhoto, prepGuide, messages[], review|null, addons[]} — AUTH (owner or admin)
- `queries:myNotifications {}` → notifications[] — AUTH
- `queries:unreadCount {}` → number — AUTH
- `queries:providerHome {}` → {profile, today[], upcoming[]} — AUTH provider
- `queries:providerEarnings {}` → {wallet, ledger[], payouts[]} — AUTH provider

## Users (convex/users.ts)
- `users:ensureUser {name, role:"client"|"provider", ageConfirmed, referralCode?}` — call after signIn (login AND signup); role admin auto via GLOWGO_ADMIN_EMAIL
- `users:me {}` → user + clientProfile | providerProfile — AUTH
- `users:isAdmin {}` → bool — AUTH

## Bookings (convex/bookings.ts + requestBooking.ts)
- `requestBooking:requestBooking {providerUserId, serviceId, addonIds[], start(ms), address, lat, lng, notes, clientTz, idemKey}` → {bookingId, clientSecret|null, devMode} — AUTH client; returns booking on idempotent replay
- `bookings:acceptBooking {bookingId}` / `bookings:declineBooking {bookingId}` — AUTH provider
- `bookings:clientCancelBooking {bookingId, reason}` — AUTH client
- `bookings:startBooking {bookingId}` — provider starts (required before no-show)
- `bookings:issueConfirmCode {bookingId}` → code — provider finishes service, gets 4-digit code
- `bookings:confirmBooking {bookingId, code, tipCents}` — CLIENT enters code → balance charged, completed
- `bookings:markNoShow {bookingId, evidence}` — only from in_progress, evidence ≥10 chars
- `bookings:expireRequested {}` — cron (1min); do not call from UI

## Payments (convex/payments.ts)
- `payments:recordGatewayCharge` / `payments:retryBalancePending` — internal; not for UI

## Providers (convex/providers.ts)
- `providers:submitApplication {businessName, tagline, bio, photoUrl, portfolio[], licenseType, licenseNumber, licenseState, insuranceCarrier, insurancePolicy, insuranceExpiry, sanitationCert, sanitationDate, radiusKm, perKmRateCents, baseLat, baseLng, baseAddress, providerTz}` — AUTH provider
- `providers:upsertService {serviceId?, name, description, durationMinutes, priceCents, prepGuide}` / `toggleService {serviceId}`
- `providers:upsertAddon {addonId?, name, priceCents, durationMinutes}` / `toggleAddon {addonId}`
- `providers:setWeeklyRule {dow(0-6), startMinute, endMinute}` / `removeWeeklyRule {dow}`
- `providers:setOverride {date, kind:"open"|"blocked", startMinute?, endMinute?}` / `removeOverride {overrideId}`
- `providers:updateProviderProfile {businessName, tagline, bio, photoUrl, bufferMinutes, payoutBank, freeRadiusKm, perKmRateCents}`

## Social (convex/social.ts)
- `social:createReview {bookingId, rating(1-5), title, body, tags[]}` (completed only)
- `social:replyToReview {reviewId, reply}`
- `social:sendMessage {bookingId, body}` (≤2000 chars)
- `social:toggleFavorite {providerUserId}` → bool
- `social:createReport {targetType, targetId, reason, details, bookingId?}`
- `social:markNotificationsRead {}`
- `social:updateClientProfile {name, phone, skinTone, glowLevel, sensitivities, defaultAddress, defaultLat?, defaultLng?}`

## Admin (convex/admin.ts + adminQueries.ts)
- `admin:requireAdminReauth {adminPassword}` — bcrypt verify (bcryptjs external module)
- `admin:reviewProviderApplication {providerUserId, action:"approve"|"reject"|"suspend"|"restore", note}`
- `admin:openDispute {bookingId, reason}` (client-side) / `admin:resolveDispute {disputeId, resolution:"full_refund"|"partial_refund"|"no_refund"|"rejected", refundCents, notes}`
- `admin:runPayouts {}` → [{providerId, amountCents}]
- `admin:updateSettings {commissionBp?, depositBp?, acceptWindowMinutes?, leadHours?, clientCancelFullHours?, noShowGraceMinutes?, providerCancelCreditCents?, referralCreditCents?, searchRadiusKm?, maxSearchRadiusKm?}` (strings)
- `admin:setUserStatus {userId, action:"suspend"|"restore"}` / `admin:moderateReview {reviewId, status}` / `admin:resolveReport {reportId, resolution}`
- Queries (admin only): `adminQueries:adminStats` (KPIs + byDay), `adminProviders {status}`, `adminUsers {q}`, `adminBookings {status}`, `adminDisputes`, `adminDisputeDetail {disputeId}`, `adminReports`, `adminReviews {status}`, `adminPayouts`, `adminAudit`, `adminSettings`

## Conventions
- Money: integer cents everywhere → `fmtMoney(cents)` helper (components/ui.tsx).
- Time: ms epoch → `fmtTime(ms)`, `fmtTimeShort(ms)`.
- Design: Tailwind theme tokens in globals.css (`bg-ivory`, `text-espresso`, `bg-coral`, `pill-ok`, `btn btn-primary`, `card`, `input`, `chip`, `badge`). Fonts: `font-display` (Fraunces) for headings.
- E2E hooks: `data-testid` on everything interactive.
- Demo accounts: client1@glowgo.test / provider1@glowgo.test / admin@glowgo.app — password `Password123` (admin: `Admin!23456`).
