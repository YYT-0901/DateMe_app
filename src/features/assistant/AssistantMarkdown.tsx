import { useEffect, useRef, useState, type ReactElement } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

export function AssistantMarkdown({
  content,
  streaming,
}: {
  content: string
  streaming?: boolean
}): ReactElement {
  const [displayed, setDisplayed] = useState(() => (streaming ? '' : content))
  const target = useRef(content)
  const prefix = content.startsWith(displayed) ? displayed : ''
  const typing = prefix.length < content.length

  useEffect(() => {
    target.current = content
  }, [content])

  useEffect(() => {
    if (!typing) return
    const timer = window.setInterval(() => {
      setDisplayed((previous) => {
        const start = target.current.startsWith(previous) ? previous : ''
        const remaining = Array.from(target.current.slice(start.length))
        const count = Math.max(1, Math.ceil(remaining.length / 24))
        return start + remaining.slice(0, count).join('')
      })
    }, 16)
    return () => window.clearInterval(timer)
  }, [typing])

  return (
    <div className="sprite-markdown" data-typing={streaming || typing || undefined}>
      <Markdown remarkPlugins={[remarkGfm]} skipHtml disallowedElements={['img']}>
        {typing ? prefix : content}
      </Markdown>
      {(streaming || typing) && <span className="sprite-cursor" aria-hidden="true" />}
    </div>
  )
}
