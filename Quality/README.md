# Student Grab software tests

For the 1.0.1 release, extract the complete archive to a new folder. The supplied `Quality` and `GrabStudent` folders sit alongside `Install-to-Desktop.cmd`. Run the checks from that parent folder.

## Run locally

Use Node.js 24 or later with the built-in SQLite module. The service, HTTP, database, contention and operational checks use Node's standard library.

```powershell
node Quality/run.cjs
```

To include the real browser journey, install Playwright in a separate test-tools folder or use an existing installation. Point `SG_QC_PLAYWRIGHT` at that installation's Playwright package. On Windows the default Chrome or Edge installation can be detected. On another operating system set `SG_QC_BROWSER` to the installed Chromium executable or use Playwright's bundled Chromium for the Chrome suite. For Edge outside Windows, set the executable explicitly.

```powershell
$env:SG_QC_PLAYWRIGHT = 'C:\test-tools\node_modules\playwright'
node Quality/run.cjs --chrome
```

Each suite can run independently, for example `node Quality/contention.cjs`. Browser options are `--chrome` and `--edge`. Set `SG_QC_SCREENSHOTS=1` to capture the three role dashboards. Use `SG_QC_RESULTS` to choose the evidence directory. Otherwise each suite writes to `Quality/latest`. A failing check returns a nonzero process exit code. An unavailable browser reports a launch error. Read the report for the browsers actually tested on this release.

## Test data and measurements

The runner creates its own temporary accounts and databases. The package checks assume the original clean distribution database. Run them from an extracted release copy. The mail tests use a controlled adapter. The browser suite uses four independent browser contexts and the actual application and database. It first tries loopback TCP, then local HTTP over a named pipe or Unix socket if the environment restricts loopback connections.

The contention suite uses 20 simultaneous workers with independent SQLite connections and a common start barrier. The read and authentication workloads measure service calls in one local process. The JSON evidence records the layer tested, observed outcome and elapsed time. Browser console or startup failures are reported separately from application assertion results.

## Files

| File | Checks |
| --- | --- |
| `http-workflows.cjs` | Runs the original Node TAP suite, recording eight named scenarios and the native runner totals. |
| `service.cjs` | Accounts, verification and recovery rules, school coverage, privacy, ride state, ratings and admin functions. |
| `operations.cjs` | Release data, migrations, backup restore, server startup, admin tools, config, Windows installer and source checks. |
| `contention.cjs` | Competing claims, driver double-booking, duplicate passenger submissions and cancel versus claim. |
| `load.cjs` | Normal sign-in bursts, bounded retries, district board and active-ride reads. |
| `browser.cjs` | Three user interfaces, English and Chinese, mobile widths, keyboard focus, live updates and the trip lifecycle. |

