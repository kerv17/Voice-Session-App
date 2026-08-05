import 'dotenv/config'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { GeminiProvider } from '../src/main/llm/GeminiProvider'

const FIXTURES_DIR = join(__dirname, '../test/fixtures/transcripts')

// Fixture filenames are prefixed with their intended language hint (matching what the STT
// dropdown would actually send); mixed-language fixtures default to french since that's this
// project's primary campaign language.
function languageHintFromFilename(filename: string): string {
  if (filename.startsWith('en-')) return 'english'
  return 'french'
}

async function main(): Promise<void> {
  const provider = new GeminiProvider()
  const files = readdirSync(FIXTURES_DIR)
    .filter((f) => f.endsWith('.txt'))
    .sort()

  for (const file of files) {
    const transcriptSlice = readFileSync(join(FIXTURES_DIR, file), 'utf-8')
    const language = languageHintFromFilename(file)
    console.log(`\n${'='.repeat(70)}\n${file} (language hint: ${language})\n${'='.repeat(70)}`)
    try {
      const result = await provider.extract({ transcriptSlice, language })
      console.log(JSON.stringify(result, null, 2))
    } catch (err) {
      console.error('FAILED:', err)
    }
  }
}

main()
