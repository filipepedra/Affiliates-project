import { Inngest } from "inngest";

export const inngest = new Inngest({
  id: "open-bank-v0",
  name: "Open Bank",
  eventKey: process.env.INNGEST_EVENT_KEY,
});
