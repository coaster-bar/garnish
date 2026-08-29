import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Layout } from '../../components/Layout'
import { TagCapture } from '../../components/TagCapture'
import { api, ApiError } from '../../lib/api-client'
import type { PlatformCard, PlatformStation, TokenLabelOption } from '../../lib/types'

/**
 * Assign NFC chips to emojis, for one venue.
 *
 * The screen is two halves because provisioning and repair are two different
 * jobs. The top is a tap-pick-add loop for building a deck from a pile of
 * blank chips; the bottom is the deck as it stands, for the day a chip
 * cracks and its emoji has to move to a new one.
 *
 * The rule that shapes everything here: a card with a live binding cannot be
 * touched. Somebody is at that moment holding a text that names its emoji
 * (spec §3), so re-lettering it, re-chipping it or disabling it all end with
 * a patron staring at a rail looking for something that is not there. The
 * backend refuses those edits; this screen shows why before they are tried,
 * because a disabled control with a reason beats a 409 after the fact.
 */
export function PlatformCards() {
  const { slug = '' } = useParams<{ slug: string }>()
  const navigate = useNavigate()

  const [cards, setCards] = useState<PlatformCard[] | null>(null)
  const [labels, setLabels] = useState<TokenLabelOption[]>([])
  const [stations, setStations] = useState<PlatformStation[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  // New-card form.
  const [tagId, setTagId] = useState('')
  const [pickedLabel, setPickedLabel] = useState<string | null>(null)
  const [shortCode, setShortCode] = useState('')
  const [stationId, setStationId] = useState('')
  const [busy, setBusy] = useState(false)

  // Which existing card is open for editing, if any.
  const [editing, setEditing] = useState<string | null>(null)

  const onApiError = useCallback(
    (err: unknown, fallback: string) => {
      if (err instanceof ApiError && (err.status === 401 || err.status === 404)) {
        navigate('/platform', { replace: true })
        return
      }
      setError(err instanceof ApiError ? err.message : fallback)
    },
    [navigate],
  )

  const reload = useCallback(async () => {
    try {
      // Cards and labels together, always: `taken_by` is computed server-side
      // from the card rows, so refreshing one without the other puts a picker
      // that thinks OCTOPUS is free next to a deck that says otherwise.
      const [nextCards, nextLabels] = await Promise.all([
        api.listPlatformCards(slug),
        api.listTokenLabels(slug),
      ])
      setCards(nextCards)
      setLabels(nextLabels)
    } catch (err) {
      onApiError(err, "Couldn't load this venue's deck.")
    }
  }, [slug, onApiError])

  useEffect(() => {
    reload()
    api.listPlatformStations(slug).then(setStations).catch(() => setStations([]))
  }, [slug, reload])

  async function addCard() {
    if (!tagId.trim() || !pickedLabel || busy) return
    setBusy(true)
    setError(null)
    try {
      const created = await api.createCard(slug, {
        tag_id: tagId.trim(),
        token_label: pickedLabel,
        short_code: shortCode.trim() || undefined,
        station_id: stationId || undefined,
      })
      // Clear the chip and the emoji but keep the station: a deck is
      // provisioned one station at a time, and re-picking it per card would
      // be the most repeated click on the screen.
      setTagId('')
      setPickedLabel(null)
      setShortCode('')
      setNotice(`Card ${created.short_code} is now ${created.token_label}.`)
      await reload()
    } catch (err) {
      onApiError(err, "Couldn't add that card.")
    } finally {
      setBusy(false)
    }
  }

  async function patchCard(card: PlatformCard, patch: Parameters<typeof api.updateCard>[2]) {
    setBusy(true)
    setError(null)
    try {
      await api.updateCard(slug, card.id, patch)
      setNotice(null)
      await reload()
    } catch (err) {
      onApiError(err, "Couldn't update that card.")
    } finally {
      setBusy(false)
    }
  }

  const takenLabels = new Set(labels.filter((l) => l.taken_by_card_id).map((l) => l.label))
  const freeCount = labels.length - takenLabels.size

  return (
    <Layout title="Cards">
      <div className="index-head">
        <h1>{slug}</h1>
        <p className="auth-copy">
          Tap a chip on the reader, pick its emoji, add it. {freeCount} emoji still free here.
        </p>
      </div>

      {error && <p className="field-error platform-banner">{error}</p>}
      {notice && !error && <p className="platform-banner platform-banner-ok">{notice}</p>}

      {/* ---- add a card ---- */}
      <section className="platform-panel">
        <h2 className="queue-heading">Add a card</h2>

        <TagCapture
          value={tagId}
          onChange={setTagId}
          // Enter from the wedge moves the operator on rather than saving: at
          // that instant no emoji is picked yet, so submitting could only
          // fail. The chip is step one of two.
          onSubmit={() => undefined}
          disabled={busy}
        />

        <p className="eyebrow">
          {pickedLabel ? `Assigning ${pickedLabel}` : 'Pick an emoji'}
        </p>
        <EmojiPicker
          labels={labels}
          selected={pickedLabel}
          onSelect={(label) => setPickedLabel(label === pickedLabel ? null : label)}
        />

        <div className="platform-row">
          <label className="field-label">
            <span>Card number</span>
            <input
              className="auth-input"
              inputMode="numeric"
              value={shortCode}
              placeholder="auto"
              onChange={(e) => setShortCode(e.target.value)}
            />
          </label>
          {stations.length > 0 && (
            <label className="field-label">
              <span>Station</span>
              <select
                className="auth-input"
                value={stationId}
                onChange={(e) => setStationId(e.target.value)}
              >
                <option value="">None</option>
                {stations.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <button
          className="btn btn-primary"
          disabled={!tagId.trim() || !pickedLabel || busy}
          onClick={addCard}
        >
          Add card
        </button>
      </section>

      {/* ---- the deck as it stands ---- */}
      <section className="platform-panel">
        <h2 className="queue-heading">Deck</h2>
        {!cards && <p className="empty-state">Loading…</p>}
        {cards?.length === 0 && <p className="empty-state">No cards here yet.</p>}
        {cards && cards.length > 0 && (
          <table className="catalog-table platform-deck">
            <thead>
              <tr>
                <th>#</th>
                <th>Emoji</th>
                <th>Chip</th>
                <th>State</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {cards.map((card) => (
                <CardRow
                  key={card.id}
                  card={card}
                  labels={labels}
                  busy={busy}
                  open={editing === card.id}
                  onToggle={() => setEditing(editing === card.id ? null : card.id)}
                  onPatch={(patch) => patchCard(card, patch)}
                />
              ))}
            </tbody>
          </table>
        )}
      </section>
    </Layout>
  )
}

function EmojiPicker({
  labels,
  selected,
  onSelect,
  excludeLabel,
}: {
  labels: TokenLabelOption[]
  selected: string | null
  onSelect: (label: string) => void
  /** The editing card's own current emoji — taken, but not by anyone else. */
  excludeLabel?: string
}) {
  return (
    <div className="emoji-grid">
      {labels.map((option) => {
        const taken = !!option.taken_by_card_id && option.label !== excludeLabel
        return (
          <button
            key={option.label}
            type="button"
            className={`emoji-tile ${selected === option.label ? 'emoji-tile-selected' : ''} ${
              taken ? 'emoji-tile-taken' : ''
            }`}
            // Disabled rather than hidden. An operator looking for OCTOPUS
            // needs to find out it is card 3 here, not conclude the pool
            // has quietly lost it.
            disabled={taken}
            title={taken ? `Already card ${option.taken_by_short_code}` : option.word}
            onClick={() => onSelect(option.label)}
          >
            <span className="emoji-tile-glyph">{option.emoji}</span>
            <span className="emoji-tile-word">{option.word}</span>
            {taken && <span className="emoji-tile-taken-flag">#{option.taken_by_short_code}</span>}
          </button>
        )
      })}
    </div>
  )
}

function CardRow({
  card,
  labels,
  busy,
  open,
  onToggle,
  onPatch,
}: {
  card: PlatformCard
  labels: TokenLabelOption[]
  busy: boolean
  open: boolean
  onToggle: () => void
  onPatch: (patch: Parameters<typeof api.updateCard>[2]) => void
}) {
  const [tagId, setTagId] = useState(card.tag_id)

  // Re-sync when the row's own data changes underneath an open editor —
  // otherwise a reload leaves the field showing the value from before.
  useEffect(() => setTagId(card.tag_id), [card.tag_id])

  return (
    <>
      <tr className={card.status === 'disabled' ? 'catalog-inactive' : ''}>
        <td className="platform-code">{card.short_code}</td>
        <td className="platform-token">{card.token_label}</td>
        <td className="platform-tag">{card.tag_id}</td>
        <td>
          {card.in_use ? (
            <span className="status-badge status-ready">On the rail</span>
          ) : card.status === 'disabled' ? (
            <span className="status-badge status-voided">Retired</span>
          ) : (
            <span className="status-badge status-completed">Ready</span>
          )}
        </td>
        <td className="catalog-cell-action">
          <button
            className="link-button"
            disabled={card.in_use}
            title={
              card.in_use
                ? 'A patron is holding a message naming this emoji. Wait for pickup.'
                : undefined
            }
            onClick={onToggle}
          >
            {open ? 'Close' : 'Edit'}
          </button>
        </td>
      </tr>

      {open && !card.in_use && (
        <tr>
          <td colSpan={5} className="platform-editor">
            <p className="eyebrow">Reassign {card.token_label}</p>
            <EmojiPicker
              labels={labels}
              selected={card.token_label}
              excludeLabel={card.token_label}
              onSelect={(label) => label !== card.token_label && onPatch({ token_label: label })}
            />

            <div className="platform-row">
              <TagCapture
                value={tagId}
                onChange={setTagId}
                onSubmit={() => tagId.trim() !== card.tag_id && onPatch({ tag_id: tagId.trim() })}
                label="Replace the chip"
                disabled={busy}
              />
              <button
                className="btn btn-secondary"
                disabled={busy || !tagId.trim() || tagId.trim() === card.tag_id}
                onClick={() => onPatch({ tag_id: tagId.trim() })}
              >
                Save chip
              </button>
            </div>

            <button
              className={card.status === 'disabled' ? 'btn btn-secondary' : 'btn btn-danger'}
              disabled={busy}
              onClick={() =>
                onPatch({ status: card.status === 'disabled' ? 'available' : 'disabled' })
              }
            >
              {card.status === 'disabled' ? 'Return to the deck' : 'Retire this card'}
            </button>
          </td>
        </tr>
      )}
    </>
  )
}
