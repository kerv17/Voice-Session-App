/** A named, switchable set of key terms (e.g. "Conditions"). Only enabled groups are sent to the
 * transcription service and used by the cleanup pass. */
export interface TermGroup {
  id: string
  name: string
  enabled: boolean
  terms: string[]
}

/**
 * Common D&D 5e rules vocabulary that French-speaking tables usually say in English, in groups the
 * DM can switch on and off in Settings. No monsters, spells or items here: spells come from the PC
 * notes and the Mechanics/CLI folder instead.
 */
export const DEFAULT_MECHANICS_GROUPS: TermGroup[] = [
  {
    id: 'core-rolls',
    name: 'Core rolls',
    enabled: true,
    terms: ['Initiative', 'Attack Roll', 'Saving Throw', 'Death Saving Throw', 'Ability Check', 'Skill Check', 'Advantage', 'Disadvantage', 'Critical Hit', 'Nat 20', 'Nat 1', 'Difficulty Class', 'DC', 'Armor Class', 'AC', 'Hit Points', 'HP', 'Temporary Hit Points', 'Hit Dice', 'Proficiency Bonus', 'Modifier', 'Reroll']
  },
  {
    id: 'dice',
    name: 'Dice',
    enabled: true,
    terms: ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100']
  },
  {
    id: 'turn-structure',
    name: 'Turn structure',
    enabled: true,
    terms: ['Action', 'Bonus Action', 'Reaction', 'Free Action', 'Movement', 'Opportunity Attack', 'Dash', 'Disengage', 'Dodge', 'Help', 'Hide', 'Ready', 'Search', 'Grapple', 'Shove', 'Two-Weapon Fighting', 'Multiattack', 'Extra Attack', 'Cover', 'Half Cover', 'Full Cover', 'Difficult Terrain', 'Flanking', 'Surprise', 'Round', 'Turn']
  },
  {
    id: 'spellcasting',
    name: 'Spellcasting',
    enabled: true,
    terms: ['Cast', 'Cantrip', 'Spell Slot', 'Spell Level', 'Upcast', 'Concentration', 'Ritual', 'Spell Save DC', 'Spell Attack', 'Spellcasting Ability', 'Components', 'Verbal', 'Somatic', 'Material Component', 'Counterspell', 'Area of Effect']
  },
  {
    id: 'rests',
    name: 'Rests and progression',
    enabled: true,
    terms: ['Short Rest', 'Long Rest', 'Inspiration', 'Heroic Inspiration', 'Exhaustion', 'Level Up', 'XP']
  },
  {
    id: 'class-features',
    name: 'Class features',
    enabled: true,
    terms: ['Sneak Attack', 'Divine Smite', 'Rage', 'Wild Shape', 'Channel Divinity', 'Ki', 'Focus Points', 'Sorcery Points', 'Bardic Inspiration', 'Action Surge', 'Second Wind', 'Lay on Hands', 'Metamagic', 'Hunter’s Mark', 'Eldritch Invocation', 'Pact Magic']
  },
  {
    id: 'abilities',
    name: 'Abilities',
    enabled: true,
    terms: ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma']
  },
  {
    id: 'skills',
    name: 'Skills',
    enabled: true,
    terms: ['Acrobatics', 'Animal Handling', 'Arcana', 'Athletics', 'Deception', 'History', 'Insight', 'Intimidation', 'Investigation', 'Medicine', 'Nature', 'Perception', 'Performance', 'Persuasion', 'Religion', 'Sleight of Hand', 'Stealth', 'Survival', 'Passive Perception']
  },
  {
    id: 'conditions',
    name: 'Conditions',
    enabled: true,
    terms: ['Blinded', 'Charmed', 'Deafened', 'Frightened', 'Grappled', 'Incapacitated', 'Invisible', 'Paralyzed', 'Petrified', 'Poisoned', 'Prone', 'Restrained', 'Stunned', 'Unconscious']
  },
  {
    id: 'damage-types',
    name: 'Damage types',
    enabled: true,
    terms: ['Acid', 'Bludgeoning', 'Cold', 'Fire', 'Force', 'Lightning', 'Necrotic', 'Piercing', 'Poison', 'Psychic', 'Radiant', 'Slashing', 'Thunder', 'Resistance', 'Vulnerability', 'Immunity']
  },
  {
    id: 'senses-and-misc',
    name: 'Senses and misc',
    enabled: true,
    terms: ['Darkvision', 'Blindsight', 'Truesight', 'Tremorsense', 'Attunement', 'Magic Item', 'Homebrew']
  }
]

/** Terms of the enabled groups, in group order, without duplicates. */
export function enabledGroupTerms(groups: TermGroup[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const group of groups) {
    if (!group.enabled) continue
    for (const raw of group.terms) {
      const term = raw.trim()
      if (!term || seen.has(term.toLowerCase())) continue
      seen.add(term.toLowerCase())
      out.push(term)
    }
  }
  return out
}

export const DEFAULT_MECHANICS_TERMS: string[] = enabledGroupTerms(DEFAULT_MECHANICS_GROUPS)
