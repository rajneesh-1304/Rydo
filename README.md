x# 🚖 Taxii (Rydo) - Full-Stack Ride Hailing Application

A full-stack, real-time ride-hailing platform built with a high-performance **NestJS & PostgreSQL** backend and a responsive **Next.js 16 (Turbopack) & Redux Toolkit** frontend.

---

## 🌟 Key Features

1. **Rider Experience**:
   - **Interactive Leaflet Map**: Interactive pickup & dropoff marker placement with reverse geocoding.
   - **Live Nearby Drivers**: Real-time Haversine distance-based discovery of active fleet captains for **Bike**, **Auto**, **Mini**, and **Sedan**.
   - **Dynamic Pricing**: Distance-based pricing calculation.
   - **Driver Search & Matching**: Automated fleet matching with instant "Fast Match" support.
   - **Secure 4-Digit OTP**: Generated dynamically upon ride creation and displayed prominently to the rider.
   - **Live 5-Second GPS Streaming**: Real-time captain location tracking heading to pickup and towards destination.
   - **In-Ride Real-Time Chat**: Live messaging between passenger and captain.
   - **Ride Completion & Receipts**: Trip summary, fare breakdown, and captain star rating.

2. **Captain (Driver) Experience**:
   - **Online / Offline Toggle**: Instant driver availability switch synced to PostgreSQL and WebSocket fleet.
   - **Incoming Trip Dispatch**: Real-time audio-visual ride request notification with pickup & dropoff details.
   - **OTP Verification Gate**: Captain must enter the passenger's 4-digit code to start the trip.
   - **Live Navigation & Tracking**: Live location broadcast every 5 seconds.
   - **Driver Console & Earnings**: Daily earnings tracking, completed trips counter, and acceptance rate.

3. **Authentication & Profiles**:
   - **Google Identity Services (GIS)**: 1-tap Google OAuth sign-in.
   - **1-Click Verified Demo Login**: Instant rider or driver authentication for local testing without requiring external credentials.
   - **Profile Management**: Profile editing, ride history ledger, re-booking, and Cloudinary image upload.

---

## 🚀 Quick Start

### 1. Start All Services with One Command
```bash
./start_services.sh
```
This automatically:
- Boots the local PostgreSQL server on port `5433` (database: `taxii_auth`).
- Builds and starts the NestJS API & WebSocket Gateway on `http://localhost:8080`.
- Starts the Next.js Frontend on `http://localhost:3000` (or `3001`).

### 2. Stop All Services
```bash
./stop_services.sh
```

---

## 📱 User Workflow Walkthrough

1. **Open the App**:
   - Navigate to [http://localhost:3000](http://localhost:3000).
   - Swipe right on the splash screen to reach the Login portal.
2. **Sign In**:
   - Select **Rider Portal** or **Driver Portal**.
   - Click **Sign in with Google** (or click **⚡ Continue as Rider/Captain (1-Click)**).
3. **Book a Ride**:
   - Enter your destination or tap anywhere on the map to set dropoff.
   - Click **Search Cabs** to preview live available vehicles and fares.
   - Select a vehicle (**Bike**, **Auto**, **Mini**, **Sedan**) and click **Book Ride**.
4. **Driver Matching & OTP**:
   - System automatically searches and matches the nearest online captain.
   - Your secure **4-digit OTP** is generated and displayed on screen.
5. **Start Drive**:
   - Share the OTP with the driver (or click **⚡ Driver Arrived • Start Trip**).
   - Once verified, the drive begins with live 5-second GPS updates.
6. **Complete Trip**:
   - End the ride to view the final receipt and rate the captain.
7. **Switch Roles**:
   - Click the mode switch button in the top navigation bar at any time to switch between **Rider** and **Captain** mode!

---

## 🔌 API & WebSocket Reference

### REST Endpoints (`http://localhost:8080`)
- `GET /drivers/nearby?lat=...&lng=...&cabType=...` - Retrieve active drivers within radius.
- `GET /drivers/:uuid` - Get driver details.
- `POST /drivers` - Register new driver.
- `PATCH /drivers/:uuid` - Update driver profile or online toggle.
- `GET /users/me` - Get user profile.
- `POST /users` - Register new user.
- `PATCH /users/:uuid` - Update user profile.
- `POST /rides/request` - Create a new ride request with generated OTP.
- `PATCH /rides/:uuid/accept` - Driver accepts ride.
- `PATCH /rides/:uuid/cancel` - Cancel active ride.
- `GET /rides/:uuid` - Retrieve ride information.

### WebSocket Events (`ws://localhost:8080`)
| Event | Direction | Payload / Purpose |
|---|---|---|
| `register` | Client → Server | Register socket as rider or driver (`userId`, `role`) |
| `get-nearby-drivers` | Client → Server | Query nearby fleet coordinates |
| `nearby-drivers-list` | Server → Client | Broadcasts real nearby drivers from DB |
| `request-ride` | Rider → Server | Initiate ride booking |
| `ride-created` | Server → Rider | Confirms booking with `rideId` and `otp` |
| `incoming-ride-request` | Server → Drivers | Dispatches ride to online drivers |
| `accept-ride` | Driver → Server | Driver accepts the request |
| `fast-match` | Rider → Server | Instant automated matching |
| `ride-accepted` | Server → Fleet | Notifies passenger that driver is arriving |
| `verify-otp` | Driver → Server | Driver submits 4-digit code to start ride |
| `trip-started` | Server → Fleet | Confirms OTP and begins drive |
| `update-location` | Driver → Server | 5-second GPS coordinate stream |
| `location-updated` | Server → Rider | Live marker update on rider's map |
| `send-message` | Client → Server | In-trip messaging |
| `receive-message` | Server → Client | Chat message delivery |
| `complete-trip` | Driver → Server | Finalizes ride in database |
| `trip-completed` | Server → Fleet | Displays completion receipt and fare |

