import type { ChatMessage } from '../shared/types'

export interface ChatDrawerState {
  open: boolean
  draft: string
  lastSeenCount: number
}

export function renderChatDrawer(
  messages: ChatMessage[],
  myPlayerId: string | null,
  drawer: ChatDrawerState,
  onToggle: () => void,
  onSend: (text: string) => void
): HTMLElement {
  const box = document.createElement('div')
  box.className = 'gh-chat-box'

  if (drawer.open) {
    drawer.lastSeenCount = messages.length
  }
  const unread = Math.max(0, messages.length - drawer.lastSeenCount)

  const toggleBtn = document.createElement('button')
  toggleBtn.type = 'button'
  toggleBtn.className = 'gh-chat-toggle'
  const left = document.createElement('span')
  left.textContent = `房间聊天 (内存临时 · 不落盘)`
  const right = document.createElement('span')
  right.className = unread > 0 ? 'gh-badge warn' : 'gh-badge'
  right.textContent = drawer.open ? '收起' : unread > 0 ? `${unread} 条新消息` : `${messages.length}`
  toggleBtn.append(left, right)
  toggleBtn.addEventListener('click', onToggle)
  box.append(toggleBtn)

  if (!drawer.open) return box

  const list = document.createElement('div')
  list.className = 'gh-chat-messages'
  if (messages.length === 0) {
    const empty = document.createElement('div')
    empty.className = 'gh-muted'
    empty.textContent = '暂无消息，打个招呼吧。'
    list.append(empty)
  } else {
    for (const msg of messages) {
      const line = document.createElement('div')
      line.className = 'gh-chat-line'
      const sender = document.createElement('span')
      sender.className = 'gh-chat-sender'
      sender.textContent = `${msg.senderName}${msg.senderId === myPlayerId ? '(我)' : ''}:`
      line.append(sender, document.createTextNode(msg.text))
      list.append(line)
    }
  }
  box.append(list)

  // Scroll to bottom on next microtask
  queueMicrotask(() => {
    list.scrollTop = list.scrollHeight
  })

  const form = document.createElement('form')
  form.className = 'gh-chat-form'
  const input = document.createElement('input')
  input.dataset.field = 'chat'
  input.className = 'gh-input gh-grow'
  input.type = 'text'
  input.maxLength = 300
  input.placeholder = '发一条临时消息…'
  input.value = drawer.draft
  input.addEventListener('input', () => {
    drawer.draft = input.value
  })

  const sendBtn = document.createElement('button')
  sendBtn.type = 'submit'
  sendBtn.className = 'gh-btn primary sm'
  sendBtn.textContent = '发送'

  form.addEventListener('submit', (e) => {
    e.preventDefault()
    const text = drawer.draft.trim()
    if (!text) return
    drawer.draft = ''
    input.value = ''
    onSend(text)
  })

  form.append(input, sendBtn)
  box.append(form)
  return box
}
