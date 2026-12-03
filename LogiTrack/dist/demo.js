import { schema, action, state, track, roles, detail } from "./domain.js";
const key = "logitrack-teacher-v2";
const storageError =
  "Demo storage is unavailable. Changes were not saved. Allow site storage or free space, then retry.";
function adapter(database) {
  return {
    exec: (sql) => database.run(sql),
    prepare(sql) {
      function rows(args) {
        const statement = database.prepare(sql);
        try {
          statement.bind(args);
          const out = [];
          while (statement.step()) out.push(statement.getAsObject());
          return out;
        } finally {
          statement.free();
        }
      }
      return {
        all: (...p) => rows(p),
        get: (...p) => rows(p)[0],
        run: (...p) => database.run(sql, p),
      };
    },
  };
}
function encode(bytes) {
  let str = "";
  for (let i = 0; i < bytes.length; i += 16384)
    str += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(str);
}
async function checkImage(value) {
  if (
    typeof value !== "string" ||
    value.length > 180000 ||
    !value.startsWith("data:image/png;base64,")
  )
    return false;
  try {
    const bytes = Uint8Array.from(atob(value.slice(22)), (c) =>
      c.charCodeAt(0),
    );
    const view = new DataView(bytes.buffer);
    if (
      view.getUint32(0) !== 0x89504e47 ||
      view.getUint32(16) !== 520 ||
      view.getUint32(20) !== 170
    )
      return false;
    const img = await createImageBitmap(
      new Blob([bytes], { type: "image/png" }),
    );
    const canvas = document.createElement("canvas");
    canvas.width = 520;
    canvas.height = 170;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    img.close();
    return ctx
      .getImageData(0, 0, 520, 170)
      .data.some((v, i) => i % 4 === 3 && v > 0);
  } catch {
    return false;
  }
}
export async function demo() {
  await new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = "assets/sql-wasm.js";
    s.onload = ok;
    s.onerror = fail;
    document.head.append(s);
  });
  const SQL = await initSqlJs({ locateFile: () => "assets/sql-wasm.wasm" });
  let role = "operations";
  try {
    const saved = sessionStorage.getItem("lt-demo-role");
    if (roles.includes(saved)) role = saved;
  } catch {}
  return async function request(cmd, p = {}) {
    if (cmd === "session") return { role, id: role };
    if (cmd === "login") {
      if (!roles.includes(p.account)) throw Error("Unknown role.");
      role = p.account;
      try {
        sessionStorage.setItem("lt-demo-role", role);
      } catch {}
      return { role, id: role };
    }
    if (!navigator.locks)
      throw Error("Open the demo over HTTPS or localhost to save safely.");
    return navigator.locks.request(key, async () => {
      let raw;
      try {
        raw = localStorage.getItem(key);
      } catch {
        throw Error(storageError);
      }
      let database, db;
      try {
        try {
          database = new SQL.Database(
            raw && cmd !== "reset"
              ? Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))
              : undefined,
          );
          db = adapter(database);
          db.exec(schema);
        } catch {
          throw Error(
            "Demo data could not be opened. Use Reset demo to start again in this browser.",
          );
        }
        const fresh = !raw || cmd === "reset";
        if (fresh) {
          const t = Date.now() - 360000;
          const { code } = action(
            db,
            { id: "customer", role: "customer" },
            "create",
            {
              requestId: "sample",
              quantity: 2,
              district: "Kwun Tong",
              area: "Yau Tong",
              recipient: "Sample recipient",
              address: "Example building",
              contact: "Demo contact",
              payment: "authorized",
            },
            t,
          );
          action(
            db,
            { id: "operations", role: "operations" },
            "approve",
            { code },
            t + 60000,
          );
        }
        const user = { role, id: role };
        let result;
        if (cmd === "state") result = state(db, user);
        else if (cmd === "detail") result = detail(db, user, p.code);
        else if (cmd === "track") result = track(db, p.code);
        else if (cmd === "sample")
          result = db
            .prepare(
              "SELECT code FROM orders ORDER BY CASE WHEN owner='customer' THEN 0 ELSE 1 END,created LIMIT 1",
            )
            .get();
        else if (cmd === "reset") result = {};
        else {
          const valid = cmd === "deliver" && (await checkImage(p.signature));
          result = action(db, user, cmd, p, Date.now(), () => valid);
        }
        if (fresh || !["state", "track", "sample", "detail"].includes(cmd)) {
          try {
            localStorage.setItem(key, encode(database.export()));
          } catch {
            throw Error(storageError);
          }
        }
        return result;
      } finally {
        database?.close();
      }
    });
  };
}
