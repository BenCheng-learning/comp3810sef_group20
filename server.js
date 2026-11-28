"use strict";

const crypto = require("crypto");
const path = require("path");
const { promisify } = require("util");

const cookieSession = require("cookie-session");
const ejs = require("ejs");
const express = require("express");
const formidable = require("express-formidable");
const { MongoClient, ObjectId } = require("mongodb");

const PORT = Number(process.env.PORT) || 3000;
const MONGO_URI = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017";
const DB_NAME = process.env.MONGODB_DB || "comp3810sef_group20";
const SESSION_SECRET =
    process.env.SESSION_SECRET || "comp3810sef-group20-local-session-secret";
const SESSION_MAX_AGE = 24 * 60 * 60 * 1000;

const app = express();
const scrypt = promisify(crypto.scrypt);

let mongoClient;
let db;
let users;
let freight;
let inventory;

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "lms-ejs-src", "views"));
app.engine("ejs", ejs.__express);

app.use(
    cookieSession({
        name: "lms.sid",
        keys: [SESSION_SECRET],
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        maxAge: SESSION_MAX_AGE
    })
);
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: false, limit: "100kb" }));
const parseMultipart = formidable({
    encoding: "utf-8"
});
app.use((req, res, next) => {
    if ((req.headers["content-type"] || "").toLowerCase().startsWith("multipart/form-data")) {
        return parseMultipart(req, res, next);
    }
    return next();
});
app.use(express.static(path.join(__dirname, "lms-ejs-src", "public")));

function asyncRoute(handler) {
    return function (req, res, next) {
        Promise.resolve(handler(req, res, next)).catch(next);
    };
}

function httpError(status, message) {
    const error = new Error(message);
    error.status = status;
    return error;
}

function text(value) {
    return typeof value === "string" ? value.trim() : "";
}

function bodyOf(req) {
    return Object.assign({}, req.body || {}, req.fields || {});
}

function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function contains(value) {
    return { $regex: escapeRegex(text(value)), $options: "i" };
}

function validDate(value) {
    const date = text(value);
    if (!date) return "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw httpError(400, "Date must use the YYYY-MM-DD format.");
    }
    const parsed = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
        throw httpError(400, "Date is not valid.");
    }
    return date;
}

function today() {
    return new Date().toISOString().slice(0, 10);
}

function numberValue(value, field, minimum = 0) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < minimum) {
        throw httpError(400, `${field} must be a number greater than or equal to ${minimum}.`);
    }
    return parsed;
}

function integerValue(value, field, minimum = 0) {
    const parsed = numberValue(value, field, minimum);
    if (!Number.isInteger(parsed)) {
        throw httpError(400, `${field} must be a whole number.`);
    }
    return parsed;
}

function required(value, label) {
    const result = text(value);
    if (!result) throw httpError(400, `${label} is required.`);
    return result;
}

function objectId(value) {
    if (!ObjectId.isValid(value)) {
        throw httpError(400, "A valid MongoDB document id is required.");
    }
    return new ObjectId(value);
}

function statusValue(value, fallback = "Pending") {
    const status = text(value) || fallback;
    if (!["Pending", "In Transit", "Delivered"].includes(status)) {
        throw httpError(400, "Status must be Pending, In Transit, or Delivered.");
    }
    return status;
}

function freightDocument(body) {
    return {
        orderNumber: required(body.orderNumber, "Order number"),
        customerName: required(body.customerName, "Customer name"),
        receiver: required(body.receiver, "Receiver"),
        destination: required(body.destination, "Destination"),
        weight: numberValue(body.weight, "Weight"),
        status: statusValue(body.status),
        date: validDate(body.date) || today(),
        createdAt: new Date(),
        updatedAt: new Date()
    };
}

function freightUpdate(body) {
    const update = {};
    const fields = [
        ["orderNumber", "Order number"],
        ["customerName", "Customer name"],
        ["receiver", "Receiver"],
        ["destination", "Destination"]
    ];

    for (const [field, label] of fields) {
        if (Object.prototype.hasOwnProperty.call(body, field)) {
            update[field] = required(body[field], label);
        }
    }
    if (Object.prototype.hasOwnProperty.call(body, "weight")) {
        update.weight = numberValue(body.weight, "Weight");
    }
    if (Object.prototype.hasOwnProperty.call(body, "status")) {
        update.status = statusValue(body.status);
    }
    if (Object.prototype.hasOwnProperty.call(body, "date")) {
        update.date = validDate(body.date);
    }

    if (Object.keys(update).length === 0) {
        throw httpError(400, "No editable freight fields were supplied.");
    }
    update.updatedAt = new Date();
    return update;
}

