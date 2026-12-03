# LogiTrack — Logistics Management System (COMP3500SEF Group 1)

## LogiTrack classroom edition

- [Open the browser-only teacher demo (earlier edition; no sign-in)](https://logitrack-comp3500-group1-demo.brownsoul.chatgpt.site)
- [View the LogiTrack 3.0.0 source code and setup guide](./LogiTrack/)

The classroom edition runs locally with SQLite and is separate from the original MongoDB project below.

A full-stack web-based logistics, inventory, and parcel tracking system built with **Node.js**, **Express**, **MongoDB Atlas (Mongoose)**, and **Tailwind CSS**.

---

## ✨ System Overview & Key Features

- **Unified Role-Based Workspace**: Instant sidebar role switcher (`Customer`, `Operations`, `Warehouse`, `Driver`, `Admin`) for classroom demonstrations alongside real JWT authentication and RBAC middleware.
- **Inventory & Order Lifecycle**: Atomic inventory management (starts at 20 standard parcel kits; reserves stock on order creation and restores stock upon cancellation) across all 18 Hong Kong districts.
- **Warehouse Fulfillment**: Persistent packing countdown timer (`packingReadyAt`) that survives page reloads, plus an instant ready demo option.
- **Driver Delivery & Electronic POD**: Driver-scoped task list with HTML5 Canvas electronic Proof-of-Delivery (POD) signature capture and demo route ETA display.
- **Sanitized Public Parcel Tracking**: Real-time tracking timeline lookup (`LT-XXXXXX`) that hides private recipient street addresses and signature data from public queries.

---

## 📋 Prerequisites

Before setting up the project, ensure your computer has:
- **Node.js `>=20.19.0`** (required by Mongoose v8+)
- **Git**

Verify your installed versions in Terminal / Command Prompt:
```bash
node -v
git -v
```

## Quick Start & Verification

### 1. Clone the Repository
```bash
git clone https://github.com/napagap/COMP3500SEF_Group1.git
cd COMP3500SEF_Group1
```

### 2. Install Dependencies
```bash
npm ci
```

### 3. Configure Environment Variables (.env)
Windows (Command Prompt):
```bash
copy .env.example .env
```

macOS / Linux:
```bash
cp .env.example .env
```

Open .env and fill in the shared database connection string (ask the Group Leader in our group chat for MONGO_URI):
```bash
PORT=3000
MONGO_URI=<ASK_GROUP_LEADER_FOR_MONGO_URI>
JWT_SECRET=logistics_super_secret_key_2026
```

### 4. Run Automated Integration Tests
```bash
npm test
```

### 5. Start the Server
```bash
npm start
```

## Team Git Collaboration Workflow

### 1. git pull origin main
```bash
git pull origin main
```

### 2. Push your updates after testing locally:
```bash
git add .
git commit -m "Describe your update"
git push origin main
```
