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

`Config` is JSON text. Common keys: `viz`, `title`, `refresh` (show the button), `timezone` (IANA, e.g. `Asia/Tokyo`), `theme` (override colours/fonts), `select` (fields sent in `Item Selected`).

Renderers live in `src/renderers/<viz>.js` and load on demand. Built in: `table`, `json` (debug).

**timeline** (plain SVG; scroll to zoom, drag to pan, double-click to reset)
```json
{"viz":"timeline","title":"Tasks on T1",
 "mapping":{"start":"START_TS","end":"END_TS","label":"PROCESS","group":"PROCESS","color":"NOT_OK"},
 "colorRule":{"field":"NOT_OK","gt":0,"color":"#b8403a","else":"#2f8a4f"},
 "timezone":"Asia/Tokyo","select":["TASK_ID","PROCESS","START_TS","END_TS","NOT_OK"]}
```

**chart** (Chart.js, bar or line; optional `y2` line on a right-hand axis)
```json
{"viz":"chart","title":"Checks per day","type":"bar","stacked":false,
 "mapping":{"x":"DAY","y":"CHECKS","series":"MACHINE_NO","y2":"NOT_OK"},"y2Label":"Not OK",
 "format":{"x":"MM-DD","y":"#,##0"},"select":["DAY","MACHINE_NO","CHECKS","NOT_OK"]}
```

**map** (Leaflet circle markers; OpenStreetMap tiles, `"tiles":false` for a plain background)
```json
{"viz":"map","title":"Machines",
 "mapping":{"lat":"LAT","lng":"LNG","label":"LABEL","color":"STATUS","size":"CHECKS",
            "popup":["MACHINE_NO","CHECKS","NOT_OK","LAST_RECORD"]},
 "colors":{"OK":"#2f8a4f","ALERT":"#b8403a"},"select":["MACHINE_NO","LABEL","STATUS"]}
```

Network: chart loads Chart.js and map loads Leaflet from `cdn.jsdelivr.net`; map tiles come from `tile.openstreetmap.org`. If the map cannot reach tiles it shows markers on a plain background with a note.

Theme: every colour comes from one object (`ink`, `accent`, `ok`, `ng`, `bg`, `panel`, `line`, `muted`, `font`, `palette`). Override via `Config.theme` to apply a customer palette.

## Data handling

`src/core.js` turns the Snowflake SQL API response (arrays of strings plus `rowType`) into typed row objects: numbers, booleans, ISO dates/timestamps, parsed VARIANT/ARRAY/OBJECT, nulls. A plain array of objects is also accepted. A multi-partition result raises a warning (keep queries under ~100 rows, use Snowflake views).

## Develop

```bash
npm run dev          # then open http://localhost:8000/dev/harness.html?fx=demo-timeline
npm test
node scripts/make-demo-fixtures.js   # regenerate synthetic fixtures
```

The harness fakes `getValue`/`setValue`/`fireEvent` and loads core from localhost. `fixtures/demo-*.json` are synthetic and committed. Real customer captures go in `fixtures/local/` (gitignored, never commit them to this public repo).

## Release

`stub.js` loads `@main` by default. jsDelivr caches branch URLs for hours: run `npm run purge` after pushing, or pin `VERSION` in the stub to a git tag.
