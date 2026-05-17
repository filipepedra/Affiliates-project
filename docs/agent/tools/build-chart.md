# build_chart

`build_chart` is the Teller Agent presentation tool for chart-in-chat responses. It does not read from the database, does not import Prisma, and does not require `RequestContext`; the agent must use `get_user_data` first whenever it needs factual user data.

## Contract

The tool validates one strict chart payload and returns that same parsed payload so the AI SDK v6 message stream/history can persist it as a `tool-build_chart` part. The semantic contract is a `type`-discriminated union, but the schema exposed to the provider intentionally remains a top-level JSON object because Anthropic strict tool mode rejects root `anyOf`/`oneOf` schemas without `type: "object"`.

Supported chart types:

- Cartesian: `line`, `bar`, `stackedBar`, `area`, `stackedArea`
- Composition: `donut`
- Progress: `radial`

Shared fields:

- `type`: chart type.
- `title`: user-facing chart title shown in the chart card.
- `valueFormat`: `currency`, `number`, or `percent`.
- `defaultPeriodKey`: period selected when the chart is first rendered or rehydrated from history.
- `periods`: one to three preloaded datasets. Period keys must be unique, and `defaultPeriodKey` must match one existing period.

### Cartesian payloads

Cartesian payloads use `line`, `bar`, `stackedBar`, `area`, or `stackedArea`.

Additional fields:

- `xAxisLabel`: semantic label for the category/time axis. This replaces the old `xAxisKey` field; the model no longer chooses a dynamic data-row key for the axis. Preferred payloads always include it; for resilience, Cartesian payloads that omit `xAxisLabel` are normalized with a generic fallback (`Categoria` for horizontal bars, `Eixo X` for vertical bars, or `Período` for time-series charts).
- `orientation` (optional): `vertical` or `horizontal` for `bar` and `stackedBar`. Omit it for the default vertical/column rendering. `horizontal` is rejected for `line`, `area`, and `stackedArea`.
- `series`: one to six series descriptors with `key`, `label`, and optional `color`. Series keys must be safe tokens matching letters, numbers, `_`, or `-`; colors are limited to safe hex/rgb/hsl CSS colors. Renderer/prototype-reserved series keys such as `__x`, `__proto__`, `constructor`, and `prototype` are rejected. Preferred payloads always include `series`; for resilience, single-series Cartesian payloads that omit `series` but include one consistent `values[].key` across all rows are normalized by inferring that series and applying a root-level `color` when present.
- `periods[].data[]`: fixed row objects with `x` and `values` only. `x` is the category/time value shown on the axis. `values` contains exactly one numeric value for every declared `series[].key`.

Cartesian constraints:

- Each period may include 1 to 50 rows.
- Every row must include exactly one numeric value for each declared series key, with no duplicate, missing, unknown, or reserved value keys. This exact-match rule is enforced as a `superRefine` invariant after the row array shape accepts one or more entries.
- `area` and `stackedArea` require at least three rows per period.
- `stackedArea` requires at least two series.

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

### Donut payloads

Donut payloads use `type: "donut"` and model selected-period composition.

Additional fields:

- `centerMetric` (optional): `total`, `largestSlice`, or `none`. It defaults to `total`.
- `periods[].slices[]`: fixed slice objects with `key`, `label`, `value`, and optional `color`.

Donut constraints:

- Each period must have 2 to 6 slices.
- Slice keys must be unique within each period and cannot use renderer/prototype-reserved keys such as `__x`, `__proto__`, `constructor`, or `prototype`.
- Slice values must be finite, numeric, and non-negative.
- Each period total must be greater than zero.
- Slice colors use the same safe CSS color allowlist as series colors.

Example:

```json
{
  "type": "donut",
  "title": "Composição de gastos",
  "valueFormat": "currency",
  "centerMetric": "total",
  "defaultPeriodKey": "current_month",
  "periods": [
    {
      "key": "current_month",
      "label": "Mês atual",
      "slices": [
        { "key": "food", "label": "Mercado", "value": 1250.5 },
        { "key": "transport", "label": "Transporte", "value": 420 }
      ]
    }
  ]
}
```

