import type { Meta, StoryObj } from "@storybook/nextjs";

function UIFoundationsOverview() {
  return (
    <div className="p-6">
      <h2 className="text-xl font-semibold">UI Foundations</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Base visual do design system (cores, tipografia, espaçamento e tokens).
      </p>
    </div>
  );
}

const meta = {
  title: "Foundations/Overview",
  id: "foundations",
  component: UIFoundationsOverview,
  parameters: {
    layout: "padded",
  },
} satisfies Meta<typeof UIFoundationsOverview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Overview: Story = {};
