import "dotenv/config";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "../../generated/prisma/client.js";

export function createDb(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new Error("DATABASE_URL is missing. Configure projbackend/.env for MySQL; see README.md.");
  const url = new URL(connectionString);
  if (url.protocol !== "mysql:") throw new Error("DATABASE_URL must use mysql://. The previous SQLite database is preserved but no longer used.");
  const localHosts = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
  const remote = !localHosts.has(url.hostname);
  if (remote && process.env.FOLIO_REMOTE_MYSQL_TLS !== "true") throw new Error("Remote MySQL is disabled. Set FOLIO_REMOTE_MYSQL_TLS=true to require verified TLS for a network database.");
  const ca = process.env.FOLIO_MYSQL_CA_PEM?.replaceAll("\\n", "\n");
  const adapter = new PrismaMariaDb({
    host: url.hostname, port: Number(url.port || 3306), user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password), database: decodeURIComponent(url.pathname.slice(1)),
    connectionLimit: 5, connectTimeout: 10000,
    ...(remote ? { ssl: { rejectUnauthorized: true, ...(ca ? { ca } : {}) } } : {}),
    // MySQL 8 uses full caching_sha2 authentication after a server restart.
    // Retrieve its RSA key only from this local classroom server.
    allowPublicKeyRetrieval: ["127.0.0.1", "localhost", "::1"].includes(url.hostname),
  });
  return new PrismaClient({ adapter });
}
export type Database = ReturnType<typeof createDb>;
