import { readAsset } from './store.js'

function node(tag, className, text) {
  const el = document.createElement(tag)
  el.className = className
  if (text !== undefined) el.textContent = text
  return el
}

function action(text, title, handler) {
  const button = node('button', '', text)
  button.type = 'button'
  button.title = title
  button.setAttribute('aria-label', title)
  button.onclick = handler
  return button
}

export function scanPanel(doc, start, end, label, remember, onPage) {
  const first = Math.max(1, Math.trunc(start) || 1)
  const last = Math.max(first, Math.min(doc.pages, Math.trunc(end) || doc.pages))
  const clamp = n => Math.max(first, Math.min(last, Math.trunc(n) || first))
  let page = clamp(remember)
  let continuous = false
  let zoom = 100
  let closed = false
  let frame = 0
  let fetching = 0
  let seek = true
  let lastWidth = 0
  const loaded = new Map()
  const ratios = new Map()
  const panel = node('section', 'panel readpanel scan-reader')
  const header = node('div', 'panelhead')
  const heading = node('b', 'scan-label', label)
  const view = node('div', 'scroll')
  const track = node('div', 'scan-track')
  panel.setAttribute('aria-label', label)
  view.tabIndex = 0
  view.setAttribute('role', 'region')
  view.setAttribute('aria-label', doc.name)
  view.append(track)
  panel.append(header, view)

  const back = action('‹', '上一页', () => goToPage(page - 1))
  const next = action('›', '下一页', () => goToPage(page + 1))
  const picker = node('label', 'scan-picker')
  const count = node('span', 'scan-count')
  count.setAttribute('aria-hidden', 'true')
  const jump = node('select', 'field')
  jump.setAttribute('aria-label', '跳转到原文件页码')
  for (let i = first; i <= last; i++) jump.add(new Option('第 ' + i + ' 页', i))
  jump.onchange = () => goToPage(jump.value)
  picker.append(count, jump)
  const minus = action('−', '缩小', () => resize(zoom - 25))
  const scale = action('100%', '恢复适合宽度', () => resize(100))
  scale.className = 'scan-scale'
  const plus = action('+', '放大', () => resize(zoom + 25))
  const mode = action('连续', '连续阅读', () => {
    continuous = !continuous
    mode.textContent = continuous ? '单页' : '连续'
    mode.title = mode.textContent + '阅读'
    mode.setAttribute('aria-label', mode.title)
    render()
  })
  mode.className = 'scan-mode'
  mode.hidden = first === last
  const fold = action('收起', '收起预览', () => {
    const collapsed = panel.classList.toggle('collapsed')
    fold.textContent = collapsed ? '展开' : '收起'
    fold.title = fold.textContent + '预览'
    fold.setAttribute('aria-label', fold.title)
    fold.setAttribute('aria-expanded', String(!collapsed))
    if (!collapsed) schedule()
  })
  fold.setAttribute('aria-expanded', 'true')
  fold.className = 'mobileonly scan-fold'
  const controls = node('div', 'scan-controls')
  controls.append(back, picker, next, minus, scale, plus, mode)
  header.append(heading, controls, fold)

  function updateNumber(n) {
    const changed = page !== n
    page = n
    back.disabled = page === first
    next.disabled = page === last
    jump.value = String(page)
    count.textContent = page + ' / ' + last
    picker.title = '原文件第 ' + first + ' 至 ' + last + ' 页'
    if (changed) onPage?.(page)
  }

  function goToPage(n) {
    if (closed) return
    updateNumber(clamp(n))
    if (!continuous) render()
    else {
      seek = true
      schedule()
    }
  }

  // Keep the same point on the current page visible while changing magnification.
  function resize(value) {
    const anchor = card(page)
    const fraction = (view.scrollTop - anchor.offsetTop) / (anchor.offsetHeight || 1)
    const center = (view.scrollLeft + view.clientWidth / 2) / (track.offsetWidth || 1)
    zoom = Math.max(75, Math.min(325, value))
    minus.disabled = zoom === 75
    plus.disabled = zoom === 325
    scale.textContent = zoom + '%'
    track.style.width = scale.textContent
    view.scrollLeft = center * track.offsetWidth - view.clientWidth / 2
    view.scrollTop = anchor.offsetTop + fraction * anchor.offsetHeight
    schedule()
  }

  function card(n) {
    return track.children[continuous ? n - first : 0]
  }

  function render() {
    for (const n of loaded.keys()) if (n !== page) release(n)
    const cards = document.createDocumentFragment()
    for (let n = continuous ? first : page; n <= (continuous ? last : page); n++) {
      const box = loaded.get(n)?.box || node('div', 'scan-sheet')
      if (ratios.has(n)) box.style.aspectRatio = ratios.get(n)
      cards.append(box)
    }
    track.replaceChildren(cards)
    seek = true
    schedule()
  }

  function release(n) {
    const item = loaded.get(n)
    if (!item) return
    loaded.delete(n)
    if (item.url) {
      URL.revokeObjectURL(item.url)
      item.url = null
    }
    item.box.replaceChildren()
  }

  async function load(n) {
    const box = card(n)
    const item = { box }
    loaded.set(n, item)
    box.replaceChildren(node('span', 'scan-status muted', '正在加载第 ' + n + ' 页…'))
    fetching++
    try {
      const data = await readAsset(doc.pageBase + '/p' + String(n).padStart(3, '0') + '.webp')
      if (loaded.get(n) !== item) return
      const img = node('img', 'scan')
      img.alt = doc.name + ' 第 ' + n + ' 页'
      item.url = URL.createObjectURL(data)
      img.src = item.url
      await img.decode()
      if (loaded.get(n) !== item) return
      // Scans can mix portrait and landscape pages. Preserve the scroll anchor
      // when a preceding placeholder is replaced by its exact dimensions.
      const anchor = card(page)
      const y = anchor.offsetTop
      const ratio = String(img.naturalWidth / img.naturalHeight)
      ratios.set(n, ratio)
      box.style.aspectRatio = ratio
      box.replaceChildren(img)
      if (n < page) view.scrollTop += anchor.offsetTop - y
    } catch {
      if (loaded.get(n) !== item) return
      const retry = action('重新加载', '重新加载第 ' + n + ' 页', () => {
        release(n)
        schedule()
      })
      const status = node('div', 'scan-status', '第 ' + n + ' 页加载失败 ')
      status.setAttribute('role', 'alert')
      status.append(retry)
      box.replaceChildren(status)
    } finally {
      if (item.url) {
        URL.revokeObjectURL(item.url)
        item.url = null
      }
      fetching--
      schedule()
    }
  }

  // Binary search over empty placeholders avoids decoding an entire book.
  function pageAt(y) {
    let lo = first
    let hi = last
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2)
      if (card(mid).offsetTop <= y) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  function refresh() {
    frame = 0
    if (closed || !view.clientHeight || !view.clientWidth) return
    // Rotation changes the height of every previous page in continuous mode.
    if (lastWidth && lastWidth !== view.clientWidth) seek = true
    lastWidth = view.clientWidth
    const extra = continuous ? Math.max(0, view.clientHeight - card(last).offsetHeight) : 0
    track.style.paddingBottom = extra + 'px'
    if (seek) {
      view.scrollTop = card(page).offsetTop
      view.scrollLeft = 0
      seek = false
    }
    let from = page
    let to = page
    if (continuous) {
      from = pageAt(view.scrollTop)
      to = pageAt(view.scrollTop + view.clientHeight - 1)
      updateNumber(pageAt(view.scrollTop + Math.min(64, view.clientHeight / 5)))
    }
    for (const n of loaded.keys()) if (n < from - 1 || n > to + 1) release(n)
    for (let n = from; n <= to && fetching < 3; n++) if (!loaded.has(n)) load(n)
  }

  function schedule() {
    if (!closed && !frame) frame = requestAnimationFrame(refresh)
  }

  const observer = new ResizeObserver(schedule)
  observer.observe(view)
  view.addEventListener('scroll', schedule, { passive: true })
  panel.goToPage = goToPage
  panel.currentPage = () => page
  panel.destroy = () => {
    if (closed) return
    closed = true
    observer.disconnect()
    cancelAnimationFrame(frame)
    view.removeEventListener('scroll', schedule)
    for (const n of loaded.keys()) release(n)
    panel.replaceChildren()
  }
  updateNumber(page)
  render()
  onPage?.(page)
  return panel
}
