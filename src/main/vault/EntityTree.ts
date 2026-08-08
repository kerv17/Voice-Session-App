import { dirname, relative, sep } from 'node:path'
import type { PromptTreeNode } from '@shared/types'
import type { VaultEntity } from './VaultReader'

/** Builds a filesystem-shaped tree from a flat entity list, mirroring the real folder structure
 * under `categoryFolderAbsolute` (e.g. NPCs nested by faction). A "folder note" — a file with
 * the same name as its containing folder — collapses onto that folder node itself rather than
 * appearing as a redundant duplicate child (see PromptTreeNode). */
export function buildEntityTree(entities: VaultEntity[], categoryFolderAbsolute: string): PromptTreeNode[] {
  const root: PromptTreeNode[] = []

  for (const entity of entities) {
    const relDir = relative(categoryFolderAbsolute, dirname(entity.path))
    const segments = relDir === '' || relDir === '.' ? [] : relDir.split(sep).filter(Boolean)

    let siblings = root
    for (const segment of segments) {
      let folder = siblings.find((n) => n.label === segment && n.children)
      if (!folder) {
        folder = { label: segment, children: [] }
        siblings.push(folder)
      }
      siblings = folder.children!
    }
    siblings.push({ label: entity.name, entityName: entity.name })
  }

  mergeFolderNotes(root)
  sortTree(root)
  return root
}

function mergeFolderNotes(nodes: PromptTreeNode[]): void {
  for (const node of nodes) {
    if (!node.children) continue
    mergeFolderNotes(node.children)
    // A leaf (no children of its own) whose label matches the folder's own name — the folder
    // note. Merges onto the folder node instead of staying as a same-named sibling leaf.
    const folderNoteIndex = node.children.findIndex((c) => c.label === node.label && c.entityName && !c.children)
    if (folderNoteIndex >= 0) {
      node.entityName = node.children[folderNoteIndex].entityName
      node.children.splice(folderNoteIndex, 1)
    }
  }
}

function sortTree(nodes: PromptTreeNode[]): void {
  nodes.sort((a, b) => {
    if (!!a.children !== !!b.children) return a.children ? -1 : 1
    return a.label.localeCompare(b.label)
  })
  for (const node of nodes) {
    if (node.children) sortTree(node.children)
  }
}
