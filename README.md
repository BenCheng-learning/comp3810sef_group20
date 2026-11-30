# comp3810sef_group20
# Logistics Management System (LMS)

COMP3810SEF Autumn 2026 — Group Project (Server-side Application)

---

## 1. Project Info

**Project name:** Logistics Management System (LMS)

**What this server-side app does:**
LMS is a web-based logistics and warehouse management application built with **Express.js** and **MongoDB**. It lets authorized users:

- Register an account and log in / log out (cookie-session authentication, scrypt-hashed passwords).
- Manage **freight orders** (cargo booking): create, search, update status, edit and delete orders.
- Manage **warehouse inventory**: add products, adjust stock (+/-), edit and delete items, with low-stock alerts.
- View an operations **dashboard**, a **scheduling** board, order **tracking**, and an aggregated **reporting** page.
- Consume **RESTful CRUD services** (unauthenticated, as allowed by the project brief) for both freight and inventory data.

The UI is rendered with **EJS templates** and a shared "Business Blue" admin theme (sidebar navigation + top bar + content area).

---

## 2. Group Info

**Group intro**

- Group No.: **Group 20** (comp3810sef_group20)

| # | Student Name | SID |
|---|--------------|-----|
| 1 | CHENG Yin Chi | 13739110 |
| 2 | LI Yu Siu | 13577698 |
| 3 | HO Pak Hei | 13614754 |
| 4 | TAM Kit Hung | 13882263 |
| 5 | LI Ming Ze | 13647736 |
| 6 | TING Ka Ho | 13553547 |

**Workload division** (adjust to your actual division of work)

| Member | Work role |
|--------|-----------|
| CHENG Yin Chi | Project leader / README part |
| LI Yu Siu | UI Design (style.css) and deployment|
| HO Pak Hey | Primary Designer of server.js |
| TAM Kit Hung | Primary Designer of package.json |
| LI Ming Ze | System testing and Present |
| TING Ka Ho | System testing and Present|

---

## 3. Project File Intro

Project folder structure:

```
comp3810sef_group20/
├── server.js          // compulsory - the whole backend (routes, auth, DB, APIs)
├── package.json       // compulsory - project metadata and dependencies
├── public/            // static resources
│   └── style.css
├── views/            // static resources
│   └── dashboard.ejs
│   └── freightCreate.ejs
│   └── freightEdit.ejs
│   └── freightList.ejs
│   └── info.ejs
│   └── inventory.ejs
│   └── inventoryEdit.ejs
│   └── login.ejs
│   └── profile.ejs
│   └── register.ejs
│   └── reporting.ejs
│   └── scheduling.ejs
│   └── tracking.ejs
└── README.md          // compulsory - this file
```

### server.js

A single-file Express application that provides:

- **App setup** — EJS view engine, `cookie-session` signed session cookie (`lms.sid`, httpOnly, 24-hour max age), JSON / urlencoded / multipart body parsing, static file serving from `public/`.
- **Configuration via environment variables** (with safe defaults for local development): `PORT` (3000), `MONGODB_URI`, `MONGODB_DB` (`comp3810sef_group20`), `SESSION_SECRET`.
- **MongoDB connection** using the official `mongodb` driver; three collections: `users`, `freight`, `inventory`. Unique indexes are created on `users.email`, `users.username`, `freight.orderNumber`, `inventory.sku`, plus a compound index `freight.{status,date}`.
- **Authentication** — register / login / logout with scrypt password hashing + random salt and constant-time comparison; a session middleware loads `req.user`; `requireAuth` protects all CRUD pages.
- **Freight order module** — list with search filters, create form, edit form, one-click status change (Pending / In Transit / Delivered), delete.
- **Inventory module** — list, create, +/- quantity adjustment, edit, delete; low-stock rule `quantity < minStock`.
- **Dashboard / scheduling / tracking / reporting pages** — live statistics, counts, top destinations (aggregation pipeline), low-stock alert count.
- **Input validation helpers** — required fields, numeric / integer checks, `YYYY-MM-DD` date validation, status whitelist, ObjectId validation, regex escaping for search.
- **RESTful JSON APIs under `/api/`** (see Section 4.3) and centralized 404 / error handlers (duplicate key → 409, JSON errors for `/api/*`, rendered error page otherwise).
- **Graceful shutdown** on SIGINT / SIGTERM (closes HTTP server and Mongo connection).

### package.json

- Project: `comp3810sef_group20` — "Logistic Management", version 0.0.1, Node.js >= 18.
- Start script: `npm start` → `node server`.
- Dependencies:

