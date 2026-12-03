import { routeTo } from "./route.js";
export const stages = [
  "Pending",
  "Approved",
  "Processing",
  "Dispatched",
  "Delivered",
];
export const roles = ["customer", "operations", "warehouse", "driver", "admin"];
export const districts = {
  "Hong Kong Island": [
    "Central and Western",
    "Eastern",
    "Southern",
    "Wan Chai",
  ],
  Kowloon: [
    "Kowloon City",
    "Yau Tsim Mong",
    "Sham Shui Po",
    "Wong Tai Sin",
    "Kwun Tong",
  ],
  "New Territories": [
    "Tai Po",
    "Yuen Long",
    "Tuen Mun",
    "North",
    "Sai Kung",
    "Sha Tin",
    "Tsuen Wan",
    "Kwai Tsing",
    "Islands",
  ],
};
export const schema = `
CREATE TABLE IF NOT EXISTS inventory(id INTEGER PRIMARY KEY,available INTEGER NOT NULL CHECK(available>=0));
INSERT OR IGNORE INTO inventory VALUES(1,20);
CREATE TABLE IF NOT EXISTS orders(code TEXT PRIMARY KEY,owner TEXT,recipient TEXT,address TEXT,contact TEXT,district TEXT,quantity INTEGER,status TEXT,created INTEGER,driver TEXT,zone TEXT,ready INTEGER,eta INTEGER,route TEXT,signature TEXT);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,code TEXT,status TEXT,note TEXT,at INTEGER);
CREATE INDEX IF NOT EXISTS order_events ON events(code,id);
CREATE TABLE IF NOT EXISTS destinations(code TEXT PRIMARY KEY,area TEXT,flat TEXT);
CREATE TABLE IF NOT EXISTS requests(actor TEXT,cmd TEXT,key TEXT,body TEXT,result TEXT,PRIMARY KEY(actor,cmd,key));
CREATE TABLE IF NOT EXISTS stock_log(id INTEGER PRIMARY KEY,actor TEXT,at INTEGER,quantity INTEGER,before INTEGER,after INTEGER);`;
export function requireValue(ok, message) {
  if (!ok) throw Error(message);
}
const clean = (v) =>
  String(v ?? "")
    .trim()
    .slice(0, 240);