### Radial payloads

Radial payloads use `type: "radial"` and model progress against a budget, limit, or goal.

Additional fields:

- `label`: metric label. Preferred payloads always include it; for resilience, radial payloads that omit `label` are normalized by reusing `title` as the metric label.
- `color` (optional): safe CSS color for the arc.
- `periods[]`: fixed period objects with `key`, `label`, `value`, and `maxValue`.

Radial constraints:

- `value` must be finite, numeric, and `>= 0`.
- `maxValue` must be finite, numeric, and `> 0`.
- `value` may exceed `maxValue`; the frontend caps only the visual arc at 100% while showing the real percentage.

Example:

```json
{
  "type": "radial",
  "title": "Uso do orçamento",
  "label": "Orçamento mensal",
  "valueFormat": "currency",
  "defaultPeriodKey": "current_month",
  "periods": [
    {
      "key": "current_month",
      "label": "Mês atual",
      "value": 1180,
      "maxValue": 1000
    }
  ]
}
```

## Why fixed rows and slices are required

Dynamic object rows are forbidden. The previous contract used `xAxisKey` plus arbitrary row objects such as `{ "month": "Jan", "expenses": 1200 }`, implemented with `z.record(...)`. That generated a tool JSON schema with object-valued `additionalProperties`, which Anthropic rejects before answering any message because all tools are sent with every request.

The current union keeps every variant provider-safe with fixed row, slice, and period shapes. Legacy dynamic-row payloads are not supported; invalid old persisted `tool-build_chart` outputs fall back to the generic tool renderer instead of rendering a chart card. Persisted tool parts whose output is a validation-error wrapper can still render when the original tool input is recoverable by the same provider-safe chart parser (for example, a single-series area chart with omitted `series`, a Cartesian chart with omitted `xAxisLabel` or irrelevant variant-only fields, a radial chart with omitted `label`, or a six-series stacked area chart rejected by the previous five-series limit). New Mastra validation-error envelopes are thrown after tool execution instead of being returned as successful output, so newly persisted failed calls should use an error state rather than `output-available` with `{ error: true }`.

## Usage matrix

- `line`: precise time trend.
- `area`: time trend with volume emphasis.
- `stackedArea`: composition changing over time.
- `bar`: ranking or point comparison.
- `stackedBar`: discrete composition by period.
- `donut`: selected-period composition.
- `radial`: progress against budget, limit, or goal.

## Guardrails

- `get_user_data` remains the only data-reading tool.
- The agent should call `build_chart` only after data is already available and a chart improves the answer.
- Explanatory text should live in the assistant message before or alongside the chart, not inside the chart payload/card.
- Generate at most one chart per response.
- After the first successful `build_chart` result in a turn, the chat route disables `build_chart` for the remaining model steps so the model can only finish with text or other non-chart tools.
- After two `build_chart` validation/tool failures in the same turn, the chat route also disables `build_chart` for the remaining model steps so the response can recover in text instead of looping on invalid payloads.
- If data is weak, ambiguous, incomplete, or not useful as a visualization, answer in text only.
- Use horizontal bar orientation for rankings or category labels that are easier to read on the vertical axis; use the default vertical orientation for traditional column charts.
- The frontend renders at most one chart per `tool-build_chart` output because the output schema is a single chart object, not an array.
- In the user drawer, if a user turn contains multiple persisted `tool-build_chart` parts and at least one valid chart payload, the transcript defensively renders only the first valid chart card and suppresses the other chart-tool parts for that turn.
- The admin persistent timeline intentionally renders every persisted `tool-build_chart` call for audit/debug, so it may show multiple chart tool cards and chart artifacts if retries or duplicate calls were stored despite the agent/backend guardrail.
- Local UI state such as the selected period, hidden series, or hidden donut slices is never persisted.

