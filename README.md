# snowflake-viz-tulip

One Tulip custom widget, many visualizations. Snowflake query results go in as a JSON text prop; a `Config` prop picks the visualization; the code is loaded from this repo via jsDelivr so updates ship with a `git push`.

```
Snowflake -> Query Database fn -> Trigger -> widget prop "Data"
widget "Refresh" event -> Trigger -> re-run Query Database -> set "Data"
```

## Widget setup in Tulip

Create a custom widget and paste in `widget/stub.html`, `widget/stub.css`, `widget/stub.js`.

| Kind | Name | Type | Notes |
|------|------|------|-------|
| Prop | `Data` | Text | Raw JSON from Query Database (Snowflake SQL API body) or an array of objects |
| Prop | `Config` | Text | JSON, see below |
| Event | `Refresh` | none (no payload) | Bind to a trigger that re-runs the connector function and sets `Data` |
| Event | `Item Selected` | Text | Row clicked; payload is the typed row as a JSON string (parse it in the trigger) |
| Event | `Error` | Text | Bad Data/Config, renderer failure, refresh timeout |
| Event | `Library failed` | Text | Core could not be loaded from GitHub |

All event payloads are sent as strings (objects as JSON text), so declare every event payload as Text.

Prefer the **new custom widget runtime**. Allow `cdn.jsdelivr.net` on customer networks.

## Config

```json
{ "viz": "table", "title": "Orders", "refresh": true, "theme": {} }
```

Renderers today: `table`, `json` (debug). Charts, map and timeline are next. Add one with `SnowflakeViz.register(name, fn)` in `src/`.

## Data handling

`src/core.js` turns the Snowflake SQL API response (arrays of strings plus `rowType`) into typed row objects: numbers, booleans, ISO dates/timestamps, parsed VARIANT/ARRAY/OBJECT, nulls. A plain array of objects is also accepted. A multi-partition result raises a warning (keep queries under ~100 rows, use Snowflake views).

## Develop

```bash
npm run dev          # then open http://localhost:8000/dev/harness.html
npm test
```

The harness fakes `getValue`/`setValue`/`fireEvent` and loads core from localhost.

## Release

`stub.js` loads `@main` by default. jsDelivr caches branch URLs for hours: run `npm run purge` after pushing, or pin `VERSION` in the stub to a git tag.
