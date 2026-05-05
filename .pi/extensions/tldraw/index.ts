import type { ExtensionAPI, ExtensionContext } from "@mariozechner/pi-coding-agent";
import { StringEnum, Type } from "@mariozechner/pi-ai";
import type { Server as HttpServer } from "node:http";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const TOOL_ROOT = ".pi/extensions/tldraw/canvas/packages/server";
const DEFAULT_PORT = Number(process.env.TLDRAW_PI_PORT ?? 3030);

const colorEnum = StringEnum([
  "black",
  "grey",
  "light-violet",
  "violet",
  "blue",
  "light-blue",
  "yellow",
  "orange",
  "green",
  "light-green",
  "red",
] as const);

const fillEnum = StringEnum(["none", "semi", "solid", "pattern"] as const);
const geoEnum = StringEnum([
  "rectangle",
  "ellipse",
  "triangle",
  "diamond",
  "star",
  "pentagon",
  "hexagon",
  "octagon",
  "rhombus",
  "oval",
  "trapezoid",
  "arrow-right",
  "arrow-left",
  "arrow-up",
  "arrow-down",
  "x-box",
  "check-box",
  "heart",
  "cloud",
] as const);

const pointSchema = Type.Object({
  x: Type.Number(),
  y: Type.Number(),
});

const shapeSchema = Type.Object(
  {
    id: Type.Optional(Type.String()),
    type: StringEnum(["geo", "text", "arrow", "line", "draw", "note"] as const),
    x: Type.Number(),
    y: Type.Number(),
    rotation: Type.Optional(Type.Number()),
    w: Type.Optional(Type.Number({ description: "Required for geo shapes." })),
    h: Type.Optional(Type.Number({ description: "Required for geo shapes." })),
    geo: Type.Optional(geoEnum),
    color: Type.Optional(colorEnum),
    fill: Type.Optional(fillEnum),
    text: Type.Optional(Type.String({ description: "Required for text and note shapes; optional label for geo/arrow." })),
    end: Type.Optional(Type.Object({ x: Type.Number(), y: Type.Number() }, { description: "Required for arrow and line shapes. Absolute canvas point." })),
    points: Type.Optional(Type.Array(pointSchema, { description: "Required for draw shapes. At least two points." })),
  },
  {
    additionalProperties: true,
    description: "A tldraw shape. Required fields depend on type: geo needs w/h; text and note need text; arrow and line need end; draw needs points.",
  },
);

const createShapeParams = Type.Object({
  shapes: Type.Array(shapeSchema, {
    minItems: 1,
    maxItems: 200,
    description: "Shapes to create on the live tldraw canvas.",
  }),
});

const updateShapeParams = Type.Object({
  updates: Type.Array(
    Type.Object({
      id: Type.String({ minLength: 1 }),
      props: Type.Record(Type.String(), Type.Any(), {
        description: "Partial tldraw props to update for this shape.",
      }),
    }),
    { minItems: 1, maxItems: 200 },
  ),
});

const deleteShapeParams = Type.Object({
  ids: Type.Array(Type.String({ minLength: 1 }), { maxItems: 200 }),
});

const emptyParams = Type.Object({}, { additionalProperties: false });

type Runtime = {
  bridge: any;
  http: HttpServer;
  port: number;
  canvasUrl: string;
  tools: {
    createShape: (bridge: any, input: any) => Promise<any>;
    updateShape: (bridge: any, input: any) => Promise<any>;
    deleteShape: (bridge: any, input: any) => Promise<any>;
    getCanvas: (bridge: any) => Promise<any>;
    CreateInput: { parse(input: unknown): any };
    UpdateInput: { parse(input: unknown): any };
    DeleteInput: { parse(input: unknown): any };
  };
};

