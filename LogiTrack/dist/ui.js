import { roles, stages, districts } from "./domain.js";
const $ = (id) => document.getElementById(id);
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const title = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const fmt = (n) =>
  n
    ? new Intl.DateTimeFormat("en-HK", {
        timeZone: "Asia/Hong_Kong",
        dateStyle: "medium",
        timeStyle: "medium",
      }).format(n) + " HKT"
    : "";
const btn = (cmd, text, cls = "") =>
  '<button type="button" data-act="' +
  cmd +
  '" class="' +
  cls +
  '">' +
  text +
  "</button>";
const options = (xs) =>
  xs.map((x) => "<option>" + esc(x) + "</option>").join("");
const field = (label, key, attrs = 'required maxlength="240"') =>
  "<label>" + label + '<input name="' + key + '" ' + attrs + "></label>";
const badge = (s) => '<span class="chip ' + esc(s) + '">' + esc(s) + "</span>";
const notice = (s) => ($("notice").textContent = s);
let request,
  demo,
  user = {},
  data = { orders: [] },
  view = 0,
  revision = 0,
  signCode,
  signOpener,
  ink = false,
  drawing = false;
const drafts = new Map();
function shipmentForm() {
  const district = Object.entries(districts)
    .map(
      ([r, n]) => '<optgroup label="' + r + '">' + options(n) + "</optgroup>",
    )
    .join("");
  return (
    '<details class="panel"><summary>Create shipment</summary><form data-cmd="create"><p class="muted">Use the district and area to estimate travel. The driver uses the street address for delivery. Fields are required unless marked optional.</p><div class="grid">' +
    (user.role === "operations"
      ? '<label>Customer account<select name="owner">' +
        options(["customer", "customer2"]) +
        "</select></label>"
      : "") +
    field("Recipient", "recipient") +
    field("Contact details", "contact") +
    '<label>Delivery district<select name="district" required><option value="">Choose a district</option>' +
    district +
    "</select></label>" +
    field(
      "Locality / Area",
      "area",
      'required maxlength="240" list="areas" placeholder="e.g. Yau Tong"',
    ) +
    '<datalist id="areas">' +
    options([
      "Yau Tong",
      "Kowloon Bay",
      "Tseung Kwan O",
      "Ma On Shan",
      "Tung Chung",
      "Cheung Chau",
    ]) +
    "</datalist>" +
    field("Street and building", "address") +
    field("Floor / Flat (optional)", "flat", 'maxlength="240"') +
    '<label>Parcel kits<input type="number" name="quantity" min="1" max="10000" value="5" required><span class="error" data-quantity-error></span></label>' +
    '<label>Demo payment<select name="payment"><option value="authorized">Authorized</option><option value="declined">Declined</option></select><span class="error" data-payment-error></span></label></div><button class="primary">Place order</button></form></details>'
  );
}
const guides = {
  operations: "Assign VAN-01 to the sample shipment. Then switch to Warehouse.",
  warehouse:
    "Start packing. After the countdown, hand the parcel to the driver.",
  driver: "Open the dispatched task and confirm delivery with a signature.",
  customer: "View tracking to see the delivery time and full history.",
  admin: "Review stock and add kits to record a stock adjustment.",
};
function setup() {
  ++view;
  ++revision;
  data = { orders: [] };
  drafts.clear();
  $("details").hidden = true;
  $("workspace").hidden = false;
  $("orders").innerHTML = "";
  $("tools").innerHTML = "";
  $("guide").innerHTML = "";
  const role = user.role;
  $("mode").textContent = demo ? "TEACHER DEMO" : "SHARED WORKSPACE";
  $("title").textContent = role
    ? title(role) + " workspace"
    : "Account sign-in";
  $("identity").innerHTML = demo
    ? '<label>Demo role<select id="role">' +
      roles
        .map((r) => '<option value="' + r + '">' + title(r) + "</option>")
        .join("") +
      "</select></label>"
    : role
      ? esc(user.id) + " " + btn("logout", "Sign out")
      : "";
  if (demo) $("role").value = role;
  if (demo && role === "customer")
    $("workspace").insertBefore($("forms"), $("guide"));
  else $("workspace").insertBefore($("guide"), $("forms"));
  if (demo)
    $("guide").innerHTML =
      '<section class="guide"><strong>Classroom demo</strong><p>' +
      guides[role] +
      "</p>" +
      btn("sample", "Try a sample shipment") +
      " " +
      btn("reset", "Reset demo") +
      " <small>Saved in this browser</small></section>";
  if (!role) {
    $("forms").innerHTML =
      '<form class="panel" data-cmd="login"><p>Local classroom demo. Use the password shown in the terminal or configured by the operator.</p><div class="grid"><label>Account<select name="account">' +
      options(["customer", "customer2", ...roles.slice(1)]) +
      "</select></label>" +
      field(
        "Password",
        "password",
        'type="password" required autocomplete="current-password"',
      ) +
      '</div><button class="primary">Sign in</button></form>';
    return;
  }
  $("forms").innerHTML =
    (role !== "customer" ? '<p id="stock"></p>' : "") +
    (["operations", "customer"].includes(role) ? shipmentForm() : "") +
    (role === "admin"
      ? '<form class="panel" data-cmd="restock"><h2>Add inventory</h2>' +
        field(
          "Kits to add",
          "quantity",
          'type="number" min="1" max="10000" required value="5"',
        ) +
        '<button>Add stock</button></form><div id="audit"></div>'
      : "");
  $("tools").innerHTML =
    "<h2>" +
    (role === "customer" ? "My shipments" : "Shipments") +
    '</h2><div class="toolbar"><label>Search shipments<input id="query" placeholder="Tracking number"></label><label>Status<select id="filter">' +
    options(["All statuses", ...stages, "Cancelled"]) +
    "</select></label>" +
    btn("refresh", "Refresh") +
    '<small id="updated"></small></div>';
}
function group(o) {
  if (user.role === "operations")
    return o.status === "Pending"
      ? "Awaiting approval"
      : o.status === "Approved" && !o.driver
        ? "Awaiting vehicle"
        : "Processed";
  if (user.role === "warehouse")
    return o.status === "Approved" && o.driver
      ? "Ready to pack"
      : o.status === "Processing"
        ? Date.now() >= o.ready
          ? "Ready for handover"
          : "Packing"
        : "Other shipments";
  if (user.role === "driver")
    return o.status === "Dispatched" ? "Ready to deliver" : "Other tasks";
  return "Shipments";
}
function controls(o) {
  const role = user.role;
  let html = "";
  if (role === "operations" && o.status === "Pending")
    html = btn("approve", "Approve order", "primary");
  if (role === "operations" && o.status === "Approved" && !o.driver)
    html = btn("assign", "Assign VAN-01", "primary");
  if (role === "warehouse" && o.status === "Approved" && o.driver)
    html =
      '<form data-cmd="pack"><div class="grid">' +
      field(
        "Warehouse zone",
        "zone",
        'required maxlength="240" value="' +
          esc(drafts.get(o.code)?.zone ?? "A1") +
          '"',
      ) +
      '<label>Packing duration<select name="seconds">' +
      [30, 60, 300]
        .map(
          (n) =>
            '<option value="' +
            n +
            '" ' +
            (String(n) === drafts.get(o.code)?.seconds ? "selected" : "") +
            ">" +
            n +
            " seconds</option>",
        )
        .join("") +
      '</select></label></div><button class="primary">Start packing</button></form>';
  if (role === "warehouse" && o.status === "Processing")
    html =
      '<button class="primary" data-act="dispatch" data-ready="' +
      o.ready +
      '">Hand over to driver</button>';
  if (role === "driver" && o.status === "Dispatched")
    html =
      btn("sign", "Confirm delivery", "primary") +
      " " +
      btn("delay", "Report delay");
  if (
    ["customer", "operations"].includes(role) &&
    stages.slice(0, 3).includes(o.status)
  )
    html += " " + btn("cancel", "Cancel order", "danger");
  return html;
}
function eta(o) {
  if (o.status === "Cancelled") return "Delivery cancelled";
  if (o.status === "Delivered")
    return (
      "Delivered · " +
      fmt(o.events?.find((e) => e.status === "Delivered")?.at || o.latest?.at)
    );
  return o.eta
    ? "Estimated arrival (demo) · " + fmt(o.eta)
    : "Estimated arrival available after dispatch";
}
function card(o) {
  const role = user.role;
  let work = "";
  if (role === "driver")
    work =
      "<p>" +
      [o.recipient, o.address, o.flat, o.contact]
        .filter(Boolean)
        .map(esc)
        .join(" · ") +
      "</p>";
  if (role === "warehouse")
    work =
      "<p>" +
      o.quantity +
      " kits · " +
      esc(o.zone || "Zone not selected") +
      "</p>";
  if (o.driver && ["operations", "warehouse"].includes(role))
    work += "<p>VAN-01 · Driver: " + esc(o.driver) + "</p>";
  if (role === "operations" && o.owner === "operations")
    work += "<p>Legacy order · customer unconfirmed</p>";
  return (
    '<article data-code="' +
    esc(o.code) +
    '"><div class="cardhead">' +
    badge(o.status) +
    "<code>" +
    esc(o.code) +
    "</code></div><h3>" +
    [o.area, o.district].filter(Boolean).map(esc).join(", ") +
    "</h3><p>" +
    esc(o.latest.label) +
    " · " +
    fmt(o.latest.at) +
    '</p><p class="muted">' +
    eta(o) +
    "</p>" +
    work +
    '<div class="actions">' +
    btn("detail", "View tracking") +
    btn("copy", "Copy tracking number") +
    "</div>" +
    controls(o) +
    "</article>"
  );
}
function draw() {
  if (!$("filter")) return;
  const term = $("query").value.trim().toUpperCase(),
    filter = $("filter").value;
  const rows = data.orders.filter(
    (o) =>
      o.code.includes(term) &&
      (filter === "All statuses" || filter === o.status),
  );
  const order = {
    operations: ["Awaiting approval", "Awaiting vehicle", "Processed"],
    warehouse: [
      "Ready for handover",
      "Ready to pack",
      "Packing",
      "Other shipments",
    ],
    driver: ["Ready to deliver", "Other tasks"],
  }[user.role] || ["Shipments"];
  $("orders").innerHTML = rows.length
    ? order
        .map((g) => {
          const items = rows.filter((o) => group(o) === g);
          return items.length
            ? "<section>" +
                (g === "Shipments" ? "" : "<h3>" + g + "</h3>") +
                '<div class="cards">' +
                items.map(card).join("") +
                "</div></section>"
            : "";
        })
        .join("")
    : "<p>No matching shipments. " +
      btn("clearFilters", "Clear filters") +
      "</p>";
  tick();
}
function tick() {
  let completed = false;
  document.querySelectorAll("[data-ready]").forEach((b) => {
    const seconds = Math.max(
      0,
      Math.ceil((Number(b.dataset.ready) - Date.now()) / 1000),
    );
    if (!seconds && b.disabled) completed = true;
    b.disabled = seconds > 0;
    b.textContent = seconds
      ? "Packing · " + seconds + "s remaining"
      : "Hand over to driver";
  });
  return completed;
}
setInterval(() => {
  if (tick()) draw();
}, 500);
async function refresh() {
  if (!user.role) return;
  const seq = ++revision;
  const next = await request("state");
  if (seq !== revision) return;
  data = next;
  if ($("stock"))
    $("stock").textContent =
      "Available inventory · " +
      data.stock +
      " kits" +
      (data.stock < 5 ? " · Low stock" : "");
  if ($("audit"))
    $("audit").innerHTML =
      "<h3>Recent stock adjustments</h3>" +
      data.adjustments
        .map(
          (a) =>
            "<p>" +
            fmt(a.at) +
            " · " +
            esc(a.actor) +
            " · " +
            a.before +
            " → " +
            a.after +
            " kits (+" +
            a.quantity +
            ")</p>",
        )
        .join("");
  $("updated").textContent = "Updated " + fmt(Date.now());
  draw();
}
function timeline(o) {
  const active = stages.indexOf(o.status),
    visited = new Set(o.events.map((e) => e.status));
  return (
    badge(o.status) +
    "<p><code>" +
    esc(o.code) +
    '</code></p><p class="estimate">' +
    eta(o) +
    "</p><h2>" +
    esc(o.events[0]?.label || "Shipment update") +
    "</h2>" +
    (o.route ? "<p>Demo route · " + esc(o.route) + "</p>" : "") +
    '<ol class="steps">' +
    stages
      .map((s, i) => {
        const current = i === active,
          done = visited.has(s) || (active >= 0 && i < active);
        return (
          '<li class="' +
          (current ? "current" : done ? "done" : "") +
          '">' +
          (current
            ? "Current · "
            : done
              ? "✓ "
              : o.status === "Cancelled"
                ? "Stopped · "
                : "Upcoming · ") +
          s +
          "</li>"
        );
      })
      .join("") +
    '</ol><h3>Shipment history</h3><ol class="history">' +
    o.events
      .map(
        (e) =>
          "<li><strong>" +
          esc(e.label) +
          "</strong><small>" +
          fmt(e.at) +
          " · " +
          esc(e.status) +
          "</small></li>",
      )
      .join("") +
    "</ol>" +
    (o.address
      ? "<details><summary>Delivery details</summary><p>" +
        [o.recipient, o.area, o.district, o.address, o.flat, o.contact]
          .filter(Boolean)
          .map(esc)
          .join(" · ") +
        "</p>" +
        (typeof o.signature === "string" &&
        o.signature.startsWith("data:image/png;base64,")
          ? '<img style="max-width:100%" alt="Recipient signature" src="' +
            esc(o.signature) +
            '">'
          : "") +
        "</details>"
      : "")
  );
}
async function lookup(code, privateCard = false) {
  const seq = ++view;
  notice("");
  $("workspace").hidden = true;
  $("details").hidden = false;
  $("details").innerHTML =
    btn("back", "Back to workspace") +
    '<article id="result" role="status">Looking up shipment…</article>';
  try {
    const o = await request(privateCard ? "detail" : "track", { code });
    if (seq !== view) return;
    $("result").innerHTML = timeline(o);
  } catch (e) {
    if (seq === view) $("result").textContent = e.message;
  }
}
async function run(fn) {
  try {
    await fn();
  } catch (e) {
    notice(e.message);
  }
}
async function busy(button, fn) {
  if (button.disabled) return;
  button.disabled = true;
  try {
    await fn();
  } finally {
    button.disabled = false;
  }
}
$("lookupForm").onsubmit = (e) => {
  e.preventDefault();
  lookup($("lookup").value.trim().toUpperCase());
};
document.addEventListener("input", (e) => {
  const f = e.target.form;
  if (f?.dataset.cmd === "pack")
    drafts.set(
      f.closest("article").dataset.code,
      Object.fromEntries(new FormData(f)),
    );
  if (f?.dataset.cmd === "create" || f?.dataset.cmd === "restock") {
    delete f.dataset.requestId;
    f.querySelectorAll(".error").forEach((x) => (x.textContent = ""));
  }
  if (["query", "filter"].includes(e.target.id)) draw();
});
document.addEventListener("change", (e) => {
  if (e.target.id === "role")
    run(async () => {
      user = await request("login", { account: e.target.value });
      notice("");
      setup();
      await refresh();
    });
});
document.addEventListener("submit", (e) => {
  const f = e.target,
    cmd = f.dataset.cmd;
  if (!cmd) return;
  e.preventDefault();
  run(() =>
    busy(f.querySelector("button"), async () => {
      const p = Object.fromEntries(new FormData(f));
      if (["create", "restock"].includes(cmd))
        p.requestId = f.dataset.requestId ||= crypto.randomUUID();
      if (cmd === "pack") p.code = f.closest("article").dataset.code;
      let r;
      try {
        r = await request(cmd, p);
      } catch (err) {
        if (cmd === "create" && p.payment === "declined")
          f.querySelector("[data-payment-error]").textContent = err.message;
        throw err;
      }
      delete f.dataset.requestId;
      if (cmd === "login") {
        user = r;
        setup();
        notice("Signed in.");
      }
      if (cmd === "pack") {
        drafts.delete(p.code);
        notice("Packing started.");
      }
      if (cmd === "restock") {
        notice("Stock updated: " + r.before + " → " + r.after + " kits.");
        f.reset();
      }
      if (cmd === "create") {
        if (r.status === "Cancelled") {
          const reason =
            "Order cancelled — insufficient stock. Requested " +
            r.requested +
            " kits; " +
            r.available +
            " available.";
          notice(reason);
          f.querySelector("[data-quantity-error]").textContent = reason;
        } else {
          notice("Shipment created · " + r.code + " ");
          const copy = document.createElement("button");
          copy.dataset.act = "copy";
          copy.dataset.code = r.code;
          copy.textContent = "Copy tracking number";
          $("notice").append(copy);
          f.reset();
        }
      }
      await refresh();
    }),
  );
});
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  run(async () => {
    const cmd = b.dataset.act,
      code = b.dataset.code || b.closest("article")?.dataset.code;
    const o = data.orders.find((x) => x.code === code);
    if (cmd === "back") {
      ++view;
      $("workspace").hidden = false;
      $("details").hidden = true;
      await refresh();
      $("lookup").focus();
      return;
    }
    if (cmd === "refresh") {
      await refresh();
      return;
    }
    if (cmd === "clearFilters") {
      $("query").value = "";
      $("filter").selectedIndex = 0;
      draw();
      return;
    }
    if (cmd === "detail") {
      await lookup(code, true);
      return;
    }
    if (cmd === "copy") {
      await navigator.clipboard.writeText(code);
      notice("Tracking number copied.");
      return;
    }
    if (cmd === "sample") {
      const sample = await request("sample");
      $("lookup").value = sample.code;
      await lookup(sample.code);
      return;
    }
    if (cmd === "logout") {
      await request("logout");
      user = {};
      notice("Signed out.");
      setup();
      return;
    }
    if (cmd === "sign") {
      signCode = code;
      signOpener = b;
      clearPad();
      $("sign").showModal();
      return;
    }
    if (
      cmd === "cancel" &&
      !confirm(
        "Cancel " +
          code +
          "? Current status: " +
          o.status +
          ". This will return " +
          o.quantity +
          " kits to inventory.",
      )
    )
      return;
    if (
      cmd === "delay" &&
      !confirm("Report a 10-minute delay and update the estimated arrival?")
    )
      return;
    if (
      cmd === "reset" &&
      !confirm("Reset all demo shipments in this browser?")
    )
      return;
    await busy(b, async () => {
      const r = await request(cmd, { code });
      if (cmd === "reset") {
        setup();
        notice("Demo reset.");
      } else
        notice(
          r.waiting
            ? "Waiting for vehicle. VAN-01 is busy. Retry after delivery or cancellation."
            : {
                assign: "VAN-01 assigned to driver.",
                approve: "Shipment approved.",
                dispatch: "Handed to driver.",
                cancel: "Order cancelled. Reserved stock returned.",
                delay: "Delay recorded. Updated ETA: " + fmt(r.eta),
              }[cmd],
        );
      await refresh();
    });
  });
});
const pad = $("pad"),
  ctx = pad.getContext("2d");