## Rendering

`src/components/teller-agent-chart-card.tsx` validates persisted tool output client-side before rendering. Chart artifact rendering is separate from the tool-card rendering used for progress/debug display. In user chat (`transient_user_sequence`), pending/running `tool-build_chart` parts show a temporary tool card; when the completed output is valid, that tool card is replaced immediately by the polished chart card so the chart feels like the direct result of the tool, while other completed generic tool cards still follow the delayed transient removal sequence. If a user turn has one or more valid chart payloads, only the first valid `build_chart` artifact is rendered for that turn and other `tool-build_chart` parts in the same turn, including failed or retry cards, are hidden. If the turn has no valid chart payload, pending, invalid, failed, or legacy dynamic-row chart tool parts still fall back to the generic tool renderer for the current transcript display mode. Legacy persisted semantic-error outputs such as `{ error: true }` are displayed with the error badge instead of the completed badge. In admin conversation review (`persistent_timeline`), every completed valid `tool-build_chart` part renders both the full expandable tool card and its chart artifact so redacted input/output summaries and retry behavior remain available for audit/debug review. Display text in the payload is normalized by decoding literal `\\uXXXX` Unicode escape sequences before rendering labels/titles, so provider-escaped Portuguese accents render as normal text.

Cartesian charts keep the existing period selector and series visibility toggles. The period selector is rendered only when the chart payload includes multiple `periods`; it switches between those preloaded datasets exactly as provided by the agent. The frontend does not generate local range chips from row count, so a single-period chart with 6, 12, or more rows renders without a period selector unless the agent explicitly sends multiple periods. `line` uses Recharts `LineChart`; `bar` and `stackedBar` use `BarChart`; `area` and `stackedArea` use `AreaChart`. `stackedBar` and `stackedArea` use `stackId="total"`. Horizontal bar charts are rendered with Recharts `layout="vertical"`, numeric values on the X axis, and the internal `__x` category key on the Y axis, with rendered height capped at 640 px.

Before handing cartesian data to Recharts, the frontend adapts each fixed row into an internal rendering row: `{ "__x": row.x, [seriesKey]: value }`. The internal `__x` key is reserved for the axis and cannot be used as a series or value key. `xAxisLabel` is metadata for the semantic payload contract; it is not currently rendered as a visible axis label.

Donut charts render with Recharts `PieChart`/`Pie` and an inner radius. Slice visibility toggles are local, and the center metric is calculated from the visible slices in the selected period: `total` sums visible slices, `largestSlice` shows the largest visible slice, and `none` hides the center metric.

Radial charts render with Recharts `RadialBarChart`/`RadialBar`. The frontend calculates `value / maxValue`, caps the visual arc at 100%, shows the real percentage in the center including overflow such as `118%`, and shows formatted `value` versus formatted `maxValue` below the percentage. Radial charts intentionally have no visibility toggles because the contract supports one primary metric only.

Period switching, series visibility, and slice visibility are local-only interactions over the preloaded payload. They do not call `sendMessage`, `fetch`, or any backend route. When a rehydrated message swaps in a different payload for the same card instance, the component realigns local selected-period and visibility state to the new payload.

## Observability

No Sentry or PostHog events are added for chart rendering in V2. Expected chart validation failures are model/tool contract errors and should not be captured in Sentry. Validation error causes are sanitized to code/message metadata rather than raw Zod issue payloads. The tool logs only privacy-safe summaries:

- success: chart type, `datasetCount` (the number of preloaded `periods` datasets), deprecated compatibility `periodCount`, series count for cartesian charts, cartesian `maxDataPointCount`/`totalDataPointCount`, and max slice count for donut charts;
- validation failure: chart type when present, `datasetCount`, deprecated compatibility `periodCount`, series/slice/data-point counts when safely derivable, and a failure code.

It must not log raw labels, data rows, SQL, prompts, transaction names, internal IDs, or sensitive financial values.
