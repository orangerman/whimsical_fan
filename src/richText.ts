import DOMPurify from 'dompurify'
import { lineHeight } from './model.ts'
import type { Item, Style } from './types.ts'

export const clean = (html: string) =>
  DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'b',
      'i',
      'u',
      's',
      'strike',
      'strong',
      'em',
      'div',
      'p',
      'ul',
      'ol',
      'li',
      'br',
      'code',
      'a',
      'font',
      'sub',
      'sup',
      'pre',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'blockquote',
    ],
    ALLOWED_ATTR: ['href', 'color'],
  })
export const font = (i: Style) => ({
  color: i.color,
  fontSize: i.fontSize,
  fontWeight: i.bold ? 700 : 500,
  fontStyle: i.italic ? 'italic' : 'normal',
  textAlign: i.align,
  textDecoration: [i.strike ? 'line-through' : '', i.underline ? 'underline' : ''].join(' '),
  lineHeight,
})

// Measure new or decoded items together, outside the canvas zoom transform.
export async function fitTextHeights(items: Item[]) {
  if (!items.length) return
  const holder = document.createElement('div')
  holder.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden'
  const boxes = items.map(item => {
    const body = document.createElement('div')
    body.className = 'body text'
    Object.assign(body.style, {
      ...font(item),
      position: 'static',
      width: item.w + 'px',
      fontSize: item.fontSize + 'px',
    })
    const content = document.createElement(item.html ? 'div' : 'span')
    if (item.html) content.innerHTML = clean(item.html)
    else content.textContent = item.text
    body.append(content)
    holder.append(body)
    return body
  })
  document.body.append(holder)
  try {
    // The first heading can trigger a font load that changes line wrapping.
    await document.fonts.ready
    items.forEach((item, index) => {
      item.h = Math.max(item.h, boxes[index].scrollHeight)
    })
  } finally {
    holder.remove()
  }
}