export function action(
  db,
  user,
  cmd,
  p = {},
  now = Date.now(),
  verifySignature,
) {
  const { role, id } = user;
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const log = (code, status, note) =>
    run(
      "INSERT INTO events(code,status,note,at) VALUES(?,?,?,?)",
      code,
      status,
      note,
      now,
    );
  db.exec("BEGIN IMMEDIATE");
  try {
    let code = p.code;
    let result = {};
    const keyed = ["create", "restock"].includes(cmd);
    const body = JSON.stringify(
      Object.keys(p)
        .sort()
        .filter((k) => k !== "requestId")
        .map((k) => [k, p[k]]),
    );
    if (keyed) {
      requireValue(
        typeof p.requestId === "string" &&
          /^[a-zA-Z0-9-]{1,80}$/.test(p.requestId),
        "A request ID is required.",
      );
      const saved = one(
        "SELECT body,result FROM requests WHERE actor=? AND cmd=? AND key=?",
        id,
        cmd,
        p.requestId,
      );
      if (saved) {
        requireValue(
          saved.body === body,
          "Request ID reused with different details.",
        );
        db.exec("COMMIT");
        return JSON.parse(saved.result);
      }
    }
    if (cmd === "create") {
      requireValue(
        ["customer", "operations"].includes(role),
        "Sign in as Customer or Operations.",
      );
      const q = Number(p.quantity);
      requireValue(
        Number.isInteger(q) &&
          q >= 1 &&
          q <= 10000 &&
          Object.values(districts).flat().includes(p.district) &&
          [p.recipient, p.address, p.contact].every((v) => clean(v)),
        "Enter a valid quantity, district and recipient details.",
      );
      requireValue(
        p.payment === "authorized",
        "Payment declined. Your shipment was not created.",
      );
      code =
        "LT-" +
        crypto.randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase();
      const stock = one("SELECT available FROM inventory WHERE id=1").available;
      const status = q <= stock ? "Pending" : "Cancelled";
      const owner = role === "customer" ? id : p.owner;
      requireValue(
        ["customer", "customer2"].includes(owner),
        "Choose a customer account.",
      );
      run(
        "INSERT INTO orders(code,owner,recipient,address,contact,district,quantity,status,created) VALUES(?,?,?,?,?,?,?,?,?)",
        code,
        owner,
        clean(p.recipient),
        clean(p.address),
        clean(p.contact),
        p.district,
        q,
        status,
        now,
      );
      run(
        "INSERT INTO destinations VALUES(?,?,?)",
        code,
        clean(p.area),
        clean(p.flat),
      );
      result = {
        status,
        requested: q,
        ...(q > stock ? { available: stock } : {}),
      };
      if (q <= stock)
        run("UPDATE inventory SET available=available-? WHERE id=1", q);
      log(
        code,
        status,
        q <= stock
          ? "Order received. Stock reserved."
          : "Order declined. Insufficient stock.",
      );
    } else if (cmd === "restock") {
      requireValue(
        role === "admin" &&
          Number.isInteger(+p.quantity) &&
          +p.quantity > 0 &&
          +p.quantity <= 10000,
        "Enter a valid administrator stock adjustment.",
      );
      const before = one(
        "SELECT available FROM inventory WHERE id=1",
      ).available;
      result = { before, after: before + Number(p.quantity) };
      run("UPDATE inventory SET available=available+? WHERE id=1", +p.quantity);
      run(
        "INSERT INTO stock_log(actor,at,quantity,before,after) VALUES(?,?,?,?,?)",
        id,
        now,
        +p.quantity,
        before,
        result.after,
      );
    } else {
      const o = one(
        "SELECT code,owner,driver,status,quantity,district,ready,eta FROM orders WHERE code=?",
        code,
      );
      requireValue(o, "Shipment not found.");
      const allowed = {
        approve: ["operations", "Pending"],
        assign: ["operations", "Approved"],
        pack: ["warehouse", "Approved"],
        dispatch: ["warehouse", "Processing"],
        delay: ["driver", "Dispatched"],
        deliver: ["driver", "Dispatched"],
      };
      if (cmd === "cancel") {
        requireValue(
          (role === "operations" || (role === "customer" && o.owner === id)) &&
            stages.slice(0, 3).includes(o.status),
          "Cancellation unavailable.",
        );
        run(
          "UPDATE orders SET status='Cancelled',driver=NULL,eta=NULL WHERE code=?",
          code,
        );
        run(
          "UPDATE inventory SET available=available+? WHERE id=1",
          o.quantity,
        );
        log(code, "Cancelled", "Order cancelled. Reserved stock released.");
      } else {
        requireValue(
          allowed[cmd] &&
            allowed[cmd][0] === role &&
            allowed[cmd][1] === o.status,
          "Action unavailable for this role or stage.",
        );
        if (role === "driver")
          requireValue(o.driver === id, "This task belongs to another driver.");
        if (cmd === "approve") {
          run("UPDATE orders SET status='Approved' WHERE code=?", code);
          log(code, "Approved", "Operations approved the shipment.");
        }
        if (cmd === "assign") {
          requireValue(!o.driver, "Driver already assigned.");
          if (
            one(
              "SELECT code FROM orders WHERE driver='driver' AND status NOT IN ('Delivered','Cancelled')",
            )
          ) {
            result.waiting = true;
            if (
              one(
                "SELECT note FROM events WHERE code=? ORDER BY id DESC LIMIT 1",
                code,
              )?.note !== "Vehicle busy. Awaiting assignment."
            )
              log(code, "Approved", "Vehicle busy. Awaiting assignment.");
          } else {
            run("UPDATE orders SET driver='driver' WHERE code=?", code);
            log(code, "Approved", "VAN-01 and its driver reserved.");
          }
        }
        if (cmd === "pack") {
          requireValue(
            o.driver && [30, 60, 300].includes(+p.seconds) && clean(p.zone),
            "Assign a driver, choose a packing time and enter a zone.",
          );
          run(
            "UPDATE orders SET status='Processing',ready=?,zone=? WHERE code=?",
            now + 1000 * p.seconds,
            clean(p.zone),
            code,
          );
          log(code, "Processing", "Packing started in " + clean(p.zone) + ".");
        }
        if (cmd === "dispatch") {
          requireValue(now >= o.ready, "Packing is still underway.");
          const area =
            one("SELECT area FROM destinations WHERE code=?", code)?.area || "";
          const node =
            o.district === "Kwun Tong" &&
            ["Yau Tong", "Kowloon Bay"].find(
              (n) => n.toLowerCase() === area.toLowerCase(),
            );
          const route = routeTo(node || o.district),
            eta = now + route.minutes * 60000;
          run(
            "UPDATE orders SET status='Dispatched',eta=?,route=? WHERE code=?",
            eta,
            (node ? "Locality estimate" : "District-level estimate") +
              " · " +
              route.path.join(" → ") +
              " · " +
              route.km +
              " km",
            code,
          );
          log(code, "Dispatched", "Warehouse handed the parcel to VAN-01.");
        }
        if (cmd === "delay") {
          result.eta = Math.max(now, o.eta) + 600000;
          run("UPDATE orders SET eta=? WHERE code=?", result.eta, code);
          log(code, "Dispatched", "Driver reported a 10-minute delay.");
        }
        if (cmd === "deliver") {
          requireValue(
            verifySignature?.(p.signature) === true,
            "Capture a valid recipient signature first.",
          );
          run(
            "UPDATE orders SET status='Delivered',signature=? WHERE code=?",
            p.signature,
            code,
          );
          log(code, "Delivered", "Recipient signed. Delivery confirmed.");
        }
      }
    }
    if (code) result.code = code;
    if (keyed)
      run(
        "INSERT INTO requests VALUES(?,?,?,?,?)",
        id,
        cmd,
        p.requestId,
        body,
        JSON.stringify(result),
      );
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
const events = [
  ["Order received.", "Order received"],
  ["Order declined.", "Cancelled — insufficient stock"],
  ["Order cancelled.", "Cancelled by request"],
  ["Operations approved", "Shipment approved"],
  ["Vehicle busy.", "Waiting for vehicle"],
  ["VAN-01", "Vehicle assigned"],
  ["Packing started", "Packing started"],
  ["Warehouse handed", "Handed to driver"],
  ["Driver reported", "Delivery delayed by 10 minutes"],
  ["Recipient signed", "Delivered"],
];
function publicEvent(e) {
  const label =
    events.find(([prefix]) => e.note?.startsWith(prefix))?.[1] ||
    "Shipment update";
  return {
    status: e.status,
    at: e.at,
    type: label.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
    label,
  };
}
export function state(db, { id, role }) {
  const fields = {
    customer: "quantity",
    operations: "owner,quantity,driver",
    warehouse: "quantity,driver,zone,ready",
    driver: "recipient,contact,address,driver,flat",
    admin: "",
  };
  requireValue(roles.includes(role), "Unknown role.");
  const filter =
    role === "customer"
      ? "WHERE owner=?"
      : role === "driver"
        ? "WHERE driver=?"
        : "";
  const extra = fields[role] ? ", " + fields[role] : "";
  const rows = db
    .prepare(
      "SELECT o.code,status,eta,district,area,route" +
        extra +
        " FROM orders o LEFT JOIN destinations USING(code) " +
        filter +
        " ORDER BY created DESC,o.rowid DESC",
    )
    .all(...(filter ? [id] : []));
  for (const row of rows)
    row.latest = publicEvent(
      db
        .prepare(
          "SELECT status,at,note FROM events WHERE code=? ORDER BY id DESC LIMIT 1",
        )
        .get(row.code) || { status: row.status },
    );
  const data = { role, orders: rows };
  if (role !== "customer")
    data.stock = db
      .prepare("SELECT available FROM inventory WHERE id=1")
      .get().available;
  if (role === "admin")
    data.adjustments = db
      .prepare(
        "SELECT actor,at,quantity,before,after FROM stock_log ORDER BY id DESC LIMIT 25",
      )
      .all();
  return data;
}
export function track(db, code) {
  const o = db
    .prepare("SELECT code,status,eta FROM orders WHERE code=?")
    .get(code);
  requireValue(o, "Shipment not found.");
  o.events = db
    .prepare("SELECT status,note,at FROM events WHERE code=? ORDER BY id DESC")
    .all(code)
    .map(publicEvent);
  return o;
}
export function detail(db, user, code) {
  const row = db
    .prepare("SELECT owner,driver FROM orders WHERE code=?")
    .get(code);
  const allowed =
    row &&
    roles.includes(user.role) &&
    (user.role !== "customer" || row.owner === user.id) &&
    (user.role !== "driver" || row.driver === user.id);
  requireValue(allowed, "Shipment unavailable.");
  const result = track(db, code);
  const fields = ["customer", "operations", "driver"].includes(user.role)
    ? "address,flat,recipient,contact,signature,"
    : "";
  Object.assign(
    result,
    db
      .prepare(
        "SELECT " +
          fields +
          "district,area,route FROM orders LEFT JOIN destinations USING(code) WHERE code=?",
      )
      .get(code),
  );
  return result;
}
