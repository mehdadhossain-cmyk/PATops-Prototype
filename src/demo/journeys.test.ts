import { describe, expect, it } from 'vitest'
import { buildSeed } from '../data/seed'
import { castFor, JOURNEYS } from './journeys'

describe('guided journeys', () => {
  const db = buildSeed()
  const cast = castFor(db)!

  it('finds a person or record for every part', () => {
    for (const [k, v] of Object.entries(cast)) expect(v, k).toBeTruthy()
  })

  it('has text for every step and nothing done before it starts', () => {
    for (const j of JOURNEYS) for (const s of j.steps) {
      expect(s.text(cast, db)).not.toMatch(/undefined|null| {2}/)
      expect(s.path(cast)).toMatch(/^\/[^ ]*$/)
      expect(s.done?.(db, cast) ?? false).toBe(false)
    }
  })

  it('uses a covering PAT who is not the one away', () => {
    expect(cast.coverPat).not.toBe(cast.awayPat)
    expect(cast.coverPat).not.toBe(cast.pat)
  })
})
