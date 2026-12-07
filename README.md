# Grab Student

Students post a pickup and destination in any of Selangor’s nine districts. Drivers see open requests and can claim one active trip at a time. Passengers, drivers and campus administrators have separate workspaces. SQLite stores accounts, verification requests, assignments and trip history.

## Run on Windows

Install Node.js 24 or later. Download [the complete 1.0.1 release](release/GrabStudent-QC.zip), extract it, then open `Install-to-Desktop.cmd`. The first local startup creates an administrator and displays its generated password once.

## Run from source

From the `GrabStudent` folder, run `node server/start.cjs` and open `http://127.0.0.1:8787`. The server creates its local database on first use. Student passwords are generated after school identity verification.

## Host for a campus

The application requires a Node.js server and storage that persists across deployments. The Dockerfile and Compose configuration are inside [GrabStudent](GrabStudent/). Set the public HTTPS origin and mount persistent storage at `/app/data`. Follow the [deployment and administrator setup instructions](GrabStudent/README.md) to provision the first production administrator.

## Test

From `GrabStudent`, run `node --test test/workflows.test.cjs`. For the complete QC suite, extract the release ZIP and follow [the test guide](Quality/README.md). That suite also checks the empty distribution database supplied in the ZIP. Runtime databases, local configuration and backups are excluded from source control.

Release ZIP SHA-256: `e6bbdb6128b332ccb570c9af566c6fa3654847572b7a5d8338356290bb3200ea`.
