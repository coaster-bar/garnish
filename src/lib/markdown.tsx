import { Fragment, type ReactNode } from 'react'

/**
 * A deliberately small Markdown subset, rendered to React elements.
 *
 * Menu descriptions are the first user of this, and they set the shape of it:
 * the copy is written by someone outside this codebase — a bar manager today,
 * a brand's marketing team once distributor placements exist — and it lands
 * inside a menu row that still has to stay a menu row. So the grammar is an
 * allowlist of four inline constructs and a hard line break, and nothing else.
 *
 *     **bold**   *italic*   `code`   [text](https://example.com)
 *
 * What's missing is missing on purpose. No headings, lists, blockquotes,
 * tables or images: those are page-level furniture, and a paid description
 * that can grow a heading or drop a banner image into a drink row is a
 * description that can shove the rest of the menu off the screen. No raw HTML
 * either — see below.
 *
 * ## Why not a Markdown library
 *
 * Every real Markdown parser passes raw HTML through by design, which turns
 * "render a description" into "sanitize third-party HTML correctly, forever."
 * That's a live XSS surface aimed at a page that handles payment details, and
 * the moment advertisers supply the copy it's a surface with a motivated
 * author on the other end. This renderer never produces an HTML string and
 * never touches dangerouslySetInnerHTML — it returns React elements, so text
 * is text no matter what's in it. `<script>alert(1)</script>` in a
 * description renders as those literal characters, visibly, on the menu.
 *
 * The one construct that can still carry a payload is the link, and its URL
 * goes through an allowlist rather than a blocklist (see `safeHref`).
 */

// Ordered alternation, matched left to right at each position — `**` has to
// come before `*` or every bold run reads as two empty italics. Named groups
// because positional ones renumber themselves every time an alternative is
// added, which is exactly the kind of edit this file invites.
const INLINE = new RegExp(
  [
    // An escape hatch, so a description can say "5 * 5" or show a literal
    // asterisk without the writer having to know why it vanished.
    String.raw`\\(?<esc>[\\*\[\]\x60])`,
    String.raw`\[(?<text>[^\[\]]+)\]\((?<href>[^()\s]+)\)`,
    String.raw`\*\*(?<strong>[\s\S]+?)\*\*`,
    String.raw`\*(?<em>[\s\S]+?)\*`,
    String.raw`\x60(?<code>[^\x60]+)\x60`,
  ].join('|'),
  'g',
)

// Underscores are not emphasis markers here, unlike in most Markdown flavours.
// Drink names carry them (`non_alc`, file-ish names in ad copy) far more often
// than anyone writes _emphasis_ with them, and a snippet that silently
// italicizes half a brand name is worse than one that renders the underscore.

// Depth cap for nesting (bold inside a link, say). Four is past anything
// legible in a menu row, and it means a pathological input can't recurse the
// renderer into the stack.
const MAX_DEPTH = 4

/**
 * Links are the only construct that can carry executable intent, so the
 * scheme is checked against a list of what's allowed rather than a list of
 * what's known to be bad — `javascript:`, `data:`, and whatever the next one
 * turns out to be are all rejected by not being on it.
 *
 * Returns null for anything not allowed, and the caller renders the link text
 * as plain text. A rejected URL must not take its label down with it: the
 * words are still the venue's description of a drink someone is trying to buy.
 */
function safeHref(href: string): string | null {
  let url: URL
  try {
    // Resolved against the current origin so a site-relative href is judged by
    // the scheme it would actually load under, not rejected for having none.
    url = new URL(href, window.location.origin)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:' && url.protocol !== 'mailto:') return null
  return url.href
}

function renderInline(source: string, depth: number, keyPrefix: string): ReactNode[] {
  if (depth >= MAX_DEPTH) return [source]

  const out: ReactNode[] = []
  let last = 0
  // Fresh lastIndex per call: INLINE is a module-level /g regex and this
  // function recurses into itself, so sharing the cursor across nested calls
  // would have the inner one resume mid-string in the outer one's text.
  const re = new RegExp(INLINE.source, 'g')

  for (let m = re.exec(source); m !== null; m = re.exec(source)) {
    const g = m.groups!
    if (m.index > last) out.push(source.slice(last, m.index))
    const key = `${keyPrefix}-${m.index}`

    if (g.esc !== undefined) {
      out.push(g.esc)
    } else if (g.text !== undefined) {
      const href = safeHref(g.href!)
      const label = renderInline(g.text, depth + 1, key)
      out.push(
        href === null ? (
          <Fragment key={key}>{label}</Fragment>
        ) : (
          // nofollow alongside the usual noopener/noreferrer: once these are
          // sold placements, the links are paid ones, and paid links that
          // pass ranking signal are a search-engine penalty waiting to land
          // on every venue page at once.
          <a key={key} href={href} target="_blank" rel="noopener noreferrer nofollow">
            {label}
          </a>
        ),
      )
    } else if (g.strong !== undefined) {
      out.push(<strong key={key}>{renderInline(g.strong, depth + 1, key)}</strong>)
    } else if (g.em !== undefined) {
      out.push(<em key={key}>{renderInline(g.em, depth + 1, key)}</em>)
    } else if (g.code !== undefined) {
      // Code spans are literal by definition — no recursion, or `**` inside
      // one stops being the characters it's there to show.
      out.push(<code key={key}>{g.code}</code>)
    }

    last = m.index + m[0].length
  }

  if (last < source.length) out.push(source.slice(last))
  return out
}

/**
 * Render a Markdown-subset string as React nodes.
 *
 * Newlines become hard breaks — blank lines don't start paragraphs, because
 * paragraphs are a block construct and this only does inline (see above).
 */
export function renderMarkdown(source: string): ReactNode {
  return source.split('\n').map((line, i) => (
    <Fragment key={i}>
      {i > 0 && <br />}
      {renderInline(line, 0, String(i))}
    </Fragment>
  ))
}