function inventoryDocument(body) {
    return {
        sku:
            text(body.sku) ||
            `SKU-${Date.now().toString(36).toUpperCase()}-${crypto
                .randomBytes(2)
                .toString("hex")
                .toUpperCase()}`,
        productName: required(body.productName, "Product name"),
        category: text(body.category) || "Other",
        location: required(body.location, "Location"),
        quantity: integerValue(body.quantity ?? 0, "Quantity"),
        minStock: integerValue(body.minStock ?? 0, "Minimum stock"),
        createdAt: new Date(),
        updatedAt: new Date()
    };
}

function inventoryUpdate(body) {
    const update = {};
    const fields = [
        ["sku", "SKU"],
        ["productName", "Product name"],
        ["category", "Category"],
        ["location", "Location"]
    ];

    for (const [field, label] of fields) {
        if (Object.prototype.hasOwnProperty.call(body, field)) {
            update[field] = required(body[field], label);
        }
    }
    if (Object.prototype.hasOwnProperty.call(body, "quantity")) {
        update.quantity = integerValue(body.quantity, "Quantity");
    }
    if (Object.prototype.hasOwnProperty.call(body, "minStock")) {
        update.minStock = integerValue(body.minStock, "Minimum stock");
    }

    if (Object.keys(update).length === 0) {
        throw httpError(400, "No editable inventory fields were supplied.");
    }
    update.updatedAt = new Date();
    return update;
}

async function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = await scrypt(password, salt, 64);
    return { passwordSalt: salt, passwordHash: Buffer.from(derived).toString("hex") };
}

async function passwordMatches(password, user) {
    if (!user.passwordHash || !user.passwordSalt) return false;
    const derived = Buffer.from(await scrypt(password, user.passwordSalt, 64));
    const stored = Buffer.from(user.passwordHash, "hex");
    return derived.length === stored.length && crypto.timingSafeEqual(derived, stored);
}

function loginPage(res, message = "") {
    return res.render("login", { message });
}

function registerPage(res, message = "") {
    return res.render("register", { message });
}

app.use(
    asyncRoute(async (req, res, next) => {
        if (!req.session.userId) return next();
        if (!ObjectId.isValid(req.session.userId)) {
            req.session = null;
            return next();
        }

        const user = await users.findOne({ _id: new ObjectId(req.session.userId) });
        if (!user) {
            req.session = null;
            return next();
        }

        req.user = user;
        res.locals.user = user;
        next();
    })
);

function requireAuth(req, res, next) {
    if (req.user) return next();
    return res.redirect("/login");
}

app.use(
    [
        "/dashboard",
        "/freight",
        "/inventory",
        "/scheduling",
        "/tracking",
        "/reporting",
        "/profile"
    ],
    requireAuth
);

app.get("/", (req, res) => {
    res.redirect(req.user ? "/dashboard" : "/login");
});

app.get("/login", (req, res) => {
    if (req.user) return res.redirect("/dashboard");
    return loginPage(res);
});

app.post(
    "/login",
    asyncRoute(async (req, res) => {
        const body = bodyOf(req);
        const email = text(body.email).toLowerCase();
        const password = typeof body.password === "string" ? body.password : "";

        const user = email ? await users.findOne({ email }) : null;
        if (!user || !(await passwordMatches(password, user))) {
            return res.status(401).render("login", {
                message: "Incorrect email or password."
            });
        }

        req.session.userId = user._id.toString();
        res.redirect("/dashboard");
    })
);

app.get("/register", (req, res) => {
    if (req.user) return res.redirect("/dashboard");
    return registerPage(res);
});

