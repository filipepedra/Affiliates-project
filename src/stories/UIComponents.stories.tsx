import type { Meta, StoryObj } from "@storybook/nextjs";

function UIComponentsOverview() {
  return (
    <div className="p-6">
      <h2 className="text-xl font-semibold">UI Components</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Componentes reutilizáveis do design system.
      </p>
    </div>
  );
}

const meta = {
  title: "Components/Overview",
  id: "components",
  component: UIComponentsOverview,
  parameters: {
    layout: "padded",
  },
} satisfies Meta<typeof UIComponentsOverview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Overview: Story = {};
