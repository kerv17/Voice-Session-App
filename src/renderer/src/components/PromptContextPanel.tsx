import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSessionStore } from '../state/sessionStore'
import type { PromptBudget, PromptCandidates, PromptEntityKind, PromptSelection, PromptTreeNode } from '@shared/types'

const EMPTY_CANDIDATES: PromptCandidates = { npcs: [], locations: [], items: [] }
const EMPTY_SELECTION: PromptSelection = { npcs: [], locations: [], items: [] }

const KIND_LABEL: Record<PromptEntityKind, string> = { npc: 'NPCs', location: 'Locations', item: 'Items' }
const KIND_TO_SELECTION_KEY: Record<PromptEntityKind, keyof PromptSelection> = {
  npc: 'npcs',
  location: 'locations',
  item: 'items'
}

function flattenEntityNames(nodes: PromptTreeNode[]): string[] {
  const names: string[] = []
  for (const node of nodes) {
    if (node.entityName) names.push(node.entityName)
    if (node.children) names.push(...flattenEntityNames(node.children))
  }
  return names
}

function TreeNodeRow({
  node,
  path,
  depth,
  selectedSet,
  collapsed,
  onToggleCollapse,
  onToggleEntity
}: {
  node: PromptTreeNode
  path: string
  depth: number
  selectedSet: Set<string>
  collapsed: Set<string>
  onToggleCollapse: (path: string) => void
  onToggleEntity: (name: string, selected: boolean) => void
}): React.JSX.Element {
  const isFolder = !!node.children
  const isExpanded = !collapsed.has(path)

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, paddingLeft: depth * 14 }}>
        {isFolder ? (
          <span
            onClick={() => onToggleCollapse(path)}
            style={{ cursor: 'pointer', width: 10, fontSize: 10, opacity: 0.6, userSelect: 'none' }}
          >
            {isExpanded ? '▾' : '▸'}
          </span>
        ) : (
          <span style={{ width: 10 }} />
        )}
        {node.entityName ? (
          <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={selectedSet.has(node.entityName)}
              onChange={(e) => onToggleEntity(node.entityName!, e.target.checked)}
            />
            {node.label}
            {/* A folder note is both a folder and its own entity — the folder icon makes that
                dual role visible instead of it looking like an ordinary leaf note. */}
            {isFolder && <span style={{ opacity: 0.5 }}>📁</span>}
          </label>
        ) : (
          <span
            onClick={() => isFolder && onToggleCollapse(path)}
            style={{ fontSize: 12, opacity: 0.75, cursor: isFolder ? 'pointer' : 'default' }}
          >
            {node.label}
          </span>
        )}
      </div>
      {isFolder &&
        isExpanded &&
        node.children!.map((child) => (
          <TreeNodeRow
            key={`${path}/${child.label}`}
            node={child}
            path={`${path}/${child.label}`}
            depth={depth + 1}
            selectedSet={selectedSet}
            collapsed={collapsed}
            onToggleCollapse={onToggleCollapse}
            onToggleEntity={onToggleEntity}
          />
        ))}
    </div>
  )
}

