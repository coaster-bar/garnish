const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫']

export function NumericPad({ onPress, onBackspace }: { onPress: (digit: string) => void; onBackspace: () => void }) {
  return (
    <div className="pin-pad">
      {KEYS.map((k, idx) =>
        k === '' ? (
          <span key={idx} />
        ) : (
          <button key={idx} onClick={() => (k === '⌫' ? onBackspace() : onPress(k))}>
            {k}
          </button>
        ),
      )}
    </div>
  )
}