| Dependency | Version | Purpose |
|------------|---------|---------|
| express | * | Web framework (routing, middleware) |
| mongodb | 6.9.0 | Official MongoDB driver |
| ejs | * | Server-side HTML template engine |
| cookie-session | * | Signed cookie-based session (login state) |
| express-formidable | * | multipart/form-data body parsing |
| bcryptjs | * | Password-hashing library listed in dependencies (note: `server.js` itself hashes with Node's built-in `crypto.scrypt`) |
| nodemon | * | Auto-restart during development |

### public/ (static folder)

- `style.css` — the shared "Business Blue" theme: CSS variables, left sidebar layout, top bar with user chip and logout link, cards, forms, tables, status badges, buttons, responsive rules for mobile.

### views/ (EJS templates)

Templates rendered by `server.js` (partials such as header/footer may be shared):

| Template | Page |
|----------|------|
| `login.ejs` | Login page |
| `register.ejs` | Sign-up page |
| `dashboard.ejs` | Operations dashboard (stats + recent orders + search) |
| `freightList.ejs` | Freight order list + search filters |
| `freightCreate.ejs` | Create freight order form |
| `freightEdit.ejs` | Edit freight order form |
| `inventory.ejs` | Inventory list + add / adjust / edit / delete UI |
| `inventoryEdit.ejs` | Edit inventory item form |
| `scheduling.ejs` | Order scheduling board (sorted by date) |
| `tracking.ejs` | Track an order by order number |
| `reporting.ejs` | Reports: status counts, top destinations, low-stock count |
| `profile.ejs` | Current user profile |
| `info.ejs` | General info / error page |

### models/

Not used in this project. Data schemas are defined inline in `server.js` (field builders `freightDocument`, `inventoryDocument`, and the user document written in `/register`); the collections and their fields are documented in Section 4.4.

---

## 4. Operation Guides

### 4.0 Installation and start-up

```bash
# 1) Install dependencies
npm install

# 2) (Optional) override configuration
export MONGODB_URI="mongodb+srv://<user>:<password>@<host>/"
export MONGODB_DB="comp3810sef_group20"
export SESSION_SECRET="<a-long-random-secret>"
export PORT=3000

# 3) Start the server
npm start
```

Open `http://localhost:3000` in a browser. You should see the console message
`Logistics Management System is running at http://localhost:3000`.

### 4.1 Use of Login / Logout pages

**Valid login information.** The user database is created and filled through the app's own
sign-up page, so any account you register is valid. For the demo/examination you may
pre-register these accounts (fill in before submission):

| Email | Password | Purpose |
|-------|----------|---------|
| s1388226@live.hkmu.edu.hk | 13882263 | Demo account with sample data |
| _(any valid email)_ | _(chosen at sign-up)_ | Any self-registered account |

**Sign-in steps**

1. Open `http://localhost:3000` — you are redirected to `/login`.
2. Enter your email and password, then click **Sign in**. A session cookie (`lms.sid`, httpOnly, 24 h) is issued and you are redirected to `/dashboard`.
3. Wrong credentials return 401 with the message "Incorrect email or password."
4. No account yet? Click the sign-up link on the login page → `/register`, provide username (>= 3 chars), a valid email, and a password (>= 6 chars, confirmed twice). On success you are redirected to `/login`.
5. All protected pages (`/dashboard`, `/freight`, `/inventory`, `/scheduling`, `/tracking`, `/reporting`, `/profile`) require login; unauthenticated visits are redirected to `/login`.

**Log out.** Every CRUD page's top bar shows the logged-in user and a **Logout** link
(`GET /logout`). Clicking it clears the session and returns to `/login`.

### 4.2 Use of the CRUD web pages (authenticated)

| Operation | Page / UI element |
|-----------|-------------------|
| **Create (freight)** | Freight Orders page → **"New Order"** button → `/freight/create` form (order number, customer, receiver, destination, weight, status, date) → submit |
| **Read (freight)** | Freight Orders page search form — filter by **Order Number / Customer Name / Destination**, then **Search**; also search box on Dashboard and Tracking pages |
| **Update (freight)** | Each order row has **Edit** (opens `/freight/edit?_id=...` form) and one-click **status change** buttons (Pending → In Transit → Delivered) |
| **Delete (freight)** | Each order row has a **Delete** button (with confirmation) |
| **Create (inventory)** | Inventory page → **"Add Product"** form (SKU optional — auto-generated if blank, product name, category, location, quantity, min. stock) → submit |
| **Read (inventory)** | Inventory page lists all items sorted by product name; Dashboard shows a low-stock alert count |
| **Update (inventory)** | Per-row **"+/-" buttons** adjust quantity, and **Edit** opens `/inventory/edit?_id=...` for full-field editing |
| **Delete (inventory)** | Per-row **Delete** button |
| Extra pages | **Scheduling** (`/scheduling`), **Tracking** (`/tracking?keyword=<order number>`), **Reporting** (`/reporting`), **Profile** (`/profile`) |

### 4.3 Use of the RESTful CRUD services

All APIs live under `/api/`, return JSON, and are **intentionally not authenticated**
(the project brief states RESTful services need no authentication). Replace `<BASE>` with
`http://localhost:3000` and `<ID>` with a MongoDB ObjectId taken from a GET response.

| # | HTTP method | Path URI | Function |
|---|-------------|----------|----------|
| 1 | GET | `/api/freight` | Read freight orders (filters: `orderNumber`, `customerName`, `destination`, `status`) |
| 2 | GET | `/api/freight/:id` | Read one freight order |
| 3 | POST | `/api/freight` | Create a freight order |
| 4 | PUT | `/api/freight/:id` | Update a freight order |
| 5 | DELETE | `/api/freight/:id` | Delete a freight order |
| 6 | GET | `/api/inventory` | Read inventory items (filters: `sku`, `productName`, `category`, `location`) |
| 7 | GET | `/api/inventory/:id` | Read one inventory item |
| 8 | POST | `/api/inventory` | Create an inventory item |
| 9 | PUT | `/api/inventory/:id` | Update an inventory item |
| 10 | DELETE | `/api/inventory/:id` | Delete an inventory item |

**How to test:** with `curl` (any REST client also works). Unknown `/api/*` paths return
`404 {"error":"API route not found."}`; validation failures return 400 with an `error` message;
duplicate unique values return 409.

```bash
# --- Freight ---

# 1. GET list (with optional filters)
curl "<BASE>/api/freight"
curl "<BASE>/api/freight?status=Pending&destination=kai"

# 2. GET one
curl "<BASE>/api/freight/<ID>"

# 3. POST create
curl -X POST "<BASE>/api/freight" \
  -H "Content-Type: application/json" \
  -d '{"orderNumber":"ORD-2026-901","customerName":"Group20 Demo Co","receiver":"Chan Tai Man","destination":"Kwai Chung Warehouse","weight":120.5,"status":"Pending","date":"2026-11-29"}'

# 4. PUT update (send only the fields to change; take <ID> from the POST response)
curl -X PUT "<BASE>/api/freight/<ID>" \
  -H "Content-Type: application/json" \
  -d '{"status":"Delivered"}'

# 5. DELETE
curl -X DELETE "<BASE>/api/freight/<ID>"

# --- Inventory ---

# 6. GET list
curl "<BASE>/api/inventory?category=Electronics"

# 7. GET one
curl "<BASE>/api/inventory/<ID>"

# 8. POST create (sku is auto-generated if omitted)
curl -X POST "<BASE>/api/inventory" \
  -H "Content-Type: application/json" \
  -d '{"sku":"SKU-DEMO-001","productName":"Wireless Mouse","category":"Electronics","location":"Shelf A-3","quantity":50,"minStock":10}'

# 9. PUT update
curl -X PUT "<BASE>/api/inventory/<ID>" \
  -H "Content-Type: application/json" \
  -d '{"quantity":35,"location":"Shelf B-1"}'

# 10. DELETE
curl -X DELETE "<BASE>/api/inventory/<ID>"
```

### 4.4 Data collections (schema summary)

| Collection | Key fields | Constraints |
|------------|-----------|-------------|
| `users` | `username`, `email`, `passwordSalt`, `passwordHash`, `status`, `regDate` | unique email, unique username |
| `freight` | `orderNumber`, `customerName`, `receiver`, `destination`, `weight`, `status`, `date` | unique orderNumber; status ∈ {Pending, In Transit, Delivered}; date `YYYY-MM-DD` |
| `inventory` | `sku`, `productName`, `category`, `location`, `quantity`, `minStock` | unique sku; integer quantity / minStock >= 0 |

---

## Notes

- Before submission: delete the `node_modules/` folder and zip the project as `comp3810sef_group20.zip`.
- For deployment beyond localhost, override `MONGODB_URI` and `SESSION_SECRET` with your own production values (the defaults in `server.js` are for local development only).
