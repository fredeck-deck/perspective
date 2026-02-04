"use client";

/**
 * LoopChat Component
 * 
 * Chat interface for the Loop compiler using two-stage AI handler.
 * Chat is NOT the source of truth - Loop state is.
 * This component compiles natural language to Loop mutations.
 */

import { useState, useRef, useEffect } from "react";
import { Loop } from "@/types/loop";
import { 
  handleChatMessage, 
  buildStepsFromParsed,
  ParsedWorkflow,
  formatSystemsList 
} from "@/chat/two-stage-handler";

interface Message {
  role: "user" | "assistant";
  content: string;
  options?: string[];
  parsed?: ParsedWorkflow;
}

export function LoopChat({ 
  loop, 
  onLoopUpdate 
}: { 
  loop: Loop; 
  onLoopUpdate: (loop: Loop) => void;
}) {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [lastParsed, setLastParsed] = useState<ParsedWorkflow | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSend = async (messageText?: string) => {
    const userMsg = messageText || input;
    if (!userMsg.trim()) return;

    setInput("");
    setMessages(prev => [...prev, { role: "user", content: userMsg }]);
    setLoading(true);

    try {
      const result = await handleChatMessage(loop, userMsg);

      // Store parsed structure for later use
      if (result.parsed) {
        setLastParsed(result.parsed);
      }

      setMessages(prev => [...prev, { 
        role: "assistant", 
        content: result.response,
        options: result.options,
        parsed: result.parsed
      }]);

      if (result.updatedLoop) {
        onLoopUpdate(result.updatedLoop);
      }
    } catch {
      setMessages(prev => [...prev, { 
        role: "assistant", 
        content: "Something went wrong. Please try again." 
      }]);
    } finally {
      setLoading(false);
    }
  };

  const handleOptionClick = async (option: string) => {
    // Handle special options that trigger mutations
    if (option === "Yes, add all steps" || option === "Yes, add the steps") {
      if (lastParsed && lastParsed.steps.length > 0) {
        setLoading(true);
        setMessages(prev => [...prev, { role: "user", content: option }]);

        try {
          const { loop: updatedLoop, added } = await buildStepsFromParsed(loop, lastParsed);
          onLoopUpdate(updatedLoop);
          
          setMessages(prev => [...prev, {
            role: "assistant",
            content: `✓ Added ${added.length} steps:\n\n${added.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n\nYour Loop now has ${updatedLoop.steps.length} steps across ${formatSystemsList(lastParsed.systems)}.`
          }]);
        } catch {
          setMessages(prev => [...prev, {
            role: "assistant",
            content: "Failed to add steps. Please try again."
          }]);
        } finally {
          setLoading(false);
        }
        return;
      }
    }

    // For other options, just send as a regular message
    handleSend(option);
  };

  return (
    <div className="flex flex-col h-full bg-[#0a0a0b]">
      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && (
          <div className="text-center py-12">
            <div className="w-12 h-12 mx-auto mb-4 rounded-xl bg-zinc-800 flex items-center justify-center">
              <svg className="w-6 h-6 text-zinc-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
            </div>
            <p className="text-zinc-400 text-sm mb-1">Describe your workflow</p>
            <p className="text-zinc-600 text-xs">Mention at least 2 systems (e.g., Greenhouse + Notion)</p>
          </div>
        )}
        
        {messages.map((msg, i) => (
          <div key={i}>
            {/* Message bubble */}
            <div 
              className={`${
                msg.role === "user" 
                  ? "ml-auto bg-white text-black" 
                  : "mr-auto bg-zinc-800 text-white"
              } max-w-[85%] rounded-2xl px-4 py-3`}
            >
              <div className="whitespace-pre-wrap text-sm leading-relaxed">
                {msg.content}
              </div>
              
              {/* Systems detected badge */}
              {msg.parsed && msg.parsed.systems.length > 0 && (
                <div className="mt-3 pt-3 border-t border-white/10">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] text-zinc-500 uppercase tracking-wider">Systems:</span>
                    {msg.parsed.systems.map((sys, j) => (
                      <span 
                        key={j}
                        className="px-2 py-0.5 bg-zinc-700 rounded text-[10px] text-zinc-300"
                      >
                        {sys}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
            
            {/* Options buttons */}
            {msg.options && msg.options.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-3 max-w-[85%]">
                {msg.options.map((option, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleOptionClick(option)}
                    disabled={loading}
                    className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 border border-zinc-700 rounded-xl text-xs text-white transition-colors text-left"
                  >
                    {option}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
        
        {/* Loading */}
        {loading && (
          <div className="mr-auto bg-zinc-800 rounded-2xl px-4 py-3 max-w-[85%]">
            <div className="flex items-center gap-2">
              <div className="flex gap-1">
                <div className="w-2 h-2 bg-zinc-500 rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
                <div className="w-2 h-2 bg-zinc-500 rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
                <div className="w-2 h-2 bg-zinc-500 rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
              </div>
              <span className="text-xs text-zinc-500">Thinking...</span>
            </div>
          </div>
        )}
        
        <div ref={messagesEndRef} />
      </div>
      
      {/* Input */}
      <div className="border-t border-zinc-800 p-4">
        <div className="flex gap-2">
          <input 
            value={input} 
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="Describe your workflow..."
            disabled={loading}
            className="flex-1 bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-3 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-zinc-500 disabled:opacity-50"
          />
          <button
            onClick={() => handleSend()}
            disabled={!input.trim() || loading}
            className="px-5 py-3 bg-white hover:bg-zinc-200 disabled:bg-zinc-800 disabled:text-zinc-500 rounded-xl text-sm font-medium text-black transition-colors"
          >
            Send
          </button>
        </div>
        <p className="mt-2 text-[10px] text-zinc-600 text-center">
          Press Enter to send • Loops require 2+ systems
        </p>
      </div>
    </div>
  );
}

export default LoopChat;