export default function (pi: ExtensionAPI) {
  let runtimePromise: Promise<Runtime> | undefined;
  let runtime: Runtime | undefined;
  let announcedCanvas = false;

  async function importFromDist(ctx: ExtensionContext, modulePath: string) {
    const absolute = resolve(ctx.cwd, TOOL_ROOT, "dist", modulePath);
    return import(pathToFileURL(absolute).href);
  }

  async function ensureRuntime(ctx: ExtensionContext): Promise<Runtime> {
    if (runtime) return runtime;
    if (runtimePromise) return runtimePromise;

    runtimePromise = (async () => {
      const [{ startStaticHost }, { WsBridge }, tools] = await Promise.all([
        importFromDist(ctx, "httpHost.js"),
        importFromDist(ctx, "wsBridge.js"),
        importFromDist(ctx, "tools/index.js"),
      ]);

      const publicDir = resolve(ctx.cwd, TOOL_ROOT, "public");
      const { server: http, port } = await startStaticHost({
        publicDir,
        preferredPort: DEFAULT_PORT,
      });
      const bridge = new WsBridge(http);
      runtime = {
        bridge,
        http,
        port,
        canvasUrl: `http://localhost:${port}`,
        tools,
      };
      ctx.ui.setStatus("tldraw", `tldraw :${port}`);
      return runtime;
    })().catch((error) => {
      runtimePromise = undefined;
      throw error;
    });

    return runtimePromise;
  }

  async function withRuntime<T>(ctx: ExtensionContext, fn: (runtime: Runtime) => Promise<T>) {
    const rt = await ensureRuntime(ctx);
    if (!announcedCanvas) {
      announcedCanvas = true;
      ctx.ui.notify(`tldraw canvas: ${rt.canvasUrl}`, "info");
    }
    try {
      const result = await fn(rt);
      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
        details: { canvasUrl: rt.canvasUrl, result },
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${message}\n\nOpen ${rt.canvasUrl} in your browser to connect the tldraw canvas.`);
    }
  }

  pi.registerCommand("tldraw", {
    description: "Start the project-local Pi tldraw canvas server and show its URL",
    handler: async (_args, ctx) => {
      const rt = await ensureRuntime(ctx);
      announcedCanvas = true;
      ctx.ui.notify(`Open ${rt.canvasUrl} to use the tldraw canvas.`, "info");
    },
  });

  pi.registerTool({
    name: "create_shape",
    label: "Create tldraw shape",
    description: "Create one or more shapes on the live tldraw canvas. Supports geo, text, arrow, line, draw, and note shapes.",
    promptSnippet: "Create shapes on the live tldraw canvas at http://localhost:3030.",
    promptGuidelines: [
      "Use create_shape when the user asks pi to draw, diagram, sketch, wireframe, mind-map, or flowchart on a live canvas.",
      "Before using create_shape for the first time, tell the user to open the tldraw canvas URL returned by the tool or /tldraw command.",
      "For tldraw arrows, end is an absolute point, not a delta; keep diagrams roughly within 0 ≤ x ≤ 1600 and 0 ≤ y ≤ 900 unless the user asks otherwise.",
    ],
    parameters: createShapeParams,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      return withRuntime(ctx, async (rt) => rt.tools.createShape(rt.bridge, rt.tools.CreateInput.parse(params)));
    },
  });

  pi.registerTool({
    name: "update_shape",
    label: "Update tldraw shape",
    description: "Update existing tldraw shapes by id. Call get_canvas first to discover current shape ids.",
    promptSnippet: "Update existing shapes on the live tldraw canvas by id.",
    promptGuidelines: [
      "Use get_canvas before update_shape whenever the user asks to modify or add to an existing tldraw drawing.",
    ],
    parameters: updateShapeParams,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      return withRuntime(ctx, async (rt) => rt.tools.updateShape(rt.bridge, rt.tools.UpdateInput.parse(params)));
    },
  });

  pi.registerTool({
    name: "delete_shape",
    label: "Delete tldraw shape",
    description: "Delete existing tldraw shapes by id. Call get_canvas first to discover current shape ids.",
    promptSnippet: "Delete shapes from the live tldraw canvas by id.",
    promptGuidelines: [
      "Use get_canvas before delete_shape whenever the user asks to remove part of an existing tldraw drawing.",
    ],
    parameters: deleteShapeParams,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      return withRuntime(ctx, async (rt) => rt.tools.deleteShape(rt.bridge, rt.tools.DeleteInput.parse(params)));
    },
  });

  pi.registerTool({
    name: "get_canvas",
    label: "Get tldraw canvas",
    description: "Return all shapes currently on the live tldraw canvas. Call before edits to know what's there.",
    promptSnippet: "Read current shapes from the live tldraw canvas.",
    parameters: emptyParams,
    async execute(_toolCallId, _params, _signal, _onUpdate, ctx) {
      return withRuntime(ctx, async (rt) => rt.tools.getCanvas(rt.bridge));
    },
  });

  pi.on("session_shutdown", async () => {
    if (!runtime) return;
    runtime.bridge.close();
    await new Promise<void>((resolveClose) => runtime?.http.close(() => resolveClose()));
    runtime = undefined;
    runtimePromise = undefined;
    announcedCanvas = false;
  });
}
