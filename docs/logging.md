# Logging

VirtualWardrobe is local-first, so logs stay **on the device**. Nothing is uploaded and there is
no crash-reporting service. The logger exists so that failures the app handles quietly (a
thumbnail that couldn't be made, a share that failed) still leave a trace you can inspect.

## What gets logged

Every error or warning the app catches and recovers from, plus uncaught render errors (via the
error boundary) and boot failures. User actions and performance metrics are **not** logged.
Entries can contain error messages, stack traces and file URIs. They never contain photos or
setting values.

## Using the logger (developers)

```ts
import { log } from '@/log';

try {
  await doThing();
} catch (e) {
  log.warn('thing', 'failed, using fallback', e);          // level, scope, message, caught value
}
log.error('catalog', 'add failed', res.error, { id: 7 }); // optional structured context
log.info('boot', 'store ready');
```

- Levels: `debug`, `info`, `warn`, `error`.
- `scope` is a short tag for where it came from (`'studio'`, `'discardImage'`).
- Do not call `console.warn` / `console.error` directly in `src/` or `app/`; use `log`.
- Logging never throws. A broken sink or full disk degrades to a console warning.

Each call is echoed to the console as `[scope] message` (so Metro / browser devtools look as
before) and handed to any registered sinks.

## Where logs are stored

| Platform | Destination |
| --- | --- |
| iOS / Android | `<app documents>/logs/app.log.jsonl` (JSON Lines, one entry per line) |
| Web | Browser devtools console only (no file) |

When the file reaches 256 KiB it is moved to `app.prev.log.jsonl` (replacing the older one) and a
new file starts, so the total stays under about 512 KiB.

Example line:

```json
{"ts":"2026-12-14T20:01:02.003Z","level":"warn","scope":"discardImage","message":"failed (ignored)","error":{"name":"Error","message":"delete failed","stack":"..."}}
```

Fields: `ts` (ISO-8601), `level`, `scope`, `message`, optional `error` (`name`, `message`,
`code`, `stack`) and optional `ctx`.

## Reading the logs

From code, on native:

```ts
import { readLogs, clearLogs } from '@/log/fileSink';

const entries = await readLogs();   // oldest -> newest, across both files
await clearLogs();                  // delete both files
```

There is no in-app "share logs" button yet. For a dev build you can pull the file from the
simulator or device container (Xcode: *Window > Devices and Simulators > Download Container*).
Exporting logs and an agent that reviews them regularly are tracked in
[#217](https://github.com/beckandwhite/VirtualWardrobe/issues/217).

## Code map

| File | Role |
| --- | --- |
| `src/log/logger.ts` | `log`, sinks, error serialisation (platform-free) |
| `src/log/fileStore.ts` | Buffered, rotating JSONL store (testable in node) |
| `src/log/fileSink.ts` | Native sink wired to `expo-file-system` |
| `src/log/fileSink.web.ts` | Web no-op stub |
| `app/_layout.tsx` | Calls `initFileLogging()` once at boot |
