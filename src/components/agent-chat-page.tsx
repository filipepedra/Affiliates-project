"use client";

import "@/app/globals.css";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, ToolUIPart } from "ai";
import { useEffect, useState } from "react";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import {
  Message,
  MessageContent,
  MessageResponse,
} from "@/components/ai-elements/message";
import {
  PromptInput,
  PromptInputBody,
  PromptInputTextarea,
} from "@/components/ai-elements/prompt-input";
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "@/components/ai-elements/tool";

type AgentChatPageProps = {
  api: string;
  layout?: "page" | "drawer";
  placeholder?: string;
};

export function AgentChatPage({
  api,
  layout = "page",
  placeholder = "Type your message...",
}: AgentChatPageProps) {
  const [input, setInput] = useState("");

  const { messages, setMessages, sendMessage, status } = useChat({
    transport: new DefaultChatTransport({ api }),
  });

  useEffect(() => {
    const fetchMessages = async () => {
      const response = await fetch(api);
      if (!response.ok) {
        setMessages([]);
        return;
      }

      const data = await response.json();
      setMessages([...data]);
    };

    void fetchMessages();
  }, [api, setMessages]);

  const handleSubmit = async () => {
    if (!input.trim()) {
      return;
    }

    sendMessage({ text: input });
    setInput("");
  };

  const isDrawerLayout = layout === "drawer";

  return (
    <div
      className={`relative flex size-full w-full flex-col ${
        isDrawerLayout ? "min-h-0 p-0 md:p-6" : "h-screen p-6"
      }`}
      data-layout={layout}
    >
      <div
        className={`flex h-full flex-col ${
          isDrawerLayout ? "md:mx-auto md:w-full md:max-w-[40rem]" : ""
        }`}
      >
        <Conversation className="h-full">
          <ConversationContent>
            {messages.map(message => (
              <div key={message.id}>
                {message.parts?.map((part, index) => {
                  if (part.type === "text") {
                    return (
                      <Message key={`${message.id}-${index}`} from={message.role}>
                        <MessageContent>
                          <MessageResponse>{part.text}</MessageResponse>
                        </MessageContent>
                      </Message>
                    );
                  }

                  if (part.type?.startsWith("tool-")) {
                    return (
                      <Tool key={`${message.id}-${index}`}>
                        <ToolHeader
                          type={(part as ToolUIPart).type}
                          state={
                            (part as ToolUIPart).state || "output-available"
                          }
                          className="cursor-pointer"
                        />
                        <ToolContent>
                          <ToolInput input={(part as ToolUIPart).input || {}} />
                          <ToolOutput
                            output={(part as ToolUIPart).output}
                            errorText={(part as ToolUIPart).errorText}
                          />
                        </ToolContent>
                      </Tool>
                    );
                  }

                  return null;
                })}
              </div>
            ))}
            <ConversationScrollButton />
          </ConversationContent>
        </Conversation>

        <PromptInput
          onSubmit={handleSubmit}
          className={isDrawerLayout ? "mt-6" : "mt-20"}
        >
          <PromptInputBody>
            <PromptInputTextarea
              onChange={event => setInput(event.target.value)}
              className="md:leading-10"
              value={input}
              placeholder={placeholder}
              disabled={status !== "ready"}
            />
          </PromptInputBody>
        </PromptInput>
      </div>
    </div>
  );
}
