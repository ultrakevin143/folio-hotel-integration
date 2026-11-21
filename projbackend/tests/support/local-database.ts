export function requireLocalTestDatabase(value: string) {
  const url = new URL(value);
  if (url.protocol !== "mysql:" || !["127.0.0.1", "localhost", "[::1]", "::1"].includes(url.hostname)) throw new Error("Automated tests require a local loopback MySQL server; remote databases are refused.");
  if (!/^folio_test_[a-z0-9_]+$/.test(url.pathname.slice(1))) throw new Error("TEST_DATABASE_URL must use an expendable folio_test_* database.");
  return url;
}
