# LogiTrack Classroom Edition 3.0.0

A local classroom logistics app built with Node.js, Express, and SQLite.

## Run from source

Install Node.js 22.13 or later. From this directory:

```sh
npm ci
npm test
npm start
```

Open the loopback URL printed in the terminal (usually http://127.0.0.1:3100).
On Windows, after running `npm ci`, you can instead double-click
`START_LogiTrack.cmd` to launch the server and open your browser.

Choose `customer`, `customer2`, `operations`, `warehouse`, `driver`, or
`admin`. The terminal shows a new local demo password on each launch unless
`LOGITRACK_DEMO_PASSWORD` is already set in the environment. Do not commit
passwords or use real customer data in a classroom demonstration.

## Demonstrate a shipment

Create a shipment as a customer. As Operations, approve the order and assign a
vehicle. As Warehouse, start packing and hand it over after the timer ends. As
Driver, sign and confirm delivery. Return to the customer account and open the
tracking timeline.

The server listens only on loopback and stores state in the ignored local
`logitrack.db` file. Stop it with Ctrl+C. The browser-only teacher demo linked
from the repository home is an earlier edition with separate demo data.