app.post(
    "/register",
    asyncRoute(async (req, res) => {
        const body = bodyOf(req);
        const username = text(body.username);
        const email = text(body.email).toLowerCase();
        const password = typeof body.password === "string" ? body.password : "";
        const confirmPassword =
            typeof body.confirmPassword === "string" ? body.confirmPassword : "";

        if (username.length < 3) {
            return res.status(400).render("register", {
                message: "Username must contain at least 3 characters."
            });
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).render("register", {
                message: "Please enter a valid email address."
            });
        }
        if (password.length < 6) {
            return res.status(400).render("register", {
                message: "Password must contain at least 6 characters."
            });
        }
        if (password !== confirmPassword) {
            return res.status(400).render("register", {
                message: "Passwords do not match."
            });
        }

        const existing = await users.findOne({
            $or: [{ email }, { username }]
        });
        if (existing) {
            return res.status(409).render("register", {
                message: "That email address or username is already registered."
            });
        }

        const passwordData = await hashPassword(password);
        await users.insertOne({
            username,
            email,
            ...passwordData,
            status: "Active",
            regDate: today(),
            createdAt: new Date(),
            updatedAt: new Date()
        });

        return res.redirect("/login");
    })
);

app.get("/logout", (req, res) => {
    req.session = null;
    res.redirect("/login");
});

app.get(
    "/profile",
    asyncRoute(async (req, res) => {
        res.render("profile", { user: req.user });
    })
);

app.get(
    "/dashboard",
    asyncRoute(async (req, res) => {
        const keyword = text(req.query.keyword);
        const freightFilter = keyword ? { orderNumber: contains(keyword) } : {};

        const [cargos, todayOrders, pending, inTransit, alert] = await Promise.all([
            freight.find(freightFilter).sort({ createdAt: -1 }).limit(10).toArray(),
            freight.countDocuments({ date: today() }),
            freight.countDocuments({ status: "Pending" }),
            freight.countDocuments({ status: "In Transit" }),
            inventory.countDocuments({ $expr: { $lt: ["$quantity", "$minStock"] } })
        ]);

        res.render("dashboard", {
            user: req.user,
            keyword,
            cargos,
            stats: { todayOrders, pending, inTransit, alert }
        });
    })
);

app.get(
    "/freight",
    asyncRoute(async (req, res) => {
        const filter = {};
        const orderNumber = text(req.query.orderNumber);
        const customerName = text(req.query.customerName);
        const destination = text(req.query.destination);

        if (orderNumber) filter.orderNumber = contains(orderNumber);
        if (customerName) filter.customerName = contains(customerName);
        if (destination) filter.destination = contains(destination);

        const cargos = await freight.find(filter).sort({ createdAt: -1 }).toArray();
        res.render("freightList", {
            user: req.user,
            cargos,
            orderNumber,
            customerName,
            destination
        });
    })
);

app.get("/freight/create", (req, res) => {
    res.render("freightCreate", { user: req.user });
});

app.post(
    "/freight/create",
    asyncRoute(async (req, res) => {
        await freight.insertOne(freightDocument(bodyOf(req)));
        res.redirect("/freight");
    })
);

app.get(
    "/freight/edit",
    asyncRoute(async (req, res) => {
        const cargo = await freight.findOne({ _id: objectId(req.query._id) });
        if (!cargo) throw httpError(404, "Freight order not found.");
        res.render("freightEdit", { user: req.user, cargo });
    })
);

app.post(
    "/freight/update",
    asyncRoute(async (req, res) => {
        const body = bodyOf(req);
        const result = await freight.updateOne(
            { _id: objectId(body._id) },
            { $set: freightUpdate(body) }
        );
        if (result.matchedCount === 0) throw httpError(404, "Freight order not found.");
        res.redirect("/freight");
    })
);

app.get(
    "/freight/status",
    asyncRoute(async (req, res) => {
        const result = await freight.updateOne(
            { _id: objectId(req.query._id) },
            { $set: { status: statusValue(req.query.status), updatedAt: new Date() } }
        );
        if (result.matchedCount === 0) throw httpError(404, "Freight order not found.");
        res.redirect("/freight");
    })
);

app.get(
    "/freight/delete",
    asyncRoute(async (req, res) => {
        const result = await freight.deleteOne({ _id: objectId(req.query._id) });
        if (result.deletedCount === 0) throw httpError(404, "Freight order not found.");
        res.redirect("/freight");
    })
);

app.get(
    "/inventory",
    asyncRoute(async (req, res) => {
        const items = await inventory.find({}).sort({ productName: 1 }).toArray();
        res.render("inventory", { user: req.user, items });
    })
);

