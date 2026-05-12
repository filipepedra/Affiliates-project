# build_chart

`build_chart` is the Teller Agent presentation tool for chart-in-chat responses. It does not read from the database, does not import Prisma, and does not require `RequestContext`; the agent must use `get_user_data` first whenever it needs factual user data.

## Contract

The tool validates one chart payload and returns that same payload so the AI SDK v6 message stream/history can persist it as a `tool-build_chart` part.

Supported chart types:

- `line`
- `bar`
- `stackedBar`

Payload fields:

- `type`: chart type.
- `title`: user-facing chart title shown in the chart card.
- `xAxisKey`: key used for the category axis in every data row. For vertical bar/line charts this is the horizontal axis; for horizontal bar charts this is the vertical axis. The model-facing schema requires the fixed key `x`.
- `valueFormat`: `currency`, `number`, or `percent`.
- `orientation` (optional): `vertical` or `horizontal` for `bar` and `stackedBar`. Omit it for the default vertical/column rendering. `horizontal` is rejected for `line` charts.
- `series`: one or more series descriptors with `key`, `label`, and optional `color`. The model-facing schema accepts `value`, `value2`, `value3`, `value4`, and `value5` as series keys; colors are limited to safe hex/rgb/hsl CSS colors.
- `defaultPeriodKey`: period selected when the chart is first rendered or rehydrated from history.
- `periods`: one to three preloaded datasets. Each period may include up to 50 rows. Each row must include `x` and every selected series key (`value`, `value2`, etc.).

## Guardrails

- `get_user_data` remains the only data-reading tool.
- The agent should call `build_chart` only after data is already available and a chart improves the answer.
- Explanatory text should live in the assistant message before or alongside the chart, not inside the chart payload/card.
- Time-series evolution with at least three points should use `line`; one- or two-point comparisons should use `bar` because a line chart is visually weak with too few points; compositions should use `stackedBar`.
- Use horizontal bar orientation for rankings or category labels that are easier to read on the vertical axis; use the default vertical orientation for traditional column charts.
- The frontend renders at most one chart per `tool-build_chart` output because the output schema is a single chart object, not an array.
- The default period must exist in `periods`.
- Period options are capped at three, and period keys must be unique.
- Each period dataset is capped at 50 rows so horizontal charts cannot create unbounded chat content or oversized Recharts SVGs.
- Series values must be numeric in every row so Recharts can render line/bar values predictably.
- The model-facing JSON Schema is the strict tool-input boundary for generated charts: it only accepts the fixed `x` / `value*` key vocabulary before the runtime validator runs.
- The runtime Zod validator remains more permissive for legacy/persisted payloads, but chart keys and colors are still constrained before rendering because they flow into chart CSS custom properties and inline legend markers.
- The model-facing JSON Schema and runtime Zod schema are colocated in `src/lib/teller-agent/chart-payload.ts` so shared limits stay synchronized.
- The runtime tool schema avoids JSON Schema `additionalProperties` subschemas for Anthropic compatibility after the Mastra runtime bump, so generated chart rows should use only the fixed `x` / `value*` keys above.
- Local UI state such as the selected period or hidden series is never persisted.

## Rendering

`src/components/teller-agent-chart-card.tsx` validates persisted tool output client-side before rendering. Successful `tool-build_chart` parts show the polished chart card instead of the generic tool debug panel. Pending, invalid, or failed tool parts still fall back to the generic tool renderer in `AgentChatPage`.

Period switching and series visibility are local-only interactions over the preloaded payload. They do not call `sendMessage`, `fetch`, or any backend route. When a rehydrated message swaps in a different payload for the same card instance, the component realigns local selected-period and visible-series state to the new payload. Horizontal bar charts are rendered with Recharts `layout="vertical"`, numeric values on the X axis, and the payload category key on the Y axis, with rendered height capped at 640 px.

## Observability

No Sentry or PostHog events are added for chart rendering in V1. The tool logs only privacy-safe summaries:

- success: chart type, period count, and series count;
- validation failure: chart type when present, period count, series count, and a failure code.

It must not log raw datasets, SQL, transaction names, internal IDs, or sensitive financial values.
