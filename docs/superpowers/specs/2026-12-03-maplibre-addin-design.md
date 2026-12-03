# MapLibre Maps add-in

The owner chose one Maps add-in powered by MapLibre after comparing Plotly and MapLibre. It must consume existing `type: map` backend widgets and their `data.map` declarations, including the updated reference backend. Preserve widget IDs, endpoint semantics, saved dashboards, and BDOBB parameter groups.

## Approaches

1. Native Plotly adapter: uses the existing chart library but requires registering geographic traces and additional handling for terrain/extrusions.
2. Mixed Plotly/MapLibre add-in: broad coverage but two engines and duplicated event/data conversion.
3. **MapLibre add-in (owner's choice):** one map engine for the reference suite, with format readers, location lookup, timeline controls, and BDOBB integration implemented around it.

## Deliverable

An installable FINOS/Anywidget-compatible package under `plugins/maps`, rendering through the V3 plugin host rather than adding a native map renderer. Pin MapLibre GL JS 6.20.0 (BSD-3-Clause). Keep its CSS, worker and required assets local to the package with notices and integrity records. An empty local map style must work without an account or external tile service.

Translate coordinate rows, named regions, GeoJSON, points/lines/arcs/arrows, categorical/ranked markers, heat/clusters, extruded polygons/columns, mixed layers, view bounds/centre/pitch, and time slices. Parse KML/GPX, KMZ, and zipped Shapefile through separately pinned readers before adding GeoJSON sources. Preserve identifier strings, original properties, units and source attribution. Missing values remain missing. Unknown variants get an explicit message.

Named places require a location index or geocoder: no silent third-party requests. Initial deterministic reference examples may use a packaged, attributed lookup; unresolvable names are reported. This is an implementation choice, not a claim that the owner approved a geocoding service.

## Host contract gaps to close first

`PluginRenderer` currently ignores its `widget` prop and passes only raw data, stored card parameters, theme, plugin config/state and capabilities. Add a read-only `widgetData` trait exposing the widget's data declarations, never backend authentication/configuration. Pass effective grouped parameters. Apply plugin parameter edits through WidgetCard's existing `splitParamEdit` and apply path; never bypass groups with empty groupEdits.

The sandbox has `connect-src 'none'` and no network command. Preserve that restriction. A narrow `core:map:resource` command may resolve only resources declared by that card's map metadata. Resolve relative paths against its backend; require the same origin; reject arbitrary URLs, path traversal and credential/admin routes, cross-origin redirects, oversized responses and invalid tile coordinates. Authentication remains in the host. Return bounded bytes, content type and attribution; never return headers, backend credentials, or raw credential-bearing errors. Raster/DEM/vector tiles and image/GeoJSON sources use a MapLibre custom protocol backed by this command. Local packaged assets use the existing asset-read command. Exact response limits are an implementer decision to pin before coding from observed fixture sizes.

## Linking and persistence

Map selection writes declared parameters through the host. Table selection and parameter-group changes update the map's effective input and fetched data. Store viewport and layer visibility in bounded per-card plugin state. Preserve these across restart/export/import under the existing plugin state contract. Plugin removal must leave dashboards loadable with an actionable message.

## Qualification

Use upstream reference PR1 f4feda902a60df9ef8b89ba8304d9bedcdbcb713: 84 widgets, 82 app cards, including 11 maps and one linked table on Maps. Test every declared map option, not only defaults. Cover all supplied tile, image, GeoJSON and file endpoints, malformed data, unavailable resources, mixed geometry, changes while fetches are in flight, disposal, resize, dark/light, restore and linked selection.

Browser WebGL tests establish renderer behavior. A real V3 native install/load/render/restart test is separately required; the existing Plotly browser prototype is not MapLibre or add-in proof. Current plugin hosting is desktop-only. Do not claim iPad support until the host/platform and installation flow are implemented and tested on the attached physical device. Test applicable later clients as host changes are carried forward.

## Boundaries

Work only in the isolated managed worktree, never the frozen overnight evidence clone or Claude's worktrees. No pushes, merges or tag changes from this feature. Keep the V1–V10 walk progressing; feature changes invalidate only affected qualification and are recorded by exact commits. Current raw-JSON map results remain failures until a real add-in run replaces them. Preserve licensing for all dependencies and any upstream reused source.