app.post(
    "/inventory/create",
    asyncRoute(async (req, res) => {
        await inventory.insertOne(inventoryDocument(bodyOf(req)));
        res.redirect("/inventory");
    })
);

app.get(
    "/inventory/adjust",
    asyncRoute(async (req, res) => {
        const delta = Number(req.query.delta);
        if (!Number.isInteger(delta) || delta === 0) {
            throw httpError(400, "Inventory adjustment must be a non-zero whole number.");
        }

        const item = await inventory.findOne({ _id: objectId(req.query._id) });
        if (!item) throw httpError(404, "Inventory item not found.");

        await inventory.updateOne(
            { _id: item._id },
            {
                $set: {
                    quantity: Math.max(0, item.quantity + delta),
                    updatedAt: new Date()
                }
            }
        );
        res.redirect("/inventory");
    })
);

app.get(
    "/inventory/edit",
    asyncRoute(async (req, res) => {
        const item = await inventory.findOne({ _id: objectId(req.query._id) });
        if (!item) throw httpError(404, "Inventory item not found.");
        res.render("inventoryEdit", { user: req.user, item });
    })
);

app.post(
    "/inventory/update",
    asyncRoute(async (req, res) => {
        const body = bodyOf(req);
        const result = await inventory.updateOne(
            { _id: objectId(body._id) },
            { $set: inventoryUpdate(body) }
        );
        if (result.matchedCount === 0) throw httpError(404, "Inventory item not found.");
        res.redirect("/inventory");
    })
);

app.get(
    "/inventory/delete",
    asyncRoute(async (req, res) => {
        const result = await inventory.deleteOne({ _id: objectId(req.query._id) });
        if (result.deletedCount === 0) throw httpError(404, "Inventory item not found.");
        res.redirect("/inventory");
    })
);

app.get(
    "/scheduling",
    asyncRoute(async (req, res) => {
        const orders = await freight.find({}).sort({ date: 1, createdAt: -1 }).toArray();
        res.render("scheduling", { user: req.user, orders });
    })
);

app.get(
    "/tracking",
    asyncRoute(async (req, res) => {
        const keyword = text(req.query.keyword);
        const filter = keyword ? { orderNumber: contains(keyword) } : {};
        const cargos = await freight.find(filter).sort({ createdAt: -1 }).limit(25).toArray();
        const activeCargo =
            keyword &&
            (await freight.findOne({
                orderNumber: { $regex: `^${escapeRegex(keyword)}$`, $options: "i" }
            }));

        res.render("tracking", {
            user: req.user,
            keyword,
            cargos,
            activeCargo: activeCargo || null
        });
    })
);

app.get(
    "/reporting",
    asyncRoute(async (req, res) => {
        const [totalOrders, pending, inTransit, delivered, topDestinations, lowStockCount] =
            await Promise.all([
                freight.countDocuments({}),
                freight.countDocuments({ status: "Pending" }),
                freight.countDocuments({ status: "In Transit" }),
                freight.countDocuments({ status: "Delivered" }),
                freight
                    .aggregate([
                        { $match: { destination: { $nin: ["", null] } } },
                        { $group: { _id: "$destination", count: { $sum: 1 } } },
                        { $sort: { count: -1, _id: 1 } },
                        { $limit: 5 },
                        { $project: { _id: 0, destination: "$_id", count: 1 } }
                    ])
                    .toArray(),
                inventory.countDocuments({ $expr: { $lt: ["$quantity", "$minStock"] } })
            ]);

        res.render("reporting", {
            user: req.user,
            report: {
                totalOrders,
                statusCounts: {
                    Pending: pending,
                    "In Transit": inTransit,
                    Delivered: delivered
                },
                topDestinations,
                lowStockCount
            }
        });
    })
);

// RESTful APIs are intentionally unauthenticated, as required by the project brief.
app.get(
    "/api/freight",
    asyncRoute(async (req, res) => {
        const filter = {};
        for (const field of ["orderNumber", "customerName", "destination", "status"]) {
            if (text(req.query[field])) filter[field] = contains(req.query[field]);
        }
        const records = await freight.find(filter).sort({ createdAt: -1 }).toArray();
        res.json(records);
    })
);

app.get(
    "/api/freight/:id",
    asyncRoute(async (req, res) => {
        const record = await freight.findOne({ _id: objectId(req.params.id) });
        if (!record) throw httpError(404, "Freight order not found.");
        res.json(record);
    })
);

