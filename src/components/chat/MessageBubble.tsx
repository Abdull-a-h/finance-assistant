'use client'

import type { Message } from 'ai'

interface Props { message: Message }

type ContentPart = { type: string; text?: string }

export function MessageBubble({ message }: Props) {
  const isUser = message.role === 'user'

  let textContent = ''
  if (typeof message.content === 'string') {
    textContent = message.content
  } else if (Array.isArray(message.content)) {
    textContent = (message.content as ContentPart[])
      .filter((p) => p.type === 'text')
      .map((p) => p.text ?? '')
      .join(' ')
  }

  // Don't render tool-call/tool-result messages or empty assistant messages
  if (!textContent.trim()) return null

  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[80%] px-4 py-3 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap ${
        isUser
          ? 'bg-blue-600 text-white rounded-br-sm'
          : 'bg-white border border-gray-200 text-gray-800 rounded-bl-sm shadow-sm'
      }`}>
        {textContent}
        {message.toolInvocations && message.toolInvocations.length > 0 && (
          <div className="mt-2 pt-2 border-t border-gray-100 flex flex-wrap gap-1">
            {message.toolInvocations.map((inv, i) => (
              <span key={i} className="inline-flex items-center gap-1 px-2 py-0.5 bg-gray-100 text-gray-500 rounded-full text-xs">
                🔧 {inv.toolName}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
