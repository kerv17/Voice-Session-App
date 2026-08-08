import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildEntityTree } from '../../src/main/vault/EntityTree'
import type { VaultEntity } from '../../src/main/vault/VaultReader'

const ROOT = join('C:', 'vault', 'NPCs')

function entity(relativePath: string): VaultEntity {
  const path = join(ROOT, relativePath)
  const name = relativePath.split(/[\\/]/).pop()!.replace(/\.md$/, '')
  return { name, aliases: [], path }
}

describe('buildEntityTree', () => {
  it('puts flat (non-nested) entities directly at the root, as leaves', () => {
    const tree = buildEntityTree([entity('Brannoc.md'), entity('Ossian.md')], ROOT)
    expect(tree).toEqual([
      { label: 'Brannoc', entityName: 'Brannoc' },
      { label: 'Ossian', entityName: 'Ossian' }
    ])
  })

  it('nests entities under folder nodes matching the real directory structure', () => {
    const tree = buildEntityTree([entity(join('Faction Sample', 'Vex.md'))], ROOT)
    expect(tree).toEqual([
      {
        label: 'Faction Sample',
        children: [{ label: 'Vex', entityName: 'Vex' }]
      }
    ])
  })

  it('groups multiple entities under the same folder together', () => {
    const tree = buildEntityTree(
      [entity(join('Elfes Étoilés', 'Antarès.md')), entity(join('Elfes Étoilés', 'Regulus.md'))],
      ROOT
    )
    expect(tree).toHaveLength(1)
    expect(tree[0].label).toBe('Elfes Étoilés')
    expect(tree[0].children).toEqual([
      { label: 'Antarès', entityName: 'Antarès' },
      { label: 'Regulus', entityName: 'Regulus' }
    ])
  })

  it('merges a folder note (file named the same as its folder) onto the folder node itself', () => {
    const tree = buildEntityTree(
      [
        entity(join('Elfes Forestiers', 'Elfes Forestiers.md')),
        entity(join('Elfes Forestiers', 'Finn.md')),
        entity(join('Elfes Forestiers', 'Kael.md'))
      ],
      ROOT
    )
    expect(tree).toHaveLength(1)
    const folder = tree[0]
    expect(folder.label).toBe('Elfes Forestiers')
    // The folder itself is now directly selectable...
    expect(folder.entityName).toBe('Elfes Forestiers')
    // ...and does NOT also appear as a redundant duplicate leaf among its own children.
    expect(folder.children).toEqual([
      { label: 'Finn', entityName: 'Finn' },
      { label: 'Kael', entityName: 'Kael' }
    ])
  })

  it('merges a nested folder note at any depth, not just top-level', () => {
    const tree = buildEntityTree(
      [
        entity(join('Factions', 'Kyodai Mori', 'Kyodai Mori.md')),
        entity(join('Factions', 'Kyodai Mori', 'Leader.md'))
      ],
      ROOT
    )
    const factions = tree.find((n) => n.label === 'Factions')!
    const kyodaiMori = factions.children!.find((n) => n.label === 'Kyodai Mori')!
    expect(kyodaiMori.entityName).toBe('Kyodai Mori')
    expect(kyodaiMori.children).toEqual([{ label: 'Leader', entityName: 'Leader' }])
  })

  it('merges a folder note even when it is the folder\'s only content, leaving empty children', () => {
    const tree = buildEntityTree([entity(join('Group', 'Sub', 'Sub.md'))], ROOT)
    const group = tree.find((n) => n.label === 'Group')!
    const sub = group.children!.find((n) => n.label === 'Sub')!
    expect(sub.entityName).toBe('Sub')
    expect(sub.children).toEqual([])
  })

  it('only merges a matching leaf FILE, never a same-named subfolder', () => {
    // "Group" contains a subfolder also named "Group" (no Group.md file anywhere) — the outer
    // folder must stay a plain structural node, not merge with its same-named child folder.
    const tree = buildEntityTree([entity(join('Group', 'Group', 'Someone.md'))], ROOT)
    const outerGroup = tree.find((n) => n.label === 'Group')!
    expect(outerGroup.entityName).toBeUndefined()
    expect(outerGroup.children).toHaveLength(1)
    const innerGroup = outerGroup.children![0]
    expect(innerGroup.label).toBe('Group')
    expect(innerGroup.entityName).toBeUndefined()
    expect(innerGroup.children).toEqual([{ label: 'Someone', entityName: 'Someone' }])
  })

  it('sorts folders before leaves, alphabetically within each group', () => {
    const tree = buildEntityTree(
      [entity('Zylla.md'), entity(join('Amber Coast', 'Someone.md')), entity('Abel.md')],
      ROOT
    )
    expect(tree.map((n) => n.label)).toEqual(['Amber Coast', 'Abel', 'Zylla'])
  })

  it('returns an empty tree for no entities', () => {
    expect(buildEntityTree([], ROOT)).toEqual([])
  })
})