app.post(
    "/api/freight",
    asyncRoute(async (req, res) => {
        const document = freightDocument(bodyOf(req));
        const result = await freight.insertOne(document);
        res.status(201).json({ _id: result.insertedId, ...document });
    })
);

app.put(
    "/api/freight/:id",
    asyncRoute(async (req, res) => {
        const result = await freight.findOneAndUpdate(
            { _id: objectId(req.params.id) },
            { $set: freightUpdate(bodyOf(req)) },
            { returnDocument: "after" }
        );
        if (!result) throw httpError(404, "Freight order not found.");
        res.json(result);
    })
);

app.delete(
    "/api/freight/:id",
    asyncRoute(async (req, res) => {
        const result = await freight.findOneAndDelete({ _id: objectId(req.params.id) });
        if (!result) throw httpError(404, "Freight order not found.");
        res.json({ message: "Freight order deleted.", deleted: result });
    })
);

app.get(
    "/api/inventory",
    asyncRoute(async (req, res) => {
        const filter = {};
        for (const field of ["sku", "productName", "category", "location"]) {
            if (text(req.query[field])) filter[field] = contains(req.query[field]);
        }
        const records = await inventory.find(filter).sort({ productName: 1 }).toArray();
        res.json(records);
    })
);

app.get(
    "/api/inventory/:id",
    asyncRoute(async (req, res) => {
        const record = await inventory.findOne({ _id: objectId(req.params.id) });
        if (!record) throw httpError(404, "Inventory item not found.");
        res.json(record);
    })
);

app.post(
    "/api/inventory",
    asyncRoute(async (req, res) => {
        const document = inventoryDocument(bodyOf(req));
        const result = await inventory.insertOne(document);
        res.status(201).json({ _id: result.insertedId, ...document });
    })
);

app.put(
    "/api/inventory/:id",
    asyncRoute(async (req, res) => {
        const result = await inventory.findOneAndUpdate(
            { _id: objectId(req.params.id) },
            { $set: inventoryUpdate(bodyOf(req)) },
            { returnDocument: "after" }
        );
        if (!result) throw httpError(404, "Inventory item not found.");
        res.json(result);
    })
);

app.delete(
    "/api/inventory/:id",
    asyncRoute(async (req, res) => {
        const result = await inventory.findOneAndDelete({ _id: objectId(req.params.id) });
        if (!result) throw httpError(404, "Inventory item not found.");
        res.json({ message: "Inventory item deleted.", deleted: result });
    })
);

app.use((req, res) => {
    if (req.path.startsWith("/api/")) {
        return res.status(404).json({ error: "API route not found." });
    }
    return res.status(404).render("info", {
        user: req.user,
        type: "error",
        message: "The requested page was not found."
    });
});

app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);

    let status = error.status || 500;
    let message = status === 500 ? "An unexpected server error occurred." : error.message;

    if (error.code === 11000) {
        status = 409;
        message = "A record with that unique value already exists.";
    }
    if (status === 500) console.error(error);

    if (req.path.startsWith("/api/")) {
        return res.status(status).json({ error: message });
    }

    return res.status(status).render("info", {
        user: req.user,
        type: "error",
        message
    });
});

async function connectDatabase() {
    mongoClient = new MongoClient(MONGO_URI);
    await mongoClient.connect();
    db = mongoClient.db(DB_NAME);
    users = db.collection("users");
    freight = db.collection("freight");
    inventory = db.collection("inventory");

    await Promise.all([
        users.createIndex({ email: 1 }, { unique: true }),
        users.createIndex({ username: 1 }, { unique: true }),
        freight.createIndex({ orderNumber: 1 }, { unique: true }),
        freight.createIndex({ status: 1, date: 1 }),
        inventory.createIndex({ sku: 1 }, { unique: true })
    ]);
}

async function start() {
    await connectDatabase();
    const server = app.listen(PORT, () => {
        console.log(`Logistics Management System is running at http://localhost:${PORT}`);
    });

    async function shutdown(signal) {
        console.log(`\n${signal} received. Shutting down...`);
        server.close(async () => {
            await mongoClient.close();
            process.exit(0);
        });
    }

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
}

start().catch((error) => {
    console.error("Unable to start the server:", error.message);
    process.exit(1);
});