function clearPad() {
  ctx.clearRect(0, 0, pad.width, pad.height);
  ink = false;
  drawing = false;
  $("confirm").disabled = true;
  $("signError").textContent = "";
}
function point(e) {
  const r = pad.getBoundingClientRect();
  return [
    ((e.clientX - r.left) * pad.width) / r.width,
    ((e.clientY - r.top) * pad.height) / r.height,
  ];
}
pad.onpointerdown = (e) => {
  pad.setPointerCapture(e.pointerId);
  drawing = true;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(...point(e));
};
pad.onpointermove = (e) => {
  if (drawing) {
    ctx.lineTo(...point(e));
    ctx.stroke();
    ink = true;
    $("confirm").disabled = false;
  }
};
pad.onpointerup = pad.onpointercancel = () => (drawing = false);
$("close").onclick = () => $("sign").close();
$("clear").onclick = clearPad;
$("sign").onclose = () => {
  (signOpener?.isConnected ? signOpener : $("query"))?.focus();
};
$("confirm").onclick = () =>
  busy($("confirm"), async () => {
    try {
      if (!ink) throw Error("Sign inside the box first.");
      await request("deliver", { code: signCode, signature: pad.toDataURL() });
      $("sign").close();
      notice("Delivery confirmed.");
      await refresh();
      $("query")?.focus();
    } catch (e) {
      $("signError").textContent = e.message;
    }
  });
window.addEventListener("focus", () => run(refresh));
run(async () => {
  demo = (await (await fetch("runtime.json")).json()).mode === "demo";
  request = demo
    ? await (await import("./demo.js")).demo()
    : async (cmd, p = {}) => {
        const res = await fetch("/api/" + cmd, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(p),
        });
        const result = await res.json();
        if (!res.ok) throw Error(result.error || "Request failed.");
        return result;
      };
  user = await request("session");
  setup();
  await refresh();
});
