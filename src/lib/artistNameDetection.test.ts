import { describe, expect, it } from 'vitest'
import { detectArtistNamesFromTitle } from './artistNameDetection'

describe('detectArtistNamesFromTitle', () => {
  it('splits common billing separators without requiring AI', () => {
    expect(detectArtistNamesFromTitle('Static Orchard Nine + Paper Lanterns w/ The Low Tides')).toEqual([
      'Static Orchard Nine',
      'Paper Lanterns',
      'The Low Tides',
    ])
  })

  it('filters obvious non-artist event context', () => {
    expect(detectArtistNamesFromTitle('BFF.FM Karaoke - doors 7pm - free - 21+')).toEqual([
      'BFF.FM',
    ])
  })

  it('keeps solo returning artists discoverable', () => {
    expect(detectArtistNamesFromTitle('Static Orchard Nine with DJs 8:30pm')).toEqual([
      'Static Orchard Nine',
    ])
  })
})
