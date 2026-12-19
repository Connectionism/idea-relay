import { useState } from 'react'
import { Link2 } from 'lucide-react'

export function LinkButton({
  ideaId,
  workId,
  toast,
}: {
  ideaId: number
  workId?: number
  toast: (msg: string) => void
}) {
  const [manual, show] = useState(false)
  const url = location.origin + location.pathname + '#/idea/' + ideaId + (workId ? '/' + workId : '')
  const label = workId ? '成果链接' : '创意链接'
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      show(false)
      toast(
        label +
          '已复制' +
          (location.hostname === '127.0.0.1' || location.hostname === 'localhost'
            ? '，此地址仅限本机使用'
            : ''),
      )
    } catch {
      show(true)
    }
  }
  return (
    <>
      <button type="button" className="wf-link" onClick={copy}>
        <Link2 size={15} />
        复制{label}
      </button>
      {manual && (
        <input
          aria-label={label}
          readOnly
          value={url}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onClick={(e) => e.currentTarget.select()}
        />
      )}
    </>
  )
}