function CategoryColumn({
  kind,
  tree,
  selectedNames,
  onToggleEntity,
  onSetAll
}: {
  kind: PromptEntityKind
  tree: PromptTreeNode[]
  selectedNames: string[]
  onToggleEntity: (kind: PromptEntityKind, name: string, selected: boolean) => void
  onSetAll: (kind: PromptEntityKind, names: string[]) => void
}): React.JSX.Element {
  const selectedSet = useMemo(() => new Set(selectedNames), [selectedNames])
  const allNames = useMemo(() => flattenEntityNames(tree), [tree])
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())

  const toggleCollapse = useCallback((path: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }, [])

  const allSelected = allNames.length > 0 && selectedNames.length === allNames.length

  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
        <span style={{ fontSize: 12, opacity: 0.7 }}>
          {KIND_LABEL[kind]} ({selectedNames.length}/{allNames.length})
        </span>
        <span style={{ display: 'flex', gap: 4 }}>
          <button
            onClick={() => onSetAll(kind, allNames)}
            disabled={allNames.length === 0 || allSelected}
            style={{ fontSize: 11, padding: '1px 6px' }}
          >
            All
          </button>
          <button
            onClick={() => onSetAll(kind, [])}
            disabled={selectedNames.length === 0}
            style={{ fontSize: 11, padding: '1px 6px' }}
          >
            None
          </button>
        </span>
      </div>
      {allNames.length === 0 ? (
        <div style={{ fontSize: 12, opacity: 0.4 }}>None found</div>
      ) : (
        <div style={{ maxHeight: 200, overflowY: 'auto' }}>
          {tree.map((node) => (
            <TreeNodeRow
              key={node.label}
              node={node}
              path={node.label}
              depth={0}
              selectedSet={selectedSet}
              collapsed={collapsed}
              onToggleCollapse={toggleCollapse}
              onToggleEntity={(name, selected) => onToggleEntity(kind, name, selected)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

/** Lets the user opt vault NPCs/Locations/Items into Whisper's transcription prompt for the
 * active campaign, shaped as a tree mirroring the actual vault folder structure, and shows the
 * live token budget that selection costs against the model's real, fixed context ceiling (see
 * PromptVocabulary in main for why that ceiling is what it is). */
export default function PromptContextPanel(): React.JSX.Element | null {
  const sessionActive = useSessionStore((s) => s.sessionActive)
  const [candidates, setCandidates] = useState<PromptCandidates>(EMPTY_CANDIDATES)
  const [selection, setSelection] = useState<PromptSelection>(EMPTY_SELECTION)
  const [budget, setBudget] = useState<PromptBudget | null>(null)

  useEffect(() => {
    if (!sessionActive) return
    void window.api.listPromptCandidates().then(setCandidates)
    void window.api.getPromptSelection().then(setSelection)
    void window.api.getPromptBudget().then(setBudget)
  }, [sessionActive])

  const toggle = useCallback((kind: PromptEntityKind, name: string, selected: boolean) => {
    const key = KIND_TO_SELECTION_KEY[kind]
    setSelection((prev) => ({
      ...prev,
      [key]: selected ? [...prev[key], name] : prev[key].filter((n) => n !== name)
    }))
    void window.api.togglePromptEntity({ kind, name, selected }).then(setBudget)
  }, [])

  const setAll = useCallback((kind: PromptEntityKind, names: string[]) => {
    const key = KIND_TO_SELECTION_KEY[kind]
    setSelection((prev) => ({ ...prev, [key]: names }))
    void window.api.setPromptCategory({ kind, names }).then(setBudget)
  }, [])

  const setMaxTokens = useCallback((maxTokens: number) => {
    // Optimistic local update so the slider feels immediate — corrected by the real response
    // right after (usedTokens/overBudget can't be computed client-side without the tokenizer).
    setBudget((prev) => (prev ? { ...prev, availableTokens: maxTokens } : prev))
    void window.api.setMaxPromptTokens({ maxTokens }).then(setBudget)
  }, [])

  if (!sessionActive) return null

  return (
    <div style={{ marginBottom: 16, border: '1px solid #333', borderRadius: 6, padding: 10 }}>
      <div style={{ marginBottom: 8 }}>
        <div style={{ fontSize: 13, opacity: 0.8, marginBottom: 6 }}>
          Whisper transcription context — bias recognition toward selected names
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
          <span style={{ opacity: 0.7, minWidth: 150 }}>
            Prompt strength: {budget?.availableTokens ?? '…'} tokens
          </span>
          <input
            type="range"
            min={0}
            max={budget?.hardCeiling ?? 320}
            step={4}
            value={budget?.availableTokens ?? 0}
            onChange={(e) => setMaxTokens(Number(e.target.value))}
            style={{ width: 200 }}
          />
          <span style={{ opacity: 0.5 }}>
            no adjustable "strength" in Whisper itself — this is how much vocabulary gets
            injected; lower is subtler, higher risks the model inserting names that weren't said
          </span>
        </div>
        {budget && (
          <div style={{ fontSize: 12, marginTop: 4, color: budget.overBudget ? '#ff6b6b' : '#8fbf7f' }}>
            Current selection: {budget.usedTokens} / {budget.availableTokens} tokens
            {budget.overBudget ? ' — over budget, will be truncated' : ''}
          </div>
        )}
      </div>
      <div style={{ display: 'flex', gap: 16 }}>
        <CategoryColumn kind="npc" tree={candidates.npcs} selectedNames={selection.npcs} onToggleEntity={toggle} onSetAll={setAll} />
        <CategoryColumn
          kind="location"
          tree={candidates.locations}
          selectedNames={selection.locations}
          onToggleEntity={toggle}
          onSetAll={setAll}
        />
        <CategoryColumn kind="item" tree={candidates.items} selectedNames={selection.items} onToggleEntity={toggle} onSetAll={setAll} />
      </div>
    </div>
  )
}
