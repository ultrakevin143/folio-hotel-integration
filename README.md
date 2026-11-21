# Folio Hotel Integration

This folder contains the Folio project and its latest SRS. Folio is a local classroom system for integrating fictional hotel reservation, housekeeping, and restaurant charge exports. It uses Next.js, Express, Prisma, and MySQL.

## Run Folio

On this device, double-click `Start-Folio.cmd`. Follow [RUN_FOLIO.txt](RUN_FOLIO.txt), then open <http://127.0.0.1:3100>. Keep the terminal open during your presentation. The launcher uses the bundled MySQL server and saves local database settings in the ignored private `.folio` and `.env` files.

For the sample workflow, see [docs/DEMO.md](docs/DEMO.md). The latest requirements are in [Folio_Software_Requirements_Specification.docx](Folio_Software_Requirements_Specification.docx).

## Contents

- `projfrontend` — Next.js interface and three sample CSV files.
- `projbackend` — Express API, integration rules, MySQL schema, and migrations.
- `scripts/studio.mjs` — launches Prisma Studio for the configured database.
- `Folio_Software_Requirements_Specification.docx` — latest Folio SRS, version 1.3.
- `docs/DEMO.md` — project walkthrough and sample demonstration.
- `docs/PROJECT_MAP.md` — beginner-friendly explanation of the project structure.

This package excludes installed dependencies and local credentials. `npm.cmd install` recreates the dependencies. Hotel records are synthetic; the system does not connect to live hotel vendors or process payments.
