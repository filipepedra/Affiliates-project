#!/usr/bin/env node
import { startStaticHost, defaultPublicDir } from "./httpHost.js";
import { WsBridge } from "./wsBridge.js";

const PREFERRED_PORT = Number(process.env.TLDRAW_PI_PORT ?? 3030);

async function main() {
  const { server: http, port } = await startStaticHost({
    publicDir: defaultPublicDir(),
    preferredPort: PREFERRED_PORT,
  });
  const bridge = new WsBridge(http);

  process.stderr.write(`[tldraw-pi-canvas] canvas: http://localhost:${port}\n`);

  const shutdown = () => {
    bridge.close();
    http.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  process.stderr.write(`[tldraw-pi-canvas] fatal: ${err?.stack ?? err}\n`);
  process.exit(1);
});
