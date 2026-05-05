# tldraw Pi canvas

Project-local tldraw canvas runtime used by the Pi extension in `.pi/extensions/tldraw`.

The Pi extension exposes native tools (`create_shape`, `update_shape`, `delete_shape`, `get_canvas`) and lazily starts this canvas runtime when one of those tools is used.

## Use in Pi

1. Start Pi in this repository, or run `/reload` if Pi is already open.
2. Run `/tldraw` to start the canvas runtime and show the URL.
3. Open the URL, usually `http://localhost:3030`.
4. Ask Pi to draw, diagram, sketch, wireframe, mind-map, or flowchart something.

## Development

```bash
npm install
npm run build
npm test
```

Useful package scripts:

```bash
npm run dev --workspace @tldraw-pi-canvas/server
npm run dev --workspace @tldraw-pi-canvas/web
npm test --workspace @tldraw-pi-canvas/server
```

## Layout

```text
packages/server   Static host, WebSocket bridge, shape validation, tool handlers
packages/web      Vite + React + tldraw browser app (builds into server/public)
```

The server prefers port `3030` and falls back to the next ports if it is busy. Override with `TLDRAW_PI_PORT`.
