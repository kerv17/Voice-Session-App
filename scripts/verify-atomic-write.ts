import { open, mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { atomicWriteFile } from '../src/main/vault/atomicWrite'

async function main(): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'atomic-write-verify-'))
  const target = join(dir, 'note.md')
  await writeFile(target, 'original content', 'utf-8')

  console.log('Opening a read handle on the target (simulating Obsidian having it open)...')
  const handle = await open(target, 'r')
  const beforeRename = await handle.readFile('utf-8')
  console.log('Read via open handle before overwrite:', JSON.stringify(beforeRename))

  console.log('Attempting atomicWriteFile while the handle is open...')
  try {
    await atomicWriteFile(target, 'new content')
    console.log('atomicWriteFile SUCCEEDED while a read handle was open.')
  } catch (err) {
    console.log('atomicWriteFile FAILED while a read handle was open:', err)
  }

  // Does the already-open handle still see the OLD content (Windows rename onto an open file
  // typically leaves existing handles pointing at the original data), or does it see the new file?
  const afterRenameViaOldHandle = await handle.readFile('utf-8').catch((e) => `<error: ${e.message}>`)
  console.log('Read via the SAME open handle after overwrite attempt:', JSON.stringify(afterRenameViaOldHandle))
  await handle.close()

  const freshRead = await readFile(target, 'utf-8')
  console.log('Fresh read of target path after overwrite:', JSON.stringify(freshRead))

  await rm(dir, { recursive: true, force: true })
}

main()
