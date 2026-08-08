export type DiffLine =
  | { type: 'equal'; text: string }
  | { type: 'add'; text: string }
  | { type: 'remove'; text: string }

/** Line-based diff via LCS, same idea as `diff`/git — fine at note-file sizes (dozens to low
 * hundreds of lines), no need for a Myers-diff dependency. */
export function diffLines(previous: string, next: string): DiffLine[] {
  const a = previous.split('\n')
  const b = next.split('\n')
  const n = a.length
  const m = b.length

  // lcs[i][j] = length of the LCS of a[i:] and b[j:]
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
    }
  }

  const result: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      result.push({ type: 'equal', text: a[i] })
      i++
      j++
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      result.push({ type: 'remove', text: a[i] })
      i++
    } else {
      result.push({ type: 'add', text: b[j] })
      j++
    }
  }
  while (i < n) {
    result.push({ type: 'remove', text: a[i] })
    i++
  }
  while (j < m) {
    result.push({ type: 'add', text: b[j] })
    j++
  }
  return result
}
