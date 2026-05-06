import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { getCapabilities, Image, setCapabilities } from "@mariozechner/pi-tui";
import {
  getCapabilities as getProjectCapabilities,
  Image as ProjectImage,
  setCapabilities as setProjectCapabilities,
} from "../../npm/node_modules/@mariozechner/pi-tui/dist/index.js";

const FORCED_CAPABILITIES = {
  images: "kitty" as const,
  trueColor: true,
  hyperlinks: true,
};

const FORCE_KITTY_PATCH_VERSION = 1;

function makeEnvironmentDetectAsKittyCapable() {
  // cmux can expose tmux/screen-like env vars even when the underlying terminal
  // supports the Kitty graphics protocol. Keep this scoped to the pi process.
  delete process.env.TMUX;

  const term = (process.env.TERM ?? "").toLowerCase();
  if (term.startsWith("tmux") || term.startsWith("screen")) {
    process.env.TERM = "xterm-ghostty";
  }

  process.env.TERM_PROGRAM = process.env.TERM_PROGRAM || "ghostty";
  process.env.KITTY_WINDOW_ID = process.env.KITTY_WINDOW_ID || "cmux";
}

function forceKittyImageCapabilities() {
  makeEnvironmentDetectAsKittyCapable();

  // pi-markdown-preview may resolve @mariozechner/pi-tui from the project-local
  // package install while pi itself uses its bundled instance. Force both.
  setCapabilities(FORCED_CAPABILITIES);
  setProjectCapabilities(FORCED_CAPABILITIES);
}

function patchImagePrototypeToForceImages<
  T extends { render(width: number): string[]; invalidate(): void },
>(ImageClass: { prototype: T }) {
  const imagePrototype = ImageClass.prototype as T & {
    __forceKittyImagesPatchVersion?: number;
    __forceKittyImagesOriginalRender?: T["render"];
  };

  if (
    imagePrototype.__forceKittyImagesPatchVersion === FORCE_KITTY_PATCH_VERSION
  ) {
    return;
  }

  const originalRender =
    imagePrototype.__forceKittyImagesOriginalRender ?? imagePrototype.render;
  imagePrototype.__forceKittyImagesOriginalRender = originalRender;

  imagePrototype.render = function patchedImageRender(this: T, width: number) {
    forceKittyImageCapabilities();
    this.invalidate();
    return originalRender.call(this, width);
  } as T["render"];

  imagePrototype.__forceKittyImagesPatchVersion = FORCE_KITTY_PATCH_VERSION;
}

function patchImageRenderingToForceKitty() {
  patchImagePrototypeToForceImages(Image);
  patchImagePrototypeToForceImages(ProjectImage);
}

export default function forceKittyImagesExtension(pi: ExtensionAPI) {
  forceKittyImageCapabilities();
  patchImageRenderingToForceKitty();

  pi.on("session_start", async () => {
    forceKittyImageCapabilities();
  });

  pi.on("resources_discover", async () => {
    forceKittyImageCapabilities();
  });

  pi.registerCommand("force-kitty-images", {
    description: "Force Kitty/Ghostty image capabilities for terminal previews",
    handler: async (_args, ctx) => {
      forceKittyImageCapabilities();
      ctx.ui.notify(
        `Image capabilities forced: ${JSON.stringify({
          capabilities: getCapabilities(),
          projectCapabilities: getProjectCapabilities(),
        })}`,
        "info"
      );
    },
  });
}
