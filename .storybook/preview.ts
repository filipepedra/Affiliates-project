import type { Preview } from "@storybook/nextjs";
import { withThemeByClassName } from "@storybook/addon-themes";
import "@/app/globals.css";
import { Agentation } from "agentation";
import { createElement, Fragment } from "react";

const preview: Preview = {
  decorators: [
    withThemeByClassName({
      defaultTheme: "light",
      themes: {
        light: "",
        dark: "dark",
      },
    }),
    Story =>
      createElement(
        Fragment,
        null,
        createElement(Story),
        process.env.NODE_ENV === "development"
          ? createElement(Agentation)
          : null
      ),
  ],
  initialGlobals: {
    viewport: { value: "mobileDefault" },
  },
  parameters: {
    layout: "fullscreen",
    options: {
      storySort: {
        order: ["Foundations", "Components", "Features", "Screens", "Example"],
      },
    },
    nextjs: {
      appDirectory: true,
      image: {
        unoptimized: true,
      },
    },
    controls: {
      expanded: true,
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
    actions: {
      argTypesRegex: "^on[A-Z].*",
    },
    backgrounds: {
      options: {
        app: { name: "App Gray", value: "#f3f4f6" },
        light: { name: "Light", value: "#ffffff" },
        dark: { name: "Dark", value: "#111827" },
      },
    },
    docs: {
      toc: true,
    },
    viewport: {
      options: {
        mobileMin: {
          name: "Mobile Min",
          styles: { width: "360px", height: "640px" },
          type: "mobile",
        },
        mobileDefault: {
          name: "Mobile Default",
          styles: { width: "393px", height: "852px" },
          type: "mobile",
        },
        mobileLarge: {
          name: "Mobile Large",
          styles: { width: "430px", height: "932px" },
          type: "mobile",
        },
        tablet: {
          name: "Tablet",
          styles: { width: "768px", height: "1024px" },
          type: "tablet",
        },
        desktopBase: {
          name: "Desktop Min",
          styles: { width: "1024px", height: "768px" },
          type: "desktop",
        },
        desktop: {
          name: "Desktop Default",
          styles: { width: "1440px", height: "900px" },
          type: "desktop",
        },
      },
    },
  },
};

export default preview;
