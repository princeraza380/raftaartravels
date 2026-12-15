# Raftaar Travel - API & Architecture Blueprint (2026)

## System Overview
Raftaar Travel is a unified travel booking and local ride platform integrating advance travel ticket bookings (buses/intercity) and on-demand local rides (bike, auto, cab).

---

## Architecture

```
[ Customer Web (React) ]    [ Customer Mobile ]     [ Driver Mobile ]
              \                     |                    /
               \                    |                   /
                ▼                   ▼                  ▼
        +-------------------------------------------------------+
        |             Django REST Framework (DRF)               |
        |             - Auth & Identity Permissions             |
        |             - Seat Inventory & Dynamic Holds          |
        |             - Booking State Machine & Invoicing       |
        |             - Payments, Webhooks & Refunds            |
        |             - Digital Tickets (QR + PDF ReportLab)    |
        |             - Local Ride Matching & GPS Tracking      |
        +-------------------------------------------------------+
                     |                     |              |
                     ▼                     ▼              ▼
           [ SQLite / MySQL DB ]    [ Private Media ]  [ External Gateways ]
           - Users & Drivers        - QR Code PNGs     - Razorpay
           - Trips & 30-Seat Maps   - PDF Tickets      - SMS & Email Outbox
           - Bookings & Audits
```

---

## Core API Endpoints

### 1. Authentication & Roles (`/api/auth/`)
- `POST /api/auth/register/` - Create customer or driver account
- `POST /api/auth/login/` - Authenticate user & return token/role
- `GET /api/auth/me/` - Retrieve current user profile
- `GET /api/auth/demo-users/` - Retrieve quick-switch demo personas

### 2. Trips & Inventory (`/api/trips/`)
- `GET /api/trips/search/?origin=...&destination=...&date=...` - Search scheduled trips
- `GET /api/trips/locations/` - Get available cities & stops
- `GET /api/trips/<id>/` - Detailed trip info & full seat layout (Lower & Upper Decks)
- `POST /api/trips/<id>/hold/` - Temporary seat hold with 5-minute expiry
- `POST /api/trips/<id>/release/` - Release seat hold

### 3. Bookings (`/api/bookings/`)
- `POST /api/bookings/create/` - Create pending booking with server-calculated fare & Razorpay order
- `GET /api/bookings/` - Customer's booking history
- `GET /api/bookings/<reference>/` - Single booking details
- `POST /api/bookings/<reference>/cancel/` - Cancel booking with automated refund tier calculation

### 4. Payments & Invoicing (`/api/payments/`)
- `POST /api/payments/verify/` - Verify Razorpay payment signature & issue confirmed digital ticket
- `POST /api/payments/webhook/` - Idempotent webhook handler with deduplication table
- `GET /api/payments/` - Payment transactions history

### 5. Tickets & Boarding (`/api/tickets/`)
- `GET /api/tickets/<ticket_number>/` - Ticket details with passenger allocation
- `GET /api/tickets/token/<qr_token>/` - Resolve high-entropy QR token
- `POST /api/tickets/validate/` - Staff QR validation & passenger boarding
- `GET /api/tickets/<ticket_number>/pdf/` - Download PDF boarding pass

### 6. Local Rides & Tracking (`/api/rides/`)
- `POST /api/rides/estimate/` - Instant fare estimates for Bike, Auto, Cab Economy, Cab Premium
- `POST /api/rides/request/` - Request local ride with auto-driver matching
- `GET /api/rides/<ride_ref>/` - Real-time ride status and driver location
- `POST /api/rides/<ride_ref>/cancel/` - Cancel ride
- `POST /api/rides/<ride_ref>/rate/` - Submit 1-5 star driver rating & feedback

### 7. Driver Portal (`/api/driver/`)
- `POST /api/driver/availability/` - Toggle driver online/offline
- `GET /api/driver/offers/` - View incoming ride requests & active trips
- `POST /api/driver/<ride_ref>/accept/` - Accept ride offer
- `POST /api/driver/<ride_ref>/stage/` - Advance ride stage (arriving -> in_progress -> completed)
- `POST /api/driver/location/` - Broadcast current GPS coordinates

### 8. Operations & Admin (`/api/admin/`)
- `GET /api/admin/stats/` - KPI summary (Revenue, Conversion, Rides, Refunds)
- `GET /api/admin/cases/` - Support cases queue
- `POST /api/admin/cases/<case_number>/resolve/` - Mark support case resolved
- `GET /api/admin/audit-logs/` - Immutable audit log of all system actions
