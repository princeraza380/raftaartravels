# RAFTAAR TRAVEL ⚡
> **"Book your journey. Track your ride. Travel smart."**
> A unified travel booking and local on-demand ride platform built according to the 2026 Product and Technical Blueprint.

---

## 🌟 Key Offerings & Capabilities

1. **Intercity Travel Ticket Booking**:
   - Search scheduled departures across operators (Raftaar Express, Royal Intercity, GreenLine Electric).
   - Real-time seat inventory with **interactive 30-berth 2+1 layout** (Lower & Upper Decks).
   - **Temporary Seat Hold System**: 5-minute optimistic concurrency lock preventing duplicate bookings.
   - **Razorpay Sandbox Integration**: Server-calculated fare + 5% GST, signature validation, idempotent order creation.
   - **Digital E-Tickets**: High-entropy QR token, dynamic QR image generation, and branded **ReportLab PDF ticket download**.
   - **Tiered Cancellation & Refund Policy**: Automatic calculation (85% refund &gt;12h, 50% &gt;4h, 0% &lt;4h).

2. **On-Demand Local Rides**:
   - Instant fare estimation across 4 categories: **Bike**, **Auto Rickshaw**, **Cab Economy**, and **Cab Premium**.
   - Interactive live map visualizer with route path, animated moving vehicle pin, and matching radar.
   - Complete state machine: `requested` ➔ `matching` ➔ `assigned` ➔ `driver_arriving` ➔ `in_progress` ➔ `completed`.
   - Driver matching with real-time ETA, vehicle details, driver photo, and OTP verification code.
   - Post-trip digital receipt and 1-5 star driver rating & feedback mechanism.

3. **Driver Partner Console**:
   - Availability toggle (🟢 Online / ⚪ Offline).
   - Incoming ride request queue with 1-click acceptance.
   - Turn-by-turn guidance and stage progression controls ("Arrived at Pickup", "Start Ride", "Complete Trip").
   - Live simulated GPS coordinate broadcaster.

4. **Staff QR Ticket Scanner & Boarding Validator**:
   - High-entropy QR code validation terminal for conductors & ISBT gate attendants.
   - Validates authenticity, passenger names, and seat allocation against the central server.
   - Audited "Validate & Board Passenger" action that marks tickets as used.

5. **Operations & Admin KPI Dashboard**:
   - Live KPI Metrics: Total Revenue, Conversion Rate (100%), Total Bookings, Active Fleet, Support Queue.
   - Customer bookings & state machine inspector.
   - Customer support case resolution center.
   - Immutable platform audit log trail.

---

## 🛠️ Technology Stack

| Layer | Technology | Role |
|---|---|---|
| **Frontend** | React 19, Vite, Tailwind CSS, Lucide Icons | Responsive customer, driver, and operations experience |
| **Backend** | Python 3.10, Django 5.2, Django REST Framework (DRF) | Core business logic, APIs, state machine & permissions |
| **Database** | SQLite (default zero-friction) / MySQL supported | Durable database records for users, trips, seats, bookings, rides |
| **Tickets & PDFs**| ReportLab & Python qrcode | Branded PDF boarding passes & high-entropy QR codes |
| **Payments** | Razorpay sandbox & Webhooks | Idempotent order verification, deduplication & refunds |
| **Auditing & Outbox** | Django Models & Services | Notification queue (Email/SMS) and immutable audit trail |

---

## 🚀 Running the Project

### 1. Start the Django Backend Server
```powershell
cd backend
python manage.py runserver 8000
```
Backend API will be running at `http://127.0.0.1:8000/`.
Admin API at `http://127.0.0.1:8000/admin/` or `http://127.0.0.1:8000/api/`.

### 2. Start the React Frontend App
```powershell
cd web
npm run dev
```
Open `http://localhost:3000/` in your browser.

---

## 👥 Built-in Demo Personas

Use the **Persona Switcher** in the top navigation bar to seamlessly test all roles:
- 🧳 **Customer**: Aman Sharma (`customer@raftaar.travel`)
- 🚗 **Driver Partner**: Rajesh Kumar (`driver@raftaar.travel`)
- 🛡️ **Operations & Admin**: Admin Superuser (`admin@raftaar.travel`)
- 🎫 **Gate Conductor**: Access via "QR Boarding Scanner" tab
