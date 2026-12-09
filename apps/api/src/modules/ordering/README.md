# ordering (API module)

Drag-and-drop order of lists: one route, `POST /reorder { table, ids[] }`, over a whitelist of tables.

## Public API (`index.ts`)

| Export | What it is |
| --- | --- |
| `orderingRoutes` | `POST /reorder`; mount behind `requireAdmin` |
| `createOrderingService({ repo, events })` | `reorder(table, ids)` |

Emits `site.changed`.

## Error codes

`ORDERING_NOT_FOUND` (404): some ids do not exist.

## Dependencies

`events`, `lib/http`; the table names come from the Zod enum in `@studio/shared`, never from request text. Tables need an `id` and a `sort_order` column.

## Config

None.

## Copy it into another project

Copy the folder and the `reorderBody` schema; change the table whitelist.
