# Opt-in desktop row ingestion

For the macOS pilot, build the Tauri shell with Cargo feature `native-polars`
and frontend flags `VITE_TABLE_ENGINE=polars`, `VITE_NATIVE_ROWS=1` and
`VITE_NATIVE_BINARY=1`. The standard macOS Tauri target is `darwin`.
TypeScript remains the default. Choose **Settings → General → Table engine
on this Mac → CPU Polars**, click **Done**, quit and reopen the app.
Choose TypeScript and restart to roll back. Rebuilding with
`VITE_TABLE_ENGINE=typescript` ignores any saved preference.

The choice is local to this application profile and is read once per window.
It never enters a dashboard, synced setting or export. Missing, invalid or
unreadable preferences use TypeScript. Web and mobile builds have no selector.
SQL results stay with the TypeScript worker. A build with native rows enabled
uses the same linked-table renderer under both engine choices.

Ordinary stored files still use the existing parser and full worker input.
A single unbucketed text grouping and one signed 32-bit integer sum, min or
max can use the native projection. Each value is checked before transfer.
The worker verifies returned membership and values and computes locally if
the bridge fails or the projection is unsupported. This path does not give
Rust the original file, path, or credentials.

## Existing in-memory input

`VITE_NATIVE_BINARY=1` enables binary transfer for eligible complete
text and numeric inputs. The worker keeps a synchronous scalar snapshot
during registration. Each request contains up to 16,384 rows and 8 MiB.
The schema is pinned at reservation. The frame contains the ASCII magic
`BDC1`, the 36-byte ASCII handle, little-endian u32 offset and count,
then an ID column and the schema columns. Text is UTF-8 prefixed by byte
length (u32 LE). Numeric fields are finite f64 LE. A failed transfer
releases the reservation and uses the complete worker fallback.
Unsupported values and SQL sources retain their existing routes.

## Trusted CSV adapters

An adapter with an independently authorized reader can supply
`SourceAdapter.nativeCsv` alongside its normal acquisition method. The
descriptor declares the row count, complete dataset metadata and a
loader. Only the native executor consumes this descriptor. Supply it
only for inputs with known schema, row count and stable IDs. The source
must be UTF-8 CSV with an initial `id` column and the exact ordered
headers declared by the adapter. Empty text remains empty. Nulls and
non-finite numbers are unsupported. Rust bounds input to 192 MiB and
checks row count, column shape and identity before publication. The
caller must preserve any stricter import limits and handle upstream
transport status, byte lengths, timeouts and authorization.

The loader receives a window-scoped reservation, headers and abort
signal. The host should pass its existing authorized reader to
`Registry::read_csv` and return the accepted count. Never accept a
client-provided path, URL or credential as authority. The registry
does not hold its mutex during reads. Revocation prevents publication.
Reader errors fail closed. Adapters must cancel transport work on
abort, since the registry cannot interrupt a blocked reader.

The isolated QA host supplies generated files and a fixed loopback
response. Normal file import, authenticated providers and SQL are
unchanged. Enabling native rows alone does not reroute existing CSV
files or network requests. Full worker replay for unsupported operations
can still require significant memory.

## Host-authorized HTTPS refresh

A trusted host can construct one native `remote_csv::Feed` per window,
endpoint and authorization grant. Enable `revalidate` on that adapter
and pass the optional fourth loader argument (the previous registration)
to `Feed::load`. Run blocking network work off the UI thread. The host
must bind the feed to the approved source and caller, close outstanding
registrations on logout or grant changes, and replace the feed on renewal.
Do not expose a generic request command. The shipped provider routes
do not yet install this adapter.

Requests require HTTPS and disable proxies and redirects. Responses
must be uncompressed CSV with a known byte length. Only matching strong
ETags for the same feed, headers, shape and owner permit reuse. An
unchanged response shares immutable columns under a temporary handle.
On explicit refresh the executor checks both registrations in Rust.
If they refer to the same committed allocation and metadata matches,
a settled linked tree keeps its current handles, revisions and results.
The temporary handle is released. SQL dependencies, unresolved relative
date filters and unsettled trees take the normal refresh path. Concurrent
model edits keep their own invalidations. Changed inputs activate the
prepared registration without a second download. A denial permanently closes
that feed and drops its registrations. Failed verification clears the
source view and its dependent views. Aborting a registration prevents
publication but an in-flight blocking read can last until timeout.
