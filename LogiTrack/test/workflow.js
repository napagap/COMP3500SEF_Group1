import { PNG } from "pngjs";
import { validSignature } from "../signature.js";
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  action,
  state,
  schema,
  track,
  districts,
  detail,
} from "../dist/domain.js";
import { routeTo } from "../dist/route.js";
const form = {
  recipient: "Demo",
  contact: "Test contact",
  address: "Example building",
  quantity: 5,
  payment: "authorized",
  district: "Kwun Tong",
};
function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec(schema);
  return {
    db,
    doit: (role, cmd, p, t) =>
      action(
        db,
        { role, id: role },
        cmd,
        { requestId: crypto.randomUUID(), ...p },
        t,
        validSignature,
      ),
  };
}
test("Timed delivery with proof and public timeline", () => {
  const { db, doit } = setup();
  const { code } = doit("customer", "create", form, 1000);
  assert.equal(state(db, { role: "admin" }).stock, 15);
  doit("operations", "approve", { code }, 2000);
  doit("operations", "assign", { code }, 3000);
  assert.equal(track(db, code).status, "Approved");
  doit("warehouse", "pack", { code, zone: "A1", seconds: 30 }, 4000);
  assert.throws(() => doit("warehouse", "dispatch", { code }, 33999));
  doit("warehouse", "dispatch", { code }, 34000);
  assert.throws(() => doit("driver", "deliver", { code }));
  assert.throws(() =>
    doit(
      "driver",
      "deliver",
      { code, signature: "data:image/png;base64,iVBORw0KGgoTest" },
      36000,
    ),
  );
  const image = new PNG({ width: 520, height: 170 });
  image.data[3] = 255;
  doit(
    "driver",
    "deliver",
    {
      code,
      signature:
        "data:image/png;base64," + PNG.sync.write(image).toString("base64"),
    },
    36000,
  );
  assert.equal(track(db, code).status, "Delivered");
  assert.equal(track(db, code).signature, undefined);
});
test("Shortage, cancellation and role restrictions", () => {
  const { db, doit } = setup();
  const { code } = doit("customer", "create", { ...form, quantity: 21 });
  assert.equal(track(db, code).status, "Cancelled");
  assert.equal(state(db, { role: "admin" }).stock, 20);
  const o = doit("customer", "create", form);
  assert.throws(() => doit("driver", "approve", o));
  doit("customer", "cancel", o);
  assert.throws(() => doit("customer", "cancel", o));
  assert.equal(state(db, { role: "admin" }).stock, 20);
});
test("Busy vehicle and retry", () => {
  const { db, doit } = setup();
  let a = doit("customer", "create", form),
    b = doit("customer", "create", form);
  for (const o of [a, b]) {
    doit("operations", "approve", o);
    doit("operations", "assign", o);
  }
  assert.match(
    state(db, { role: "operations" }).orders.find((x) => x.code === b.code)
      .latest.label,
    /Waiting for vehicle/,
  );
  doit("operations", "cancel", a);
  doit("operations", "assign", b);
  assert.equal(
    state(db, { role: "driver", id: "driver" }).orders[0].code,
    b.code,
  );
});
test("All 18 districts have an estimated route", () => {
  const all = Object.values(districts).flat();
  assert.equal(all.length, 18);
  for (const d of all) assert.ok(routeTo(d).minutes > 0);
});
test("Atomic request replay, shortage, declined payment and stock audit", () => {
  const { db, doit } = setup(),
    order = { ...form, requestId: "same" };
  const a = doit("customer", "create", order);
  assert.deepEqual(doit("customer", "create", order), a);
  assert.equal(state(db, { role: "admin" }).stock, 15);
  assert.throws(() => doit("customer", "create", { ...order, quantity: 4 }));
  assert.throws(
    () => doit("customer", "create", { ...form, payment: "declined" }),
    /not created/,
  );
  const shortage = doit("customer", "create", { ...form, quantity: 21 });
  assert.deepEqual(
    [shortage.status, shortage.requested, shortage.available],
    ["Cancelled", 21, 15],
  );
  const p = { quantity: 3, requestId: "same" };
  doit("admin", "restock", p);
  doit("admin", "restock", p);
  const report = state(db, { role: "admin" });
  assert.equal(report.stock, 18);
  assert.equal(report.adjustments.length, 1);
  assert.deepEqual(
    [
      report.adjustments[0].actor,
      report.adjustments[0].before,
      report.adjustments[0].after,
    ],
    ["admin", 15, 18],
  );
});
test("Separate customer identities and staff-created orders", () => {
  const { db, doit } = setup(),
    a = doit("operations", "create", { ...form, owner: "customer" }),
    b = doit("operations", "create", { ...form, owner: "customer2" });
  for (const [id, own, other] of [
    ["customer", a, b],
    ["customer2", b, a],
  ]) {
    const user = { id, role: "customer" },
      s = state(db, user);
    assert.deepEqual(
      s.orders.map((o) => o.code),
      [own.code],
    );
    assert.equal(s.stock, undefined);
    assert.throws(() => action(db, user, "cancel", other));
  }
});
test("Repeated busy assignment, delay and public event allowlist", () => {
  const { db, doit } = setup(),
    a = doit("customer", "create", form),
    b = doit("customer", "create", form);
  for (const o of [a, b]) {
    doit("operations", "approve", o);
    doit("operations", "assign", o);
  }
  assert.equal(doit("operations", "assign", b).waiting, true);
  assert.equal(
    track(db, b.code).events.filter((e) => e.label === "Waiting for vehicle")
      .length,
    1,
  );
  doit(
    "warehouse",
    "pack",
    { ...a, zone: "Internal secret", seconds: 30 },
    1000,
  );
  doit("warehouse", "dispatch", a, 31000);
  const before = track(db, a.code).eta;
  assert.equal(doit("driver", "delay", a, 32000).eta, before + 600000);
  const pub = track(db, a.code);
  assert.deepEqual(Object.keys(pub).sort(), [
    "code",
    "eta",
    "events",
    "status",
  ]);
  assert.ok(pub.events.some((e) => e.type === "vehicle_assigned"));
  assert.ok(!JSON.stringify(pub).includes("Internal secret"));
  for (const e of pub.events)
    assert.deepEqual(Object.keys(e).sort(), ["at", "label", "status", "type"]);
});
test("Orders in all 18 districts and locality / district routing", () => {
  for (const district of Object.values(districts).flat()) {
    const { db, doit } = setup(),
      o = doit("customer", "create", {
        ...form,
        district,
        area: district === "Kwun Tong" ? "Yau Tong" : "Example village",
      });
    doit("operations", "approve", o);
    doit("operations", "assign", o);
    doit("warehouse", "pack", { ...o, zone: "A1", seconds: 30 }, 1000);
    doit("warehouse", "dispatch", o, 31000);
    assert.match(
      state(db, { role: "warehouse" }).orders[0].route,
      district === "Kwun Tong"
        ? /Locality estimate.*Yau Tong/
        : /District-level estimate/,
    );
  }
});
test("Repeated upgrade preserves original tables, events, signature and ambiguous owner", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(schema.split("CREATE TABLE IF NOT EXISTS destinations")[0]);
  db.exec(
    "INSERT INTO orders(code,owner,status,address,signature) VALUES('OLD','operations','Delivered','Old address','old proof');INSERT INTO events(code,status,note,at) VALUES('OLD','Delivered','Recipient signed.',123);UPDATE inventory SET available=7",
  );
  db.exec(schema);
  db.exec(schema);
  assert.equal(track(db, "OLD").events[0].label, "Delivered");
  assert.equal(state(db, { role: "admin" }).stock, 7);
  assert.deepEqual(
    {
      ...db
        .prepare("SELECT owner,signature,address FROM orders WHERE code='OLD'")
        .get(),
    },
    { owner: "operations", signature: "old proof", address: "Old address" },
  );
  assert.equal(
    state(db, { role: "customer", id: "customer" }).orders.length,
    0,
  );
});
test("Private details are scoped to owner or assigned driver, proof omitted from lists", () => {
  const { db, doit } = setup(),
    { code } = doit("customer", "create", form);
  db.prepare("UPDATE orders SET signature=?,driver='driver' WHERE code=?").run(
    "stored proof",
    code,
  );
  assert.equal(
    detail(db, { role: "customer", id: "customer" }, code).signature,
    "stored proof",
  );
  assert.throws(() => detail(db, { role: "customer", id: "customer2" }, code));
  assert.throws(() => detail(db, { role: "driver", id: "other" }, code));
  for (const role of ["admin", "warehouse"]) {
    const o = detail(db, { role, id: role }, code);
    assert.equal(o.signature, undefined);
    assert.equal(o.contact, undefined);
  }
  for (const role of [
    "customer",
    "operations",
    "driver",
    "admin",
    "warehouse",
  ]) {
    const o = state(db, { role, id: role }).orders[0];
    assert.equal(o.signature, undefined);
  }
});
