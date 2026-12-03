import { validSignature } from "./signature.js";
import express from "express";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import {
  randomBytes,
  randomUUID,
  timingSafeEqual,
  scryptSync,
} from "node:crypto";
import { schema, action, state, track, roles, detail } from "./dist/domain.js";
const app = express(),
  db = new DatabaseSync(process.env.LOGITRACK_DB || "logitrack.db");
db.exec(schema);
const sessions = new Map(),
  accounts = new Map();
const configuredPassword = process.env.LOGITRACK_DEMO_PASSWORD;
const password = configuredPassword || randomBytes(12).toString("base64url");
for (const role of [...roles, "customer2"]) {
  const salt = randomBytes(16);
  accounts.set(role, { salt, hash: scryptSync(password, salt, 32) });
}
app.use(express.json({ limit: "220kb" }));
app.get("/runtime.json", (_, res) => res.json({ mode: "server" }));
app.use(express.static("dist"));
app.post("/api/:cmd", (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!req.is("application/json")) return res.sendStatus(415);
  const token = req.headers.cookie?.match(/(?:^|; )ltfoxy=([\w-]+)/)?.[1];
  const user = sessions.get(token),
    { cmd } = req.params,
    p = req.body || {};
  try {
    if (cmd === "track") return res.json(track(db, String(p.code)));
    if (cmd === "login") {
      const a = accounts.get(p.account || p.role);
      if (
        !a ||
        typeof p.password !== "string" ||
        p.password.length > 200 ||
        !timingSafeEqual(scryptSync(p.password, a.salt, 32), a.hash)
      )
        return res.status(401).json({ error: "Sign-in failed." });
      const key = randomUUID();
      sessions.delete(token);
      sessions.set(key, {
        id: p.account || p.role,
        role:
          (p.account || p.role) === "customer2"
            ? "customer"
            : p.account || p.role,
        expires: Date.now() + 8 * 3600000,
      });
      res.cookie("ltfoxy", key, {
        httpOnly: true,
        sameSite: "strict",
        secure: false,
        maxAge: 8 * 3600000,
      });
      return res.json({
        role: sessions.get(key).role,
        id: sessions.get(key).id,
      });
    }
    if (cmd === "session")
      return res.json(
        user && user.expires > Date.now()
          ? { id: user.id, role: user.role }
          : { role: null },
      );
    if (!user || user.expires < Date.now())
      return res.status(401).json({ error: "Sign in first." });
    if (cmd === "logout") {
      sessions.delete(token);
      res.clearCookie("ltfoxy");
      return res.json({});
    }
    res.json(
      cmd === "detail"
        ? detail(db, user, p.code)
        : cmd === "state"
          ? state(db, user)
          : action(db, user, cmd, p, Date.now(), validSignature),
    );
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
function start(port){
  const server=app.listen(port,"127.0.0.1",()=>{
    const url="http://127.0.0.1:"+server.address().port;
    console.log("LogiTrack is ready. Open " + url);
    if (!configuredPassword) console.log("Local demo password for all accounts: " + password);
    if(process.platform==="win32" && process.argv.includes("--open")){
      const browser=spawn("rundll32.exe",["url.dll,FileProtocolHandler",url],{detached:true,stdio:"ignore"});
      browser.on("error",()=>console.log("Open the address above in your browser."));
      browser.unref();
    }
  });
  server.on("error",err=>{
    if(err.code==="EADDRINUSE" && port!==0){start(0);return}
    console.error(err.message);process.exitCode=1;
  });
}
start(Number(process.env.PORT||3100));
