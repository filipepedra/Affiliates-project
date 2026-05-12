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
- `xAxisLabel`: semantic label for the category/time axis. This replaces the old `xAxisKey` field; the model no longer chooses a dynamic data-row key for the axis.
- `valueFormat`: `currency`, `number`, or `percent`.
- `orientation` (optional): `vertical` or `horizontal` for `bar` and `stackedBar`. Omit it for the default vertical/column rendering. `horizontal` is rejected for `line` charts.
- `series`: one to five series descriptors with `key`, `label`, and optional `color`. Series keys must be safe tokens matching letters, numbers, `_`, or `-`; colors are limited to safe hex/rgb/hsl CSS colors. The frontend-reserved series key `__x` is rejected.
- `defaultPeriodKey`: period selected when the chart is first rendered or rehydrated from history.
- `periods`: one to three preloaded datasets. Each period may include up to 50 rows.
- `periods[].data[]`: fixed row objects with `x` and `values` only. `x` is the category/time value shown on the axis. `values` contains one numeric value for every declared `series[].key`.

Example:

```json
{
  "type": "bar",
  "title": "Gastos por categoria",
  "xAxisLabel": "Categoria",
  "valueFormat": "currency",
  "orientation": "horizontal",
  "series": [{ "key": "expenses", "label": "Gastos" }],
  "defaultPeriodKey": "current_month",
  "periods": [
    {
      "key": "current_month",
      "label": "Mês atual",
      "data": [
        { "x": "Mercado", "values": [{ "key": "expenses", "value": 1250.5 }] },
        { "x": "Transporte", "values": [{ "key": "expenses", "value": 420 }] }
      ]
    }
  ]
}
```

## Why fixed rows are required

Dynamic object rows are forbidden. The previous contract used `xAxisKey` plus arbitrary row objects such as `{ "month": "Jan", "expenses": 1200 }`, implemented with `z.record(...)`. That generated a tool JSON schema with object-valued `additionalProperties`, which Anthropic rejects before answering any message because all tools are sent with every request.

The current `{ x, values }` row shape keeps the schema provider-safe and makes payloads easier for the model to generate reliably. Legacy dynamic-row payloads are not supported; invalid old persisted `tool-build_chart` outputs fall back to the generic tool renderer instead of rendering a chart card.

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
- Payloads are capped at five series.
- Every row must include exactly one numeric value for each declared series key, with no duplicate or unknown `values[].key` entries.
- Chart keys and colors are constrained before rendering because they flow into chart CSS custom properties and inline legend markers.
- Local UI state such as the selected period or hidden series is never persisted.

## Rendering

`src/components/teller-agent-chart-card.tsx` validates persisted tool output client-side before rendering. Successful `tool-build_chart` parts show the polished chart card instead of the generic tool debug panel. Pending, invalid, failed, or legacy dynamic-row tool parts still fall back to the generic tool renderer in `AgentChatPage`.

Before handing data to Recharts, the frontend adapts each fixed row into an internal rendering row: `{ "__x": row.x, [seriesKey]: value }`. The internal `__x` key is reserved for the axis and cannot be used as a series key. `xAxisLabel` is metadata for the semantic payload contract; it is not currently rendered as a visible axis label.

Period switching and series visibility are local-only interactions over the preloaded payload. They do not call `sendMessage`, `fetch`, or any backend route. When a rehydrated message swaps in a different payload for the same card instance, the component realigns local selected-period and visible-series state to the new payload. Horizontal bar charts are rendered with Recharts `layout="vertical"`, numeric values on the X axis, and the internal `__x` category key on the Y axis, with rendered height capped at 640 px.

## Observability

No Sentry or PostHog events are added for chart rendering in V1. The tool logs only privacy-safe summaries:

- success: chart type, period count, and series count;
- validation failure: chart type when present, period count, series count, and a failure code.

It must not log raw datasets, SQL, transaction names, internal IDs, or sensitive financial values.
