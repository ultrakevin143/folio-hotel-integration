import "dotenv/config";
import { createDb } from "./infrastructure/persistence/db.js";
import { createApp } from "./app.js";

const db = createDb();
const port = Number(process.env.PORT ?? 4000);
const host = process.env.HOST ?? (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");
const server = createApp(db).listen(port, host, () => console.log(`Folio API listening on ${host}:${port}`));
server.on("error", error => { console.error(error); process.exitCode = 1; });
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => {
  server.close(() => { void db.$disconnect().finally(() => process.exit(0)); });
});
