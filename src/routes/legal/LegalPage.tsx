import type { ReactNode } from 'react'
import { Layout } from '../../components/Layout'
import { fillEntity } from '../../legal/entity'
import { renderMarkdown } from '../../lib/markdown'
import privacySource from '../../legal/privacy.md?raw'
import smsSource from '../../legal/sms.md?raw'
import termsSource from '../../legal/terms.md?raw'

/**
 * Terms, privacy and SMS terms (BACKLOG PRE-02), served at /terms, /privacy
 * and /sms — the stable public URLs the toll-free / 10DLC filing points at.
 *
 * The copy lives in src/legal/*.md so it can be reviewed as plain text. Block
 * structure (headings, bullet lists, paragraphs, line-broken blocks) is
 * handled here; everything inline goes through lib/markdown's allowlist
 * renderer, so these pages never render raw HTML either.
 */
function renderBlocks(source: string): ReactNode[] {
  const blocks = fillEntity(source).trim().split(/\n\s*\n/)
  return blocks.map((block, i) => {
    const lines = block.split('\n')
    if (lines[0].startsWith('# ')) return <h1 key={i}>{renderMarkdown(lines[0].slice(2))}</h1>
    if (lines[0].startsWith('## ')) return <h2 key={i}>{renderMarkdown(lines[0].slice(3))}</h2>
    if (lines.every((l) => l.startsWith('- ') || l.startsWith('  - '))) {
      return (
        <ul key={i}>
          {lines.map((l, j) => (
            <li key={j} className={l.startsWith('  - ') ? 'legal-subitem' : undefined}>
              {renderMarkdown(l.replace(/^\s*- /, ''))}
            </li>
          ))}
        </ul>
      )
    }
    return (
      <p key={i}>
        {lines.map((l, j) => (
          <span key={j}>
            {j > 0 && <br />}
            {renderMarkdown(l)}
          </span>
        ))}
      </p>
    )
  })
}

function LegalPage({ title, source }: { title: string; source: string }) {
  return (
    <Layout title={title}>
      <article className="legal-page">{renderBlocks(source)}</article>
    </Layout>
  )
}

export const TermsPage = () => <LegalPage title="Terms" source={termsSource} />
export const PrivacyPage = () => <LegalPage title="Privacy" source={privacySource} />
export const SmsTermsPage = () => <LegalPage title="Text messages" source={smsSource} />
