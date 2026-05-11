import type { ToolUIPart, UIMessage } from "ai";

function getMessageText(message: UIMessage) {
  const maybeMessage = message as UIMessage & {
    content?: unknown;
    parts?: Array<{ type?: string; text?: unknown }>;
  };

  if (typeof maybeMessage.content === "string") {
    return maybeMessage.content;
  }

  return (
    maybeMessage.parts
      ?.flatMap(part =>
        part.type === "text" && typeof part.text === "string" ? [part.text] : []
      )
      .join(" ") ?? ""
  );
}

function getLatestUserMessage(messages: UIMessage[]) {
  return [...messages].reverse().find(message => message.role === "user");
}

export function canApplyPersistedStreamMessages(
  currentMessages: UIMessage[],
  persistedMessages: UIMessage[]
) {
  const latestUserMessage = getLatestUserMessage(currentMessages);
  const latestUserId = latestUserMessage?.id;
  const latestUserText = latestUserMessage
    ? getMessageText(latestUserMessage).trim()
    : "";

  if (!latestUserText) {
    return false;
  }

  const persistedUserMessageIndex = latestUserId
    ? persistedMessages.findIndex(
        message => message.role === "user" && message.id === latestUserId
      )
    : persistedMessages.findLastIndex(
        message =>
          message.role === "user" &&
          getMessageText(message).trim() === latestUserText
      );

  if (persistedUserMessageIndex === -1) {
    return false;
  }

  let hasFinalAssistantText = false;
  let hasActiveToolPart = false;

  for (const message of persistedMessages.slice(
    persistedUserMessageIndex + 1
  )) {
    if (message.role !== "assistant") {
      continue;
    }

    for (const part of message.parts ?? []) {
      if (part.type === "text") {
        hasFinalAssistantText =
          hasFinalAssistantText ||
          (typeof part.text === "string" && part.text.trim().length > 0);
        continue;
      }

      if (!part.type?.startsWith("tool-")) {
        continue;
      }

      const toolPart = part as ToolUIPart;
      const isTerminalToolPart =
        toolPart.state === "output-available" ||
        toolPart.state === "output-error" ||
        toolPart.output !== undefined ||
        Boolean(toolPart.errorText);

      if (!isTerminalToolPart) {
        hasActiveToolPart = true;
      }
    }
  }

  return hasFinalAssistantText && !hasActiveToolPart;
}
