/** Display text of every [[wikilink]] in a note: "[[slug|Shown]]" -> "Shown", "[[Name]]" -> "Name".
 * Skips embeds, headings-only links and anything that looks like a file path. */
export function extractWikilinkLabels(content: string): string[] {
  const labels: string[] = []
  const re = /(!?)\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g
  let m: RegExpExecArray | null
  while ((m = re.exec(content)) !== null) {
    if (m[1] === '!') continue
    const label = (m[3] ?? m[2]).trim()
    if (label && !label.includes('/') && !/\.(png|jpe?g|webp|gif|pdf)$/i.test(label)) labels.push(label)
  }
  return labels
}
