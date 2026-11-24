// People who move: employees inside an opened office, who leave their desks when idle (to wander, chat,
// rest on the sofa, have a coffee or stare into space) and come back when work arrives, and people out on the island,
// who stroll about, sit on the benches, chat, wave and go to the beach (what they do is in crowd.ts).
//
// One figure for both, in office units (about 1.15 tall standing), seated or standing with a walk cycle.
// Movement is driven per frame from refs; React only renders the figures once.

import { useFrame, useThree } from '@react-three/fiber'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { IdleFollowTarget } from './prefs'
import type { Look } from './core/domain/types'
import { anchors } from './core/voxel/labels'
import { BODY_SHARE, coordinateTraffic, walkingRoute, beginAvoidance, openSpot, separate, spotTaken, UNHINDERED, walkAround, type Avoider } from './avoid'
import { takeOver, useWalk, walkVelocity } from './walkByHand'
import { ARRIVAL_GAP, benchMate, indoors, islandPlaces, ISLAND_GAP, ISLAND_SPEED, newcomer, settleCount, stepCrowd, townsfolk, type Scene, type Townsfolk } from './crowd'
import { Fade, FADE_SECONDS } from './Fade'
import { batchFigure } from './FigureBatch'
import { LIVE } from './Merged'
import { light } from './daylight'
import { isSwimwear, seedOf, styleFor, styleOf, type Style } from './figureStyle'
import { BEACH, BEACH_TOP, SEA_LEVEL } from './Island'
import { sample, type Field } from './land'
import { hash, type Town } from './layout'
import { OFFICE_SCALE, type OfficePlan } from './office'
import { MAX_FRAME } from './PixelPass'
import { FOOTPATH_TOP } from './streetProps'
import { toon, toonInstanced } from './toon'
import { UNIT } from './core/voxel/kit'
import {
  benchSeats, cellPos, crowdSize, freeCells, headingOf, inSteps, isFree, officeGrid, resettle, townGrid, townHeights,
  type BenchSeat, type P, type Walker,
} from './walk'

const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Walking speed, in office units per second (one and a half world units). */
const SPEED = 1
/** Leg swing per office unit walked, in radians of the walk cycle. */
const STRIDE = 7
/** How fast someone turns to face where they walk, per second. */
const TURN = 10
/** Where a name tag sits over a person, in office units above the floor. */
const TAG_SEATED = 1.35
const TAG_STANDING = 1.55

type V3 = [number, number, number]

/** A box that casts a shadow and never takes the pointer, so people don't get in the way of clicks. */
/** `shadow` false: neither casts nor catches a shadow (the bubbles, which float in the air as signs, not things). */
function M({ p, s, c, r, shadow = true }: { p: V3; s: V3; c: string; r?: (m: THREE.Mesh | null) => void; shadow?: boolean }) {
  return (
    <mesh ref={r} position={p} scale={s} geometry={UNIT} material={toon(c)} castShadow={shadow} receiveShadow={shadow} raycast={() => null} />
  )
}

/** The moving parts of one figure. */
export interface Rig {
  root: THREE.Group | null
  /** Everything drawn of the figure, hidden while it is drawn far away instead (`placeFar`). */
  detail: THREE.Group | null
  seated: THREE.Group | null
  standing: THREE.Group | null
  legs: Array<THREE.Group | null>
  arms: Array<THREE.Group | null>
  /** Seated shins and feet, stretched down to the floor from a seat higher than a chair. */
  shins: Array<THREE.Mesh | null>
  feet: Array<THREE.Object3D | null>
  /** A mug in the right hand, shown while having a coffee. */
  mug: THREE.Group | null
  /** How far the seated shins already reach below the feet (`Figure`'s `drop`). */
  drop: number
  /** How long a stride the clothes allow, as a share of a full one (`strideOf`). */
  stride: number
}

export const newRig = (): Rig => ({
  root: null, detail: null, seated: null, standing: null, legs: [null, null], arms: [null, null], shins: [null, null], feet: [null, null], mug: null, drop: 0, stride: 1,
})

export { seedOf } from './figureStyle'

/** A colour a little darker (k < 1) or lighter (k > 1). */
const tone = (c: string, k: number) => `#${new THREE.Color(c).multiplyScalar(k).getHexString()}`

const INK = '#1f1d2b'
/** An eye as it shows through a pair of glasses: INK with the pale blue of the lens over it. */
const EYE_GLASS = '#66737f'
/** A lab coat's white. */
const COAT = '#f4f4f0'

/** How far a leg swings either way at a full stride, in radians. */
export const LEG_SWING = 0.55
/** Where a standing leg hangs from (either side by `x`), and its box below that hip. */
export const HIP: V3 = [0.1, 0.44, 0]
export const LEG: [V3, V3] = [[0, -0.2, 0], [0.15, 0.4, 0.17]]
/** A short skirt or a dress is fixed to the waist while the legs swing inside it: short steps keep the knees in. */
const SKIRT_STRIDE = 0.5

/** How long a stride someone can take in what they wear: shorter in a short skirt or a dress. A long skirt draws no legs. */
export const strideOf = (st: Style) => (st.bottom === 'skirt' || st.bottom === 'dress' ? SKIRT_STRIDE : 1)

/** The belt, and a skirt from the waist to its hem flaring out at the bottom, of someone standing. */
export function waist(look: Look, st: Style): Array<[V3, V3, string]> {
  const swim = isSwimwear(st.bottom)
  const skirt = st.bottom === 'dress' ? look.shirt : look.pants
  const suit = st.bottom === 'bikini' ? look.shirt : look.pants
  const parts: Array<[V3, V3, string]> = [[[0, 0.46, 0], [0.41, 0.05, 0.23], swim ? suit : tone(skirt, st.bottom === 'dress' ? 0.8 : 0.7)]]
  if (swim || st.bottom === 'pants') return parts
  const hem = st.bottom === 'longskirt' ? 0.07 : 0.25
  parts.push([[0, (0.47 + hem) / 2, 0], [0.42, 0.47 - hem, 0.27], skirt], [[0, hem + 0.02, 0], [0.48, 0.06, 0.31], tone(skirt, 0.9)])
  return parts
}
/** A sneaker's sole. */
const SOLE = '#f4f1e8'

/**
 * A pair's one shoe as boxes round the foot's middle: `foot` is the foot's size, `shin` the width and depth of the leg
 * above it, standing just behind the toes (a boot's shaft goes round it).
 */
export function shoe(look: Look, st: Style, foot: V3, shin: [number, number]): Array<[V3, V3, string]> {
  const [w, h, d] = foot
  const c = st.shoeColor
  const sole = (colour: string): [V3, V3, string] => [[0, -h / 2 + 0.008, 0], [w + 0.01, 0.025, d + 0.01], colour]
  switch (st.shoes) {
    // bare feet on a thin sole
    case 'flipflops': return [[[0, 0, 0], foot, look.skin], [[0, -h / 2 + 0.008, 0], [w + 0.01, 0.02, d + 0.01], c]]
    case 'barefoot': return [[[0, 0, 0], foot, look.skin]]
    case 'sneakers': return [[[0, 0, 0], foot, c], sole(SOLE)]
    // up the shin, round the leg
    case 'boots': return [[[0, 0, 0], foot, c], [[0, h / 2 + 0.055, 0.03], [shin[0] + 0.03, 0.13, shin[1] + 0.02], c]]
    default: return [[[0, 0, 0], foot, c]]
  }
}

/** Head, face, hair and headwear, centred at height `y`; the face looks towards -z. */
function head(y: number, look: Look, st: Style) {
  const parts: Array<[V3, V3, string]> = [
    [[0, y, -0.02], [0.3, 0.28, 0.28], look.skin],
    // eyes, mouth and ears
    [[-0.07, y + 0.02, -0.165], [0.05, 0.06, 0.01], INK],
    [[0.07, y + 0.02, -0.165], [0.05, 0.06, 0.01], INK],
    [[0, y - 0.075, -0.165], [0.08, 0.024, 0.01], '#a8524a'],
    [[-0.16, y, -0.02], [0.03, 0.08, 0.07], tone(look.skin, 0.92)],
    [[0.16, y, -0.02], [0.03, 0.08, 0.07], tone(look.skin, 0.92)],
  ]
  const h = look.hair
  const cap = look.extra === 'cap'
  // a cap, a beanie or a straw hat covers the crown: nothing that sits on top of the head shows
  const covered = cap || look.extra === 'beanie' || look.extra === 'strawhat'
  // a beret sits on the crown, so buns, spikes and the like give way to it, but the crown stays
  const topped = covered || look.extra === 'beret'
  // the crown and back of the head, by cut
  if (st.hair === 'buzz' || st.hair === 'mohawk') parts.push([[0, y + 0.155, -0.02], [0.31, 0.04, 0.31], h], [[0, y + 0.06, 0.125], [0.31, 0.14, 0.03], h])
  else if (st.hair !== 'bald') {
    if (!covered) parts.push([[0, y + 0.17, -0.02], [0.32, 0.08, 0.32], h])
    parts.push([[0, y + 0.03, 0.13], [0.32, 0.24, 0.04], h], [[-0.16, y + 0.08, 0], [0.04, 0.12, 0.24], h], [[0.16, y + 0.08, 0], [0.04, 0.12, 0.24], h])
  }
  if (st.hair === 'long') {
    // Drape the back lock over a lowered hood without detaching it from the head.
    const back = st.top === 'hoodie' && !isSwimwear(st.bottom) ? 0.15 : 0.13
    parts.push([[0, y - 0.1, back], [0.34, 0.3, 0.06], h], [[-0.165, y - 0.04, 0.03], [0.04, 0.26, 0.2], h], [[0.165, y - 0.04, 0.03], [0.04, 0.26, 0.2], h])
  }
  if (st.hair === 'fringe') parts.push([[0, y + 0.1, -0.165], [0.32, 0.07, 0.03], h])
  if (st.hair === 'bun' && !topped) parts.push([[0, y + 0.25, 0.07], [0.14, 0.12, 0.14], h])
  if (st.hair === 'spiky' && !topped) for (const x of [-0.09, 0, 0.09]) parts.push([[x, y + 0.24, -0.02 + x * 0.4], [0.08, 0.08, 0.08], h])
  // a tail down the back, held by a band
  if (st.hair === 'ponytail') parts.push([[0, y + 0.06, 0.17], [0.1, 0.08, 0.06], tone(h, 0.7)], [[0, y - 0.1, 0.19], [0.1, 0.26, 0.08], h])
  // to the jaw all round, with a straight fringe
  if (st.hair === 'bob') parts.push([[0, y - 0.04, 0.13], [0.34, 0.2, 0.05], h], [[-0.165, y - 0.02, -0.01], [0.04, 0.2, 0.26], h], [[0.165, y - 0.02, -0.01], [0.04, 0.2, 0.26], h], [[0, y + 0.11, -0.165], [0.32, 0.05, 0.03], h])
  // a big round cloud, wider than the head
  if (st.hair === 'afro') {
    parts.push([[0, y + 0.08, 0.04], [0.42, 0.3, 0.38], h], [[-0.19, y - 0.02, 0.03], [0.06, 0.2, 0.3], h], [[0.19, y - 0.02, 0.03], [0.06, 0.2, 0.3], h])
    if (!covered) parts.push([[0, y + 0.22, -0.01], [0.38, 0.1, 0.34], h])
  }
  if (st.hair === 'mohawk' && !topped) parts.push([[0, y + 0.23, -0.0], [0.08, 0.12, 0.34], h])
  // a side parting: the fringe swept to one side
  if (st.hair === 'side') parts.push([[0.05, y + 0.11, -0.165], [0.22, 0.06, 0.03], h], [[0.13, y + 0.06, -0.165], [0.06, 0.06, 0.03], h])
  // a tail either side, or one, held by bands
  if (st.hair === 'twintails' || st.hair === 'sidetail') {
    for (const k of st.hair === 'twintails' ? [-1, 1] : [-1]) {
      parts.push([[k * 0.2, y + 0.08, 0.05], [0.1, 0.06, 0.1], tone(h, 0.7)], [[k * 0.21, y - 0.08, 0.05], [0.08, 0.26, 0.08], h], [[k * 0.22, y - 0.23, 0.05], [0.06, 0.06, 0.06], h])
    }
  }
  // long and full, past the shoulders, the ends curling out
  if (st.hair === 'waves') {
    parts.push([[0, y - 0.14, 0.14], [0.38, 0.38, 0.07], h], [[-0.18, y - 0.06, 0.03], [0.05, 0.32, 0.22], h], [[0.18, y - 0.06, 0.03], [0.05, 0.32, 0.22], h])
    parts.push([[-0.2, y - 0.2, -0.03], [0.06, 0.07, 0.1], h], [[0.2, y - 0.2, -0.03], [0.06, 0.07, 0.1], h])
  }
  // two buns on top, one each side
  if (st.hair === 'buns' && !topped) parts.push([[-0.11, y + 0.24, 0.02], [0.12, 0.11, 0.12], h], [[0.11, y + 0.24, 0.02], [0.12, 0.11, 0.12], h])
  // one plait down over the right shoulder, in front of the chest, tied at the end
  if (st.hair === 'braid') {
    parts.push([[0.15, y - 0.04, -0.12], [0.07, 0.14, 0.07], h], [[0.13, y - 0.15, -0.16], [0.08, 0.09, 0.08], h], [[0.12, y - 0.24, -0.165], [0.075, 0.09, 0.075], h])
    parts.push([[0.13, y - 0.32, -0.16], [0.07, 0.08, 0.07], h], [[0.13, y - 0.38, -0.16], [0.06, 0.04, 0.06], tone(h, 0.7)])
  }
  // long hair with the top half tied back in a small knot
  if (st.hair === 'halfup') {
    parts.push([[0, y - 0.1, 0.13], [0.34, 0.3, 0.06], h], [[-0.165, y - 0.04, 0.03], [0.04, 0.26, 0.2], h], [[0.165, y - 0.04, 0.03], [0.04, 0.26, 0.2], h])
    parts.push([[0, y + 0.13, 0.18], [0.12, 0.1, 0.07], h])
  }
  // short curls: lumps on top and over the ears
  if (st.hair === 'curly') {
    if (!topped) for (const x of [-0.1, 0, 0.1]) parts.push([[x, y + 0.235, -0.03 + Math.abs(x) * 0.5], [0.1, 0.06, 0.1], h])
    parts.push([[-0.18, y + 0.1, -0.05], [0.05, 0.08, 0.08], h], [[0.18, y + 0.1, -0.05], [0.05, 0.08, 0.08], h], [[0, y + 0.12, -0.17], [0.26, 0.04, 0.03], h])
  }
  // combed up high at the front and back over the crown
  if (st.hair === 'quiff' && !topped) parts.push([[0, y + 0.22, -0.12], [0.3, 0.1, 0.12], h], [[0, y + 0.27, -0.14], [0.24, 0.05, 0.1], h])
  if (st.facial === 'goatee') parts.push([[0, y - 0.12, -0.17], [0.08, 0.06, 0.03], h])
  if (st.facial === 'mustache') parts.push([[0, y - 0.045, -0.168], [0.14, 0.03, 0.012], h])
  if (st.facial === 'beard' || st.facial === 'stubble') {
    // chin and jaw, below the mouth; stubble is a shadow of one
    const c = st.facial === 'beard' ? h : tone(look.skin, 0.78)
    const deep = st.facial === 'beard' ? 0.05 : 0.012
    parts.push([[0, y - 0.115, -0.15 - deep / 2 + 0.006], [0.3, 0.06, deep], c])
    parts.push([[-0.135, y - 0.06, -0.15 - deep / 2 + 0.006], [0.03, 0.12, deep], c], [[0.135, y - 0.06, -0.15 - deep / 2 + 0.006], [0.03, 0.12, deep], c])
    if (st.facial === 'beard') parts.push([[0, y - 0.045, -0.168], [0.14, 0.03, 0.012], h])
  }
  // Hats are sized to sit over the hair, never level with it: two faces in one plane flicker between their colours.
  // An afro is wider and taller than the head, so a hat is pulled down over it, bigger and higher.
  const afro = st.hair === 'afro'
  if (cap) {
    const c = tone(look.shirt, 0.8)
    if (afro) parts.push([[0, y + 0.25, 0.02], [0.44, 0.1, 0.44], c], [[0, y + 0.22, -0.26], [0.34, 0.03, 0.14], c])
    else parts.push([[0, y + 0.18, -0.02], [0.34, 0.1, 0.36], c], [[0, y + 0.135, -0.23], [0.33, 0.03, 0.14], c])
  }
  if (look.extra === 'beanie') {
    // a knitted hat with a folded band and a bobble
    const [hy, hz, hw] = afro ? [0.26, 0.02, 0.44] : [0.19, -0.02, 0.34]
    parts.push([[0, y + hy, hz], [hw, 0.14, hw + 0.02], st.accent], [[0, y + hy - 0.07, hz], [hw + 0.01, 0.05, hw + 0.03], tone(st.accent, 0.82)], [[0, y + hy + 0.1, hz], [0.08, 0.07, 0.08], tone(st.accent, 1.15)])
  }
  if (look.extra === 'bow') {
    // between two buns it sits in front of them, in the middle
    const [bx, by, bz] = st.hair === 'buns' ? [-0.05, y + 0.22, -0.1] : [0.07, y + (afro ? 0.3 : 0.22), -0.04]
    parts.push([[bx, by, bz], [0.08, 0.08, 0.05], '#e5484d'], [[bx + 0.1, by, bz], [0.08, 0.08, 0.05], '#e5484d'], [[bx + 0.05, by, bz - 0.005], [0.04, 0.05, 0.05], '#b8323a'])
  }
  // how high the hair reaches, and how far out at the sides, for what sits on or beside it
  const crown = st.hair === 'bald' ? 0.14 : st.hair === 'buzz' || st.hair === 'mohawk' ? 0.175 : afro ? 0.27 : 0.21
  const side = afro ? 0.22 : st.hair === 'waves' || st.hair === 'curly' ? 0.205 : st.hair === 'buzz' || st.hair === 'mohawk' || st.hair === 'bald' ? 0.15
    : st.hair === 'long' || st.hair === 'bob' || st.hair === 'halfup' ? 0.185 : 0.18
  if (look.extra === 'strawhat') {
    // a wide brim with a red band round the crown
    const [hy, hw] = afro ? [0.29, 0.44] : [0.21, 0.34]
    parts.push([[0, y + hy - 0.065, -0.02], [hw + 0.22, 0.03, hw + 0.22], '#e3c27a'], [[0, y + hy, -0.02], [hw, 0.1, hw], '#e3c27a'])
    parts.push([[0, y + hy - 0.03, -0.02], [hw + 0.01, 0.035, hw + 0.01], '#c0453a'])
  }
  if (look.extra === 'beret') {
    // flat, pulled over to the left, with a stalk on top
    const w = afro ? 0.46 : 0.38
    parts.push([[-0.05, y + crown + 0.025, -0.02], [w, 0.06, w - 0.02], st.accent], [[-0.05, y + crown + 0.07, -0.02], [0.03, 0.03, 0.03], tone(st.accent, 0.8)])
  }
  if (look.extra === 'bandana') {
    // a band round the forehead, knotted at the back
    const [w, z, d] = afro ? [0.45, 0.04, 0.42] : [0.38, -0.02, 0.36]
    parts.push([[0, y + 0.092, z], [w, 0.06, d], st.accent], [[0.07, y + 0.092, z + d / 2 + 0.02], [0.06, 0.06, 0.05], tone(st.accent, 0.8)])
    parts.push([[0.09, y + 0.03, z + d / 2 + 0.015], [0.05, 0.1, 0.02], tone(st.accent, 0.8)])
  }
  if (look.extra === 'headband') {
    // a thin band over the top, from ear to ear
    const ex = afro ? 0.235 : side === 0.15 ? 0.165 : 0.175
    const top = y + crown + 0.018
    parts.push([[0, top, -0.04], [ex * 2 - 0.02, 0.03, 0.05], st.accent])
    for (const k of [-1, 1]) parts.push([[k * ex, (top + y + 0.03) / 2, -0.04], [0.03, top - y - 0.03, 0.05], st.accent])
  }
  if (look.extra === 'hairclip') {
    // two clips above the left ear, the side the map sees
    parts.push([[-side - 0.012, y + 0.1, -0.07], [0.03, 0.025, 0.09], '#ffcf5a'], [[-side - 0.012, y + 0.05, -0.07], [0.03, 0.025, 0.09], '#e86f8a'])
  }
  if (look.extra === 'flower') {
    // over the left ear, the side the map sees: four petals round a yellow middle
    const cx = -side - 0.02
    parts.push([[cx, y + 0.1, -0.04], [0.05, 0.12, 0.05], '#f28bb0'], [[cx, y + 0.1, -0.04], [0.05, 0.05, 0.12], '#f28bb0'], [[cx - 0.005, y + 0.1, -0.04], [0.05, 0.06, 0.06], '#ffcf5a'])
  }
  if (look.extra === 'glasses') {
    // a square lens over each eye, joined by a bridge, with the eye drawn again in front of it, tinted as the glass
    // tints it. Boxes only, so the head stays one batch.
    const LENS = '#cfe3ef'
    for (const k of [-1, 1]) {
      parts.push([[k * 0.075, y + 0.02, -0.172], [0.105, 0.1, 0.01], LENS])
      parts.push([[k * 0.07, y + 0.02, -0.178], [0.05, 0.06, 0.01], EYE_GLASS])
    }
    parts.push([[0, y + 0.02, -0.172], [0.03, 0.02, 0.01], LENS])
  }
  if (look.extra === 'sunglasses') {
    parts.push([[-0.075, y + 0.02, -0.172], [0.12, 0.08, 0.012], '#16161c'], [[0.075, y + 0.02, -0.172], [0.12, 0.08, 0.012], '#16161c'])
    parts.push([[0, y + 0.045, -0.172], [0.06, 0.02, 0.012], '#16161c'])
  }
  if (look.extra === 'headset') {
    // over an afro: a wider band above the hair, straps down its sides and the cups outside it
    const ex = afro ? 0.235 : side > 0.2 ? 0.225 : 0.18
    parts.push([[0, y + (afro ? 0.29 : 0.2), -0.02], [ex * 2, 0.04, 0.06], '#2a2a33'], [[-ex, y, -0.02], [0.05, 0.11, 0.11], '#2a2a33'], [[ex, y, -0.02], [0.05, 0.11, 0.11], '#2a2a33'])
    if (afro) parts.push([[-ex, y + 0.155, -0.02], [0.03, 0.23, 0.04], '#2a2a33'], [[ex, y + 0.155, -0.02], [0.03, 0.23, 0.04], '#2a2a33'])
    parts.push([[-ex + (afro ? 0.03 : 0.035), y - 0.07, -0.12], [0.02, 0.02, 0.14], '#2a2a33'])
  }
  return parts
}

/** The head's boxes, as [centre, size, colour], for checking how they fit together. */
export const headBoxesForTest = (look: Look, st: Style) => head(0, look, st)
/** A standing figure's body as drawn, for checking the legs stay inside what hangs over them. */
export const standingBodyForTest = (look: Look, st: Style) => torso(0.48, 0.82, 0.4, look, st, true)

/** Upper body between heights `y0` and `y1`, `w` wide, front towards -z; `tails` hangs a long coat's tails below `y0`. */
function torso(y0: number, y1: number, w: number, look: Look, st: Style, tails = false) {
  const y = (y0 + y1) / 2
  const h = y1 - y0
  const front = -0.115
  if (isSwimwear(st.bottom)) {
    // bare, with a bikini top across the chest and straps over the shoulders
    const bare: Array<[V3, V3, string]> = [[[0, y, 0], [w, h, 0.22], look.skin]]
    if (st.bottom === 'bikini') {
      bare.push([[0, y1 - h * 0.38, 0], [w + 0.006, 0.07, 0.226], look.shirt])
      for (const k of [-1, 1]) bare.push([[k * 0.09, y1 - h * 0.14, front - 0.002], [0.03, h * 0.28, 0.01], look.shirt])
    }
    return bare
  }
  const body = st.top === 'jacket' || st.top === 'vest' || st.top === 'cardigan' ? st.accent : st.top === 'labcoat' ? COAT : look.shirt
  const parts: Array<[V3, V3, string]> = [[[0, y, 0], [w, h, 0.22], body]]
  // an open cardigan: the shirt (or dress) down the front, a ribbed hem and buttons
  if (st.top === 'cardigan') {
    parts.push([[0, y, front], [0.1, h, 0.01], look.shirt], [[0, y0 + 0.025, 0], [w + 0.01, 0.05, 0.23], tone(body, 0.85)])
    for (const k of [0.35, 0.65]) parts.push([[-0.065, y0 + h * k, front - 0.002], [0.025, 0.025, 0.01], tone(body, 0.7)])
  }
  // a blouse: a white collar with a bow at the neck
  if (st.top === 'bowshirt') {
    parts.push([[0, y1 - 0.02, front], [0.2, 0.04, 0.01], '#f4f4f0'])
    parts.push([[-0.035, y1 - 0.05, front - 0.004], [0.05, 0.04, 0.012], st.accent], [[0.035, y1 - 0.05, front - 0.004], [0.05, 0.04, 0.012], st.accent], [[0, y1 - 0.05, front - 0.006], [0.02, 0.03, 0.012], tone(st.accent, 0.8)])
  }
  // checks: bands round and down, in one colour
  if (st.top === 'plaid') {
    for (const k of [0.3, 0.7]) parts.push([[0, y0 + h * k, 0], [w + 0.006, 0.03, 0.226], st.accent])
    for (const x of [-w / 4, w / 4]) parts.push([[x, y, 0], [0.03, h - 0.004, 0.226], st.accent])
  }
  // a long white coat, open over the shirt, with lapels and pockets; its tails hang below the waist when standing, short
  // and deep enough that the legs swing inside them
  if (st.top === 'labcoat') {
    parts.push([[0, y1 - 0.08, front], [0.1, 0.16, 0.01], look.shirt])
    parts.push([[-0.06, y1 - 0.07, front - 0.004], [0.05, 0.12, 0.01], tone(COAT, 0.88)], [[0.06, y1 - 0.07, front - 0.004], [0.05, 0.12, 0.01], tone(COAT, 0.88)])
    for (const k of [-1, 1]) parts.push([[k * 0.11, y0 + 0.07, front], [0.08, 0.06, 0.01], tone(COAT, 0.9)])
    if (tails) parts.push([[0, y0 - 0.06, 0], [w + 0.02, 0.12, 0.3], COAT])
  }
  // a high collar round the neck, under the chin, and a ribbed hem
  if (st.top === 'turtleneck') parts.push([[0, y1 - 0.01, -0.02], [0.32, 0.06, 0.3], tone(body, 0.85)], [[0, y0 + 0.025, 0], [w + 0.01, 0.05, 0.23], tone(body, 0.85)])
  if (st.top === 'jacket') {
    // open jacket over a light shirt, with lapels
    parts.push([[0, y, front], [0.12, h, 0.01], '#eef0f2'], [[-0.07, y1 - 0.06, front - 0.004], [0.05, 0.1, 0.01], tone(body, 0.8)], [[0.07, y1 - 0.06, front - 0.004], [0.05, 0.1, 0.01], tone(body, 0.8)])
  }
  if (st.top === 'tie') parts.push([[0, y1 - 0.02, front], [0.2, 0.04, 0.01], '#f4f4f0'], [[0, y + 0.02, front - 0.002], [0.05, h * 0.75, 0.01], st.accent])
  if (st.top === 'hoodie') {
    // the hood down on the back, a pocket in front and the drawstrings
    parts.push([[0, y1 - 0.02, 0.13], [0.3, 0.12, 0.06], tone(body, 0.85)], [[0, y0 + 0.08, front], [0.24, 0.08, 0.01], tone(body, 0.85)])
    parts.push([[-0.04, y1 - 0.07, front], [0.02, 0.08, 0.01], '#f4f4f0'], [[0.04, y1 - 0.07, front], [0.02, 0.08, 0.01], '#f4f4f0'])
  }
  if (st.top === 'tee') parts.push([[0, y1 - 0.015, front], [0.14, 0.03, 0.01], tone(body, 0.8)])
  // knit: ribbed hem and neck, a band across the chest
  if (st.top === 'sweater') {
    parts.push([[0, y0 + 0.025, 0], [w + 0.01, 0.05, 0.23], tone(body, 0.82)], [[0, y1 - 0.015, front], [0.16, 0.03, 0.01], tone(body, 0.82)])
    parts.push([[0, y + 0.03, 0], [w + 0.006, 0.05, 0.226], st.accent])
  }
  // a collar either side of a short button placket
  if (st.top === 'polo') {
    parts.push([[-0.06, y1 - 0.02, front - 0.002], [0.08, 0.04, 0.012], tone(body, 0.85)], [[0.06, y1 - 0.02, front - 0.002], [0.08, 0.04, 0.012], tone(body, 0.85)])
    parts.push([[0, y1 - 0.08, front], [0.03, 0.1, 0.01], tone(body, 0.85)])
  }
  // a vest over the shirt: the shirt shows in a V at the neck
  if (st.top === 'vest') parts.push([[0, y1 - 0.06, front - 0.002], [0.1, 0.12, 0.01], look.shirt], [[0, y1 - 0.13, front - 0.002], [0.04, 0.04, 0.01], look.shirt])
  if (st.top === 'stripes') for (const k of [0.25, 0.5, 0.75]) parts.push([[0, y0 + h * k, 0], [w + 0.006, 0.035, 0.226], st.accent])
  return parts
}

const boxes = (parts: Array<[V3, V3, string]>, key: string) => parts.map(([p, sz, c], i) => <M key={`${key}${i}`} p={p} s={sz} c={c} />)

/**
 * A person facing -z at the origin, feet on y = 0, in office units; `scale` sizes it into the world
 * (positions stay in the parent's units). `drop` lengthens the seated shins below the feet, for seats
 * higher than an office chair. `seed` picks the hairstyle and clothes.
 */
export const Figure = memo(function Figure({ look, rig, seed, drop = 0, scale = 1, beach = false }: {
  look: Look; rig: Rig; seed: number; drop?: number; scale?: number
  /** Out on the island: more often in swimwear. */
  beach?: boolean
}) {
  const st = useMemo(() => styleFor(look, seed, beach), [seed, look.wardrobe, look.parts, beach])
  const sleeve = st.top === 'jacket' || st.top === 'cardigan' ? st.accent : st.top === 'labcoat' ? COAT : look.shirt
  // short sleeves on a tee, a polo, a striped top or a blouse, so the forearms show
  const forearm = st.top === 'tee' || st.top === 'polo' || st.top === 'stripes' || st.top === 'bowshirt' ? look.skin : sleeve
  // a skirt in the trousers' colour, a dress in the shirt's; bare legs below either, but a long skirt hides them
  const skirt = st.bottom === 'dress' ? look.shirt : look.pants
  const legs = st.bottom === 'pants' || st.bottom === 'longskirt' ? look.pants : look.skin
  // swimwear: bare arms and legs, trunks in the trousers' colour or a bikini in the shirt's
  const swim = isSwimwear(st.bottom)
  const suit = st.bottom === 'bikini' ? look.shirt : look.pants
  const arm = swim ? look.skin : sleeve
  const lower = swim ? look.skin : forearm
  rig.drop = drop
  rig.stride = strideOf(st)
  const scene = useThree((s) => s.scene)
  useLayoutEffect(() => (rig.root ? batchFigure(scene, rig.root) : undefined), [scene, rig])
  return (
    // it moves, so a `Merged` round it leaves it out
    <group ref={(g) => void (rig.root = g)} scale={scale} userData={LIVE}>
      <group ref={(g) => void (rig.detail = g)}>
        {/* seated at a desk or on a bench: thighs forward, hands reaching to the lap or keyboard */}
        <group ref={(g) => void (rig.seated = g)}>
          {swim
            ? <>
              {/* bare thighs, the trunks or bikini over the hips */}
              <M p={[0, 0.3, -0.16]} s={[0.34, 0.12, 0.34]} c={look.skin} />
              <M p={[0, 0.3, st.bottom === 'trunks' ? -0.08 : -0.05]} s={[0.35, 0.13, st.bottom === 'trunks' ? 0.19 : 0.13]} c={suit} />
            </>
            : st.bottom === 'pants'
            ? <M p={[0, 0.3, -0.16]} s={[0.34, 0.12, 0.34]} c={look.pants} />
            : <>
              {/* a skirt over the lap, its hem falling over the knees */}
              <M p={[0, 0.3, -0.17]} s={[0.38, 0.12, 0.38]} c={skirt} />
              <M p={[0, st.bottom === 'longskirt' ? 0.15 : 0.2, -0.37]} s={[0.38, st.bottom === 'longskirt' ? 0.22 : 0.1, 0.02]} c={skirt} />
            </>}
          {[-1, 1].map((k, i) => <M key={`s${k}`} r={(m) => void (rig.shins[i] = m)} p={[k * 0.09, (0.24 - drop) / 2, -SHIN_Z]} s={[0.12, 0.24 + drop, SHIN_D]} c={legs} />)}
          {[-1, 1].map((k, i) => (
            <group key={`f${k}`} ref={(g) => void (rig.feet[i] = g)} position={[k * 0.09, 0.035 - drop, -0.31]}>
              {boxes(shoe(look, st, [0.14, 0.07, 0.2], [0.12, SHIN_D]), 'f')}
            </group>
          ))}
          {boxes(torso(0.35, 0.69, 0.42, look, st), 't')}
          {[-1, 1].map((k) => (
            <group key={`a${k}`}>
              <M p={[k * 0.26, 0.58, -0.02]} s={[0.1, 0.18, 0.14]} c={arm} />
              <M p={[k * 0.26, 0.48, -0.15]} s={[0.1, 0.1, 0.22]} c={lower} />
              <M p={[k * 0.25, 0.48, -0.28]} s={[0.09, 0.08, 0.08]} c={look.skin} />
            </group>
          ))}
          {boxes(head(0.82, look, st), 'h')}
        </group>
        {/* standing: legs and arms hang from hips and shoulders so they can swing */}
        <group ref={(g) => void (rig.standing = g)} visible={false}>
          {[-1, 1].map((k, i) => (
            <group key={`l${k}`} ref={(g) => void (rig.legs[i] = g)} position={[k * HIP[0], HIP[1], HIP[2]]}>
              {/* under a long skirt only the feet show, stepping out from under the hem */}
              {st.bottom !== 'longskirt' && <M p={LEG[0]} s={LEG[1]} c={legs} />}
              {/* the trunks' legs, or a bikini's sides, swinging with the leg */}
              {swim && <M p={[0, st.bottom === 'trunks' ? -0.075 : -0.03, 0]} s={[0.16, st.bottom === 'trunks' ? 0.14 : 0.05, 0.18]} c={suit} />}
              <group position={[0, -0.405, -0.03]}>{boxes(shoe(look, st, [0.16, 0.07, 0.23], [LEG[1][0], LEG[1][2]]), 'f')}</group>
            </group>
          ))}
          {boxes(waist(look, st), 'w')}
          {boxes(torso(0.48, 0.82, 0.4, look, st, true), 't')}
          {[-1, 1].map((k, i) => (
            <group key={`r${k}`} ref={(g) => void (rig.arms[i] = g)} position={[k * 0.25, 0.8, 0]}>
              <M p={[0, -0.09, 0]} s={[0.1, 0.18, 0.13]} c={arm} />
              <M p={[0, -0.26, 0]} s={[0.1, 0.16, 0.12]} c={lower} />
              <M p={[0, -0.38, 0]} s={[0.09, 0.08, 0.1]} c={look.skin} />
              {/* a mug in the right hand, held out in front */}
              {k === 1 && (
                <group ref={(g) => void (rig.mug = g)} position={[0, -0.4, -0.1]} visible={false}>
                  <M p={[0, 0, 0]} s={[0.1, 0.12, 0.1]} c="#f5f5f0" />
                  <M p={[0.065, 0, 0]} s={[0.03, 0.06, 0.04]} c="#f5f5f0" />
                </group>
              )}
            </group>
          ))}
          {boxes(head(0.96, look, st), 'h')}
        </group>
      </group>
    </group>
  )
})

/**
 * Puts a figure where its walker is: seated or standing, legs swinging by how far it walked this frame.
 * `lift` raises someone seated higher than a chair (a sofa), shins stretched down to the floor.
 */
export function pose(rig: Rig, w: Walker & { phase: number }, seated: boolean, moved: number, y: number, dt: number, lift = 0) {
  const root = rig.root
  if (!root || !rig.seated || !rig.standing) return
  rig.seated.visible = seated
  rig.standing.visible = !seated
  // turn smoothly, the short way round
  let turn = w.heading - root.rotation.y
  turn = Math.atan2(Math.sin(turn), Math.cos(turn))
  root.rotation.y += seated ? turn : turn * Math.min(1, TURN * dt)
  w.phase = moved > 0 ? w.phase + moved * STRIDE : 0
  const swing = moved > 0 ? Math.sin(w.phase) : 0
  rig.legs.forEach((l, i) => l && (l.rotation.x = swing * LEG_SWING * rig.stride * (i ? -1 : 1)))
  rig.arms.forEach((a, i) => a && (a.rotation.x = swing * 0.45 * (i ? 1 : -1)))
  root.position.set(w.x, y + (seated ? lift : 0) + Math.abs(swing) * 0.03, w.z)
  const reach = rig.drop + (seated ? lift : 0)
  rig.shins.forEach((s) => s && (s.position.y = (0.24 - reach) / 2, s.scale.y = 0.24 + reach))
  rig.feet.forEach((f) => f && (f.position.y = 0.035 - reach))
}

// ---------------------------------------------------------------- far away

/**
 * Zoomed out past this, people on the island are drawn as a few boxes each (`farParts`), all of them in one instanced
 * mesh; zoomed back in past `NEAR_ZOOM` they are drawn in full again. Two thresholds, so a zoom resting on one doesn't
 * flicker between the two. A figure takes some thirty meshes, and three.js's cost goes by meshes, not pixels.
 */
export const FAR_ZOOM = 9
export const NEAR_ZOOM = 10

/** Whether people are drawn far away at `zoom`, given whether they were last frame. */
export const farAway = (zoom: number, was: boolean) => (was ? zoom < NEAR_ZOOM : zoom < FAR_ZOOM)

/** One box of a far figure: its colour, and where it is and how big standing and seated (null: not there). */
export interface FarPart {
  c: string
  stand: [V3, V3] | null
  sit: [V3, V3] | null
}

/** How many boxes a far figure is drawn with, each in the same slot every time. */
export const FAR_PARTS = 5

/**
 * A figure as `FAR_PARTS` boxes, in `Figure`'s units and colours: legs (seated: shins, `drop` longer), lap, body with
 * the arms, head, and the hair or hat on top.
 */
export function farParts(look: Look, st: Style, drop = 0): FarPart[] {
  const swim = isSwimwear(st.bottom)
  const skirt = st.bottom === 'dress' ? look.shirt : look.pants
  const lower = swim ? look.skin : st.bottom === 'pants' ? look.pants : skirt
  const body = swim ? (st.bottom === 'bikini' ? look.shirt : look.skin)
    : st.top === 'jacket' || st.top === 'vest' || st.top === 'cardigan' ? st.accent : st.top === 'labcoat' ? COAT : look.shirt
  const top = look.extra === 'cap' ? tone(look.shirt, 0.8)
    : look.extra === 'beanie' || look.extra === 'beret' ? st.accent
    : look.extra === 'strawhat' ? '#e3c27a'
    : st.hair === 'bald' ? null : look.hair
  return [
    { c: lower, stand: [[0, 0.23, -0.01], [0.36, 0.46, 0.2]], sit: [[0, (0.24 - drop) / 2, -SHIN_Z], [0.3, 0.24 + drop, SHIN_D]] },
    { c: lower, stand: null, sit: [[0, 0.3, -0.16], [0.34, 0.12, 0.34]] },
    { c: body, stand: [[0, 0.65, 0], [0.6, 0.34, 0.22]], sit: [[0, 0.52, 0], [0.62, 0.34, 0.22]] },
    { c: look.skin, stand: [[0, 0.96, -0.02], [0.3, 0.28, 0.28]], sit: [[0, 0.82, -0.02], [0.3, 0.28, 0.28]] },
    { c: top ?? look.skin, stand: top ? [[0, 1.13, 0], [0.34, 0.1, 0.34]] : null, sit: top ? [[0, 0.99, 0], [0.34, 0.1, 0.34]] : null },
  ]
}

const FAR_BOX = new THREE.BoxGeometry()
const NOWHERE = new THREE.Matrix4().makeScale(0, 0, 0)

/** Whether `o` and everything holding it are shown: one a Fade has hidden or dropped isn't. */
function shown(o: THREE.Object3D | null) {
  if (!o) return false
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false
  return true
}

/**
 * Each frame, after the figures are posed: far away, hides every figure's detail and puts its boxes (`parts[i]`) in
 * slots i * FAR_PARTS on of `mesh` where the figure stands, seated or standing as it is posed; near, shows the detail
 * and hides `mesh`.
 */
export function placeFar(mesh: THREE.InstancedMesh, rigs: Rig[], parts: FarPart[][], far: boolean) {
  mesh.visible = far
  if (!far) {
    for (const rig of rigs) if (rig.detail) rig.detail.visible = true
    return
  }
  const at = new THREE.Matrix4()
  const box = new THREE.Matrix4()
  // the boxes go in the mesh's parent's space
  const back = new THREE.Matrix4()
  if (mesh.parent) back.copy(mesh.parent.matrixWorld).invert()
  rigs.forEach((rig, i) => {
    if (rig.detail) rig.detail.visible = false
    const on = shown(rig.root)
    if (on) rig.root!.updateWorldMatrix(true, false)
    const seated = !!rig.seated?.visible
    parts[i].forEach((part, k) => {
      const where = seated ? part.sit : part.stand
      if (!on || !where) return mesh.setMatrixAt(i * FAR_PARTS + k, NOWHERE)
      box.makeScale(...where[1]).setPosition(...where[0])
      mesh.setMatrixAt(i * FAR_PARTS + k, at.multiplyMatrices(back, rig.root!.matrixWorld).multiply(box))
    })
  })
  mesh.instanceMatrix.needsUpdate = true
}

/** The figures in `parts` as boxes, for `placeFar`: colours are set here, places there. */
/** The share of people sitting on the end of the pier who fish there. */
const FISHING_SHARE = 0.6
/** A fishing rod: how long, how steeply it is held up from the hands, and its colour; the line's. */
const ROD_LENGTH = 2.2
const ROD_RISE = 0.6
const ROD = '#6b4a2e'
const LINE = '#e8eef4'

/** Whether the one at `i` fishes, sitting on the end of the pier. */
const fishing = (p: Townsfolk, i: number) => p.mode === 'sitting' && !p.home && p.seat?.top !== undefined && hash(i, 41) < FISHING_SHARE

/** Every fishing rod and its line, two to a person, all in one draw; nobody's shown but those fishing (`placeRods`). */
function Rods({ count, bind }: { count: number; bind: (m: THREE.InstancedMesh | null) => void }) {
  const material = useMemo(() => toonInstanced(), [])
  useEffect(() => () => material.dispose(), [material])
  const ref = (m: THREE.InstancedMesh | null) => {
    bind(m)
    if (!m) return
    const c = new THREE.Color()
    for (let i = 0; i < count; i++) {
      m.setColorAt(i * 2, c.set(ROD))
      m.setColorAt(i * 2 + 1, c.set(LINE))
      m.setMatrixAt(i * 2, HIDDEN)
      m.setMatrixAt(i * 2 + 1, HIDDEN)
    }
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  }
  // they go wherever people sit, so never left out as off screen
  return <instancedMesh key={count} ref={ref} args={[UNIT, material, count * 2]} frustumCulled={false} castShadow userData={LIVE} />
}

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0)
const rodScratch = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), v: new THREE.Vector3(), s: new THREE.Vector3(), d: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) }

/**
 * The rod of the one at `i`, held out over the water from where they sit, its tip bobbing a little, and its line
 * hanging from the tip down to the sea; hidden unless `on`.
 */
function placeRod(mesh: THREE.InstancedMesh, i: number, on: boolean, root: THREE.Object3D | null, heading: number, t: number) {
  if (!on || !root) {
    mesh.setMatrixAt(i * 2, HIDDEN)
    mesh.setMatrixAt(i * 2 + 1, HIDDEN)
    return
  }
  const { m, q, v, s, d, up } = rodScratch
  const rise = ROD_RISE + Math.sin(t * 1.3 + i) * 0.05
  // forward, as they face, and up at the rod's slant
  const fx = -Math.sin(heading), fz = -Math.cos(heading)
  d.set(fx * Math.cos(rise), Math.sin(rise), fz * Math.cos(rise))
  const base = v.set(root.position.x + fx * 0.3 * OFFICE_SCALE, root.position.y + 0.42 * OFFICE_SCALE, root.position.z + fz * 0.3 * OFFICE_SCALE)
  const [bx, by, bz] = [base.x, base.y, base.z]
  q.setFromUnitVectors(up, d)
  m.compose(v.set(bx + d.x * ROD_LENGTH / 2, by + d.y * ROD_LENGTH / 2, bz + d.z * ROD_LENGTH / 2), q, s.set(0.06, ROD_LENGTH, 0.06))
  mesh.setMatrixAt(i * 2, m)
  const [tx, ty, tz] = [bx + d.x * ROD_LENGTH, by + d.y * ROD_LENGTH, bz + d.z * ROD_LENGTH]
  const drop = Math.max(0.1, ty - SEA_LEVEL)
  m.compose(v.set(tx, ty - drop / 2, tz), q.identity(), s.set(0.05, drop, 0.05))
  mesh.setMatrixAt(i * 2 + 1, m)
}

function FarCrowd({ parts, bind }: { parts: FarPart[][]; bind: (m: THREE.InstancedMesh | null) => void }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const count = parts.length * FAR_PARTS
  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    const c = new THREE.Color()
    parts.forEach((ps, i) => ps.forEach((p, k) => {
      mesh.setColorAt(i * FAR_PARTS + k, c.set(p.c))
      mesh.setMatrixAt(i * FAR_PARTS + k, NOWHERE)
    }))
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.instanceMatrix.needsUpdate = true
  }, [parts])
  if (!count) return null
  return (
    <instancedMesh
      key={count} ref={(m) => void ((ref.current = m), bind(m))} args={[FAR_BOX, toon('#ffffff'), count]}
      castShadow receiveShadow frustumCulled={false} visible={false} raycast={() => null}
    />
  )
}

const rand = (a: number, b: number) => a + Math.random() * (b - a)
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)]

// ---------------------------------------------------------------- in the office

export interface CrewMember {
  id: string
  look: Look
  /** Working on something: stays at (or goes back to) the desk. */
  busy: boolean
}

/** Where idle people can go besides wandering, in office units; empty when the room has none. */
export interface Amenities {
  /** Sofa seats: where to sit, which way to face, and the way in from the open floor (walked in this order). */
  sofa: Array<{ at: P; heading: number; way: P[] }>
  /** Where to stand for a coffee or a cup of water, facing the machine, and the way in from the open floor if it is tucked away. */
  coffee: Array<{ at: P; heading: number; way?: P[] }>
}

const NO_AMENITIES: Amenities = { sofa: [], coffee: [] }

/** What an idle person is up to. */
type Act = 'wander' | 'chat' | 'sofa' | 'coffee' | 'daze'
type Mode = 'seated' | 'walking' | 'standing' | 'lounging'

interface Worker extends Avoider {
  phase: number
  mode: Mode
  /** Seconds until the next decision. */
  wait: number
  /** Heading home to sit down. */
  home: boolean
  /** Retry a blocked return to the desk; unrelated activities never delay new work. */
  retry: number
  act: Act
  /** Chatting: who with. */
  partner: string | null
  /** Chatting: walked over to the other, rather than waited. */
  lead: boolean
  /** Sofa seat or coffee spot held, by index. */
  spot: number
  /** Seconds into the current act, for gestures and bubbles. */
  t: number
  /** Distance walked in the last step, for the stride. */
  moved: number
}

/** Height of a sofa seat over a chair's, in office units: someone on it sits this much higher. */
const SOFA_LIFT = 0.36 - 0.23
/** Where a seated figure's shins hang, in front of where they sit, and how deep they are. */
const SHIN_Z = 0.28
const SHIN_D = 0.12
/**
 * How far in front of where someone sits the backs of their shins hang: a seat's front edge must be no further out
 * than this, or their legs go down into it.
 */
export const SHIN_REACH = SHIN_Z - SHIN_D / 2
/** How far apart two people stand to talk. */
const TALK_GAP = 0.8
/** The room each person keeps about them, in office units: a shoulder's width either side, so nobody walks through anyone. */
const OFFICE_GAP = 0.8
/** On their feet, so in others' way: at a desk or on the sofa they are out of it. */
const afoot = (w: Worker) => w.mode === 'walking' || w.mode === 'standing'

/** A speech bubble (`kind` 'talk') or a thought bubble ('think'), turned to the camera; placed per frame. */
function Bubble({ bind, kind }: { bind: (g: THREE.Group | null) => void; kind: 'talk' | 'think' }) {
  const think = kind === 'think'
  const body = think ? '#eef1f6' : '#ffffff'
  return (
    <group ref={bind} visible={false} rotation={[0, Math.PI / 4, 0]}>
      <M p={[0, 0, 0]} s={[0.8, 0.44, 0.06]} c={body} shadow={false} />
      {think
        ? [<M key="a" p={[-0.3, -0.32, 0]} s={[0.14, 0.14, 0.06]} c={body} shadow={false} />, <M key="b" p={[-0.4, -0.47, 0]} s={[0.09, 0.09, 0.06]} c={body} shadow={false} />]
        : <M p={[-0.2, -0.28, 0]} s={[0.16, 0.13, 0.06]} c={body} shadow={false} />}
      {[-0.2, 0, 0.2].map((x) => <M key={x} p={[x, 0, 0.035]} s={[0.1, 0.1, 0.02]} c="#4a4f5c" shadow={false} />)}
    </group>
  )
}

/** One office's idle life: its room, where people can go, and everyone's state, kept while the office is closed. */
interface OfficeSim {
  plan: OfficePlan
  grid: ReturnType<typeof officeGrid>
  spots: P[]
  amenities: Amenities
  states: Map<string, Worker>
}

/**
 * Moves everyone in an office on by `dt` seconds: decisions and walking only, nothing drawn, so a closed
 * office can be caught up cheaply when it opens again.
 */
function tick(sim: OfficeSim, crewNow: CrewMember[], dt: number) {
  const { plan, grid, spots, amenities, states } = sim
  // seats and spots already held, so two people never go for the same one
  const held = (act: Act) => new Set([...states.values()].filter((o) => o.act === act).map((o) => o.spot))
  // everyone here now, to keep out of each other's way
  const about = crewNow.flatMap((c) => states.get(c.id) ?? [])
  const visible = () => true
  // only someone with a desk goes and works at it; anyone without one (a visitor, or past the room's desks) stays about
  const atWork = (j: number) => crewNow[j].busy && !!plan.seats[j]
  beginAvoidance(about)
  coordinateTraffic(about, grid, OFFICE_GAP, visible,
    (w) => w.mode === 'standing' && !w.home && !crewNow.some((c, j) => atWork(j) && states.get(c.id) === w),
    (w) => {
      const partner = w.partner ? states.get(w.partner) : undefined
      if (partner) { partner.partner = null; partner.act = 'wander'; partner.wait = Math.min(partner.wait, 1) }
      w.partner = null
      w.act = 'wander'
      w.spot = -1
      w.mode = 'walking'
    })
  /** Somewhere on the open floor nobody else is standing on or going to; null when the few tried are all taken. */
  const openFloor = (me: Worker) => openSpot(() => pick(spots), about, me, OFFICE_GAP * 1.5, visible)
  /** Nobody else (but `besides`) is standing at `at`, or on their way there. */
  const open = (me: Worker, at: P, besides?: Worker) => !spotTaken(about, me, at, OFFICE_GAP * 1.5, (q) => q !== besides)
  crewNow.forEach((c, i) => {
    const seat: P | undefined = plan.seats[i]
    const busy = atWork(i)
    // the walkway cell just behind the chair, where people stand up into and sit down from
    const aisle: P | null = seat ? [seat[0], seat[1] + 0.7] : null
    let w = states.get(c.id)
    if (!w) {
      // everyone starts at their desk, or without one somewhere on the open floor; idle people get up at different times
      const [x, z] = seat ?? [plan.entrance.x, plan.entrance.z]
      w = { x, z, route: [], heading: 0, phase: 0, moved: 0, mode: seat ? 'seated' : 'standing', wait: rand(0.6, 5), home: false, retry: 0, act: 'wander', partner: null, lead: false, spot: -1, t: 0, ...UNHINDERED }
      states.set(c.id, w)
      about.push(w)
      const floor = seat ? null : openFloor(w)
      if (floor) [w.x, w.z] = floor
    }
    const me = w
    /** Off the sofa, or away from a tucked-away coffee machine, first: by the way in backwards. */
    const leaving = (): P[] => {
      if (me.mode === 'lounging' && amenities.sofa[me.spot]) return [...amenities.sofa[me.spot].way].reverse()
      const cup = me.act === 'coffee' && me.mode === 'standing' ? amenities.coffee[me.spot] : undefined
      return cup?.way ? [...cup.way].reverse() : []
    }
    const stopAct = () => {
      // whoever was chatting with this one stops too
      if (me.act === 'chat' && me.partner) {
        const o = states.get(me.partner)
        if (o && o.act === 'chat' && o.partner === c.id) {
          o.act = 'wander'
          o.partner = null
          if (o.mode === 'standing') o.wait = Math.min(o.wait, rand(0.3, 1.2))
        }
      }
      me.act = 'wander'
      me.partner = null
      me.spot = -1
    }
    const goHome = () => {
      if (!seat || !aisle) return
      me.yielding = null
      const out = leaving()
      stopAct()
      me.route = [...out, ...walkingRoute(grid, out.length ? out[out.length - 1] : [me.x, me.z], aisle, about, me, OFFICE_GAP, visible, i, false), seat]
      me.mode = 'walking'
      me.home = true
    }
    const walkTo = (to: P, act: Act) => {
      me.yielding = null
      const out = leaving()
      stopAct()
      me.route = [...out, ...walkingRoute(grid, out.length ? out[out.length - 1] : [me.x, me.z], to, about, me, OFFICE_GAP, visible, i, act === 'wander' || act === 'daze')]
      me.act = act
      me.mode = 'walking'
      me.home = false
    }
    /** Picks what to do next, standing somewhere (or on the sofa) with nothing to do. */
    const next = () => {
      if (seat && Math.random() < 0.2) return goHome()
      const r = Math.random()
      // someone else idle and standing about, to go and talk to
      const others = crewNow.filter((o, j) => {
        const s = states.get(o.id)
        return o.id !== c.id && !atWork(j) && s && s.mode === 'standing' && s.act === 'wander'
      })
      const sofa = amenities.sofa.map((_, k) => k).filter((k) => !held('sofa').has(k))
      const coffee = amenities.coffee.map((_, k) => k).filter((k) => !held('coffee').has(k))
      if (r < 0.3 && others.length) {
        const o = pick(others)
        const s = states.get(o.id) as Worker
        // stand beside them as seen on screen (along x - z), so neither hides the other; on our side
        const side = me.x - me.z > s.x - s.z ? 1 : -1
        const off = (TALK_GAP / Math.SQRT2) * side
        const to: P = [s.x + off, s.z - off]
        // somewhere free beside them: not where anyone else stands
        if (!open(me, to, s)) return void (me.wait = rand(0.5, 1.5))
        walkTo(to, 'chat')
        if (!me.route.length) return stopAct()
        // the grid gets us near; the last step to the exact spot, when it is open floor
        if (isFree(grid, Math.round((to[0] - grid.x0) / grid.step), Math.round((to[1] - grid.z0) / grid.step))) me.route.push(to)
        me.partner = o.id
        me.lead = true
        // the other waits where they are
        s.act = 'chat'
        s.partner = c.id
        s.lead = false
        s.wait = 30
        return
      }
      // nobody standing in the way in to it, or at the machine
      const seats = sofa.filter((k) => open(me, amenities.sofa[k].way.at(-1) as P))
      if (r < 0.5 && seats.length) {
        const k = pick(seats)
        const place = amenities.sofa[k]
        walkTo(place.way[0], 'sofa')
        me.route.push(...place.way, place.at)
        me.spot = k
        return
      }
      const cups = coffee.filter((k) => open(me, amenities.coffee[k].at))
      if (r < 0.7 && cups.length) {
        const k = pick(cups)
        const cup = amenities.coffee[k]
        walkTo(cup.way?.[0] ?? cup.at, 'coffee')
        me.route.push(...(cup.way ?? []), cup.at)
        me.spot = k
        return
      }
      const floor = openFloor(me)
      // nowhere free to go: stay a while longer
      if (!floor) return void (me.wait = rand(1, 3))
      walkTo(floor, r < 0.85 ? 'daze' : 'wander')
    }
    /** Cancel an obstructed activity; a required return to the desk retries after a short wait. */
    const cantGetThere = () => {
      me.yielding = null
      if (me.home) {
        me.route = []
        me.mode = 'standing'
        me.home = false
        me.wait = me.retry = rand(1, 2)
        return
      }
      // anywhere on the floor will do: stop here, and arrive
      if (me.act === 'wander' || me.act === 'daze') {
        me.route = []
        return
      }
      // somebody at the sofa, the machine or beside whoever they were going to talk to: give it up
      stopAct()
      me.route = []
      me.mode = 'standing'
      me.wait = rand(0.5, 1.5)
      me.t = 0
    }

    me.moved = 0
    {
      me.wait -= dt
      me.retry = Math.max(0, me.retry - dt)
      me.t += dt
      if (me.mode === 'seated' && aisle) {
        const floor = !busy && me.wait <= 0 ? openFloor(me) : null
        // nowhere free on the floor: stay sat a while longer
        if (!busy && me.wait <= 0 && !floor) me.wait = rand(2, 5)
        if (floor) {
          // stand up and head somewhere
          me.route = [aisle]
          me.mode = 'walking'
          me.home = false
          me.act = 'wander'
          me.route.push(...walkingRoute(grid, aisle, floor, about, me, OFFICE_GAP, visible, i, true))
        }
      } else if (busy && !me.home && me.retry <= 0) {
        // work came in: go straight back
        goHome()
      } else if (me.mode === 'walking') {
        // round everyone else, but straight up to whoever they are going to talk to
        const to = me.act === 'chat' && me.partner ? states.get(me.partner) ?? null : null
        me.moved = walkAround(about, me, grid, SPEED * dt, dt, OFFICE_GAP, visible, to)
        if (me.blocked) {
          me.blocked = false
          cantGetThere()
        }
        if (me.mode === 'walking' && !me.route.length && !me.yielding) {
          me.t = 0
          if (me.home) {
            me.mode = 'seated'
            me.heading = 0
            me.wait = busy ? 0 : rand(4, 10)
          } else if (me.act === 'sofa') {
            me.mode = 'lounging'
            me.heading = amenities.sofa[me.spot].heading
            me.wait = rand(8, 16)
          } else {
            me.mode = 'standing'
            if (me.act === 'coffee') {
              me.heading = amenities.coffee[me.spot].heading
              me.wait = rand(6, 10)
            } else if (me.act === 'daze') {
              me.heading = rand(-Math.PI, Math.PI)
              me.wait = rand(5, 10)
            } else if (me.act === 'chat') {
              const o = me.partner ? states.get(me.partner) : undefined
              if (o && o.act === 'chat' && o.partner === c.id) {
                // face each other and talk a while
                me.heading = headingOf(o.x - me.x, o.z - me.z)
                o.heading = headingOf(me.x - o.x, me.z - o.z)
                me.wait = o.wait = rand(5, 9)
                o.t = 0
              } else {
                stopAct()
                me.wait = rand(1, 3)
              }
            } else me.wait = rand(1.5, 4)
          }
        }
      } else if (me.mode === 'standing' || me.mode === 'lounging') {
        const o = me.act === 'chat' && me.partner ? states.get(me.partner) : undefined
        // the one we were waiting for gave up
        if (me.act === 'chat' && !(o && o.act === 'chat' && o.partner === c.id)) {
          stopAct()
          me.wait = Math.min(me.wait, rand(0.5, 1.5))
        }
        // standing on top of someone, with nowhere to be eased to: move off
        if (me.blocked) {
          me.blocked = false
          me.wait = 0
        }
        if (me.wait <= 0) next()
      }
    }
  })
  // anyone still too close is eased apart, taking a step for it
  separate(about, grid, OFFICE_GAP, dt, visible, (w, d) => (w.moved += d), afoot)
}

/** Runs an office for `seconds`, handing `each` everyone (in `crew`'s order) after every step: for tests. */
export function officeForTest(plan: OfficePlan, crew: CrewMember[], seconds: number, each: (people: Array<Pick<Worker, 'x' | 'z' | 'mode' | 'act' | 'home'>>) => void, amenities = NO_AMENITIES) {
  const grid = officeGrid(plan)
  const sim: OfficeSim = { plan, grid, spots: freeCells(grid).map(([x, z]) => cellPos(grid, x, z)), amenities, states: new Map() }
  for (let t = 0; t < seconds; t += 0.1) {
    tick(sim, crew, 0.1)
    each(crew.flatMap((c) => sim.states.get(c.id) ?? []))
  }
}

/** The room each person keeps about them in an office, for tests. */
export const OFFICE_GAP_FOR_TEST = OFFICE_GAP

/** Offices' idle state by company, so people carry on from where they were when it opens again. */
const sims = new Map<string, { seed: number; sim: OfficeSim; closedAt: number }>()
/** At most this long of a closed office is caught up on opening; past that it looks the same anyway. */
const CATCH_UP = 120
/** Step used to catch up, in seconds: coarse, nobody is watching. */
const CATCH_STEP = 0.2

/**
 * Everyone in an opened office, in office units. Busy people work at their desks. Idle people get up after
 * a while and walk about; between walks they stop to chat with someone else who is idle, sit on the sofa,
 * have a coffee or just stand and stare, and now and then sit back down at their desk for a bit. What they
 * are up to outlives the office: closed, it waits, and on opening again the time away is caught up (up to
 * `CATCH_UP` seconds) without drawing.
 */
export function OfficeCrew({ teamId, seed, plan, crew, floor, amenities = NO_AMENITIES }: {
  /** Whose office, and the seed its room was laid out with: the state is kept across openings while both stay the same. */
  teamId: string
  seed: number
  plan: OfficePlan
  crew: CrewMember[]
  floor: number
  amenities?: Amenities
}) {
  const sim = useMemo(() => {
    const kept = sims.get(teamId)
    if (kept && kept.seed === seed) {
      // carry on where they were, then catch up on the time the office was closed
      kept.sim.amenities = amenities
      if (!calm && kept.closedAt) {
        const gone = Math.min((performance.now() - kept.closedAt) / 1000, CATCH_UP)
        for (let t = 0; t < gone; t += CATCH_STEP) tick(kept.sim, crew, CATCH_STEP)
      }
      kept.closedAt = 0
      return kept.sim
    }
    const grid = officeGrid(plan)
    const fresh: OfficeSim = { plan, grid, spots: freeCells(grid).map(([x, z]) => cellPos(grid, x, z)), amenities, states: new Map() }
    sims.set(teamId, { seed, sim: fresh, closedAt: 0 })
    return fresh
    // the room, its amenities and the seed all come from the same layout
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamId, seed])
  useEffect(() => {
    const kept = sims.get(teamId)
    if (kept?.sim === sim) kept.closedAt = 0
    return () => {
      if (kept?.sim === sim) kept.closedAt = performance.now()
    }
  }, [teamId, sim])
  const rigs = useRef(new Map<string, Rig>())
  const bubbles = useRef(new Map<string, { talk: THREE.Group | null; think: THREE.Group | null }>())
  const latest = useRef(crew)
  latest.current = crew
  const tag = useMemo(() => new THREE.Vector3(), [])

  const rigOf = (id: string) => rigs.current.get(id) ?? (rigs.current.set(id, newRig()).get(id) as Rig)
  const bubblesOf = (id: string) => bubbles.current.get(id) ?? (bubbles.current.set(id, { talk: null, think: null }).get(id) as { talk: null; think: null })

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, MAX_FRAME)
    const crewNow = latest.current
    const states = sim.states
    // with reduced motion nobody moves, but everyone still gets a place
    if (calm) tick(sim, crewNow, 0)
    else inSteps(dt, (step) => tick(sim, crewNow, step))
    crewNow.forEach((c) => {
      const me = states.get(c.id)
      if (!me) return
      const moved = me.moved
      const rig = rigOf(c.id)
      const seated = me.mode === 'seated' || me.mode === 'lounging'
      pose(rig, me, seated, moved, floor, dt, me.mode === 'lounging' ? SOFA_LIFT : 0)
      // what the hands and the bubbles show
      const partner = me.act === 'chat' && me.partner ? states.get(me.partner) : undefined
      const talking = me.mode === 'standing' && !!partner && partner.mode === 'standing' && partner.partner === c.id
      // the two take turns, about a second and a half each
      const speaking = talking && (Math.floor(me.t / 1.5) % 2 === 0) === me.lead
      const sipping = me.mode === 'standing' && me.act === 'coffee'
      const dazing = me.mode === 'standing' && me.act === 'daze'
      if (rig.mug) rig.mug.visible = sipping
      if (!calm && rig.arms[1] && sipping) rig.arms[1].rotation.x = me.t % 3 < 0.9 ? 1.9 : 0.9
      if (!calm && rig.arms[0] && speaking) rig.arms[0].rotation.x = 0.5 + Math.sin(me.t * 6) * 0.35
      // standing and staring: turning slowly to look one way, then the other
      if (!calm && dazing) me.heading += Math.sin(me.t * 0.6) * 0.25 * dt
      const b = bubblesOf(c.id)
      for (const [g, on] of [[b.talk, speaking], [b.think, dazing]] as const) {
        if (!g) continue
        g.visible = on
        // clear above the name tag, a little to the right of the screen
        if (on) g.position.set(me.x + 0.25, floor + 2.55 + Math.sin(me.t * 3) * 0.03, me.z - 0.25)
      }
      if (c.id === followed.crew && rig.root) {
        rig.root.getWorldPosition(followed.at)
        followed.seen = true
      }
      // the name tag follows, a little higher over someone standing
      if (rig.root) {
        rig.root.updateWorldMatrix(true, false)
        tag.set(0, seated ? TAG_SEATED : TAG_STANDING, 0)
        rig.root.localToWorld(tag)
        anchors.set(`fusion-crew-${c.id}`, [tag.x, tag.y, tag.z])
      }
    })
  })

  return (
    <>
      {crew.map((c) => (
        <group key={c.id}>
          <Figure look={c.look} rig={rigOf(c.id)} seed={c.look.style ?? seedOf(c.id)} />
          <Bubble kind="talk" bind={(g) => void (bubblesOf(c.id).talk = g)} />
          <Bubble kind="think" bind={(g) => void (bubblesOf(c.id).think = g)} />
        </group>
      ))}
    </>
  )
}

// ---------------------------------------------------------------- on the island

const SKIN = ['#f1c7a5', '#e0ac85', '#c68b62', '#8d5a3c', '#f6d7bd']
const HAIR = ['#2a2018', '#5a3a24', '#9a6a3a', '#d8b26a', '#1c1c24', '#b04a2a', '#c9c9cf']
const SHIRT = ['#e85d4a', '#3f7fd0', '#f2c14e', '#4fae6a', '#f0f0f0', '#8a5cc8', '#ef8fb0', '#2f9c9c']
const PANTS = ['#34405a', '#4a4a52', '#6b5642', '#2f3e6b', '#c8b48a']

export const lookOf = (i: number): Look => ({
  skin: SKIN[Math.floor(hash(i, 1) * SKIN.length)],
  hair: HAIR[Math.floor(hash(i, 2) * HAIR.length)],
  shirt: SHIRT[Math.floor(hash(i, 3) * SHIRT.length)],
  pants: PANTS[Math.floor(hash(i, 4) * PANTS.length)],
  // a few in glasses or a hat
  extra: hash(i, 8) < 0.2 ? 'glasses' : hash(i, 8) < 0.3 ? 'cap' : hash(i, 8) < 0.38 ? 'strawhat' : 'none',
  wardrobe: 2,
})

/** Height of a bench seat's top, in world units; matches the bench drawn in World. */
const BENCH_TOP = 0.56
/** Height of a picnic blanket's top, in world units; matches the blanket drawn in parkBoxes. Sitting on it, the shins go into the ground. */
const BLANKET_TOP = 0.05
/** Height of an office chair's seat over the floor, in office units; the seated figure is built for it. */
const CHAIR_TOP = 0.23
/** A seated figure on a bench: its feet sit this far up, so its shins reach down this much further. */
const BENCH_LIFT = BENCH_TOP / OFFICE_SCALE - CHAIR_TOP

/** Who the camera follows: one of the people out on the island, by index, or an employee in their office. */
export type FollowTarget = { kind: 'stroller'; index: number } | { kind: 'crew'; id: string; teamId: string }

/**
 * Who the camera follows, set by the map: `stroller` (-1 for none) or `crew` (empty for none). Each frame `Strollers`
 * or `OfficeCrew` writes where that person stands into `at`, in world units, with `seen` true once it has.
 */
export const followed = { stroller: -1, crew: '', at: new THREE.Vector3(), seen: false }

const sameTarget = (a: FollowTarget, b: FollowTarget | null) =>
  !!b && (a.kind === 'stroller' ? b.kind === 'stroller' && a.index === b.index : b.kind === 'crew' && a.id === b.id)

/**
 * Map people by default; `all` includes employees in `crew`. Among eligible groups, first the island or the
 * offices, as likely as each other, then anyone there, never `last` while there is anyone else. Null with nobody about.
 */
export function pickFollowTarget(strollers: number, crew: Array<{ id: string; teamId: string }>, last: FollowTarget | null, target: IdleFollowTarget = 'map', random = Math.random): FollowTarget | null {
  const all: FollowTarget[][] = [
    Array.from({ length: strollers }, (_, index) => ({ kind: 'stroller', index })),
    target === 'all' ? crew.map((c) => ({ kind: 'crew', id: c.id, teamId: c.teamId })) : [],
  ]
  const fresh = all.map((g) => g.filter((t) => !sameTarget(t, last))).filter((g) => g.length)
  const groups = fresh.length ? fresh : all.filter((g) => g.length)
  if (!groups.length) return null
  const group = groups[Math.min(groups.length - 1, Math.floor(random() * groups.length))]
  return group[Math.min(group.length - 1, Math.floor(random() * group.length))]
}

/** How long each of two on a bench talks before the other answers, in seconds. */
const BENCH_TURN = 1.6
/** Where a bubble floats over someone on the island, in office units above their feet: standing, and seated. */
const BUBBLE_STANDING = 2
const BUBBLE_SEATED = 1.7
/** How far past the grass edge, in world units, someone has stepped all the way down onto the sand. */
const STEP_DOWN = 0.35
/** How fast someone's feet follow the ground up or down a step, per second. */
const LIFT_SPEED = 10

/** How fast a gesture comes and goes, per second: an arm goes up, or comes down again, in about a quarter of a second. */
const GESTURE = 12
/** How fast someone on a bench turns towards whoever sits beside them, per second. */
const BENCH_TURN_SPEED = 3

/** The first `size` of a list made one at a time by `make`; what was made is kept, so someone keeps their figure as others come and go. */
function useKept<T>(size: number, make: (i: number) => T): T[] {
  const made = useRef<T[]>([])
  return useMemo(() => {
    while (made.current.length < size) made.current.push(make(made.current.length))
    return made.current.slice(0, size)
    // what `make` gives for an index never changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size])
}

/**
 * People out on the island, two to five per building. They walk about the paving and the grass and sit on the
 * benches, talking with whoever sits beside them; stop to chat, and sometimes walk on together; wave at someone
 * passing; look out to sea, or paddle on the beach in their swimwear; look up at a
 * company's front door; picnic in the park, or walk round it, alone or together; climb the hill and look out, toss a
 * coin in the fountain, stand on the bridge, sit at the end of the pier with their legs over
 * the water, or look up at the clock tower. After dark some go indoors and the rest stand about under the lamps; by day they come out
 * again. When the island needs more people, newcomers come out of the staffing agency one after another; when it
 * needs fewer, the last ones walk in there and are gone. `field` is the land's, for the beach. With reduced motion
 * they stand where they are, and come and go at once.
 */
export function Strollers({ town, field, crowd = true, me = null, walked = false }: {
  town: Town
  field?: Field
  /** Whether the island's people are out; the user is, either way. */
  crowd?: boolean
  /** The user, out among them as the first of them: as they look, and the seed for what they haven't picked. */
  me?: { look: Look; seed: number } | null
  /** Whether the user is walked by hand, with the keys held in `useWalk`, rather than going about on their own. */
  walked?: boolean
}) {
  const grid = useMemo(() => townGrid(town), [town])
  const seats = useMemo(() => benchSeats(town, grid), [town, grid])
  const cells = useMemo(() => freeCells(grid), [grid])
  // the paving, and the landmarks' paths
  const paved = useMemo(() => {
    const walks = new Set(town.sites.flatMap((s) => s.walks).map(([x, z]) => z * town.cols + x))
    return cells.filter(([x, z]) => town.ground[z * town.cols + x] === 'pave' || walks.has(z * town.cols + x))
  }, [cells, town])
  const places = useMemo(() => islandPlaces(town, grid, field && ((x, z) => {
    // well onto the sand, short of the water
    const d = sample(field, field.sdf, x, z)
    return d > 0.25 && d < BEACH - 0.25
  })), [town, grid, field])
  // how many the island needs, and how many are out: those, and any still on their way out through the staffing agency
  const n = useMemo(() => Math.max(crowd ? crowdSize(town) : 0, me ? 1 : 0), [town, crowd, !!me])
  const [kept, setKept] = useState(n)
  if (n > kept) setKept(n)
  const size = Math.max(n, kept)
  const passers = useKept(size, lookOf)
  const rigs = useKept(size, newRig)
  const passerStyles = useKept(size, (i) => styleOf(i * 7 + 3, passers[i].wardrobe, true))
  const passerFar = useKept(size, (i) => farParts(passers[i], passerStyles[i], BENCH_LIFT))
  // the user takes the first one's place, dressed as they are now, as in their profile's preview
  const meStyle = useMemo(() => me && styleFor(me.look, me.seed), [me])
  const mine = <T,>(list: T[], made: (look: Look, st: Style) => T) => (me && meStyle && list.length ? [made(me.look, meStyle), ...list.slice(1)] : list)
  const looks = useMemo(() => mine(passers, (look) => look), [passers, me])
  const styles = useMemo(() => mine(passerStyles, (_, st) => st), [passerStyles, meStyle])
  const farLooks = useMemo(() => mine(passerFar, (look, st) => farParts(look, st, BENCH_LIFT)), [passerFar, me, meStyle])
  const swim = useMemo(() => styles.map((st) => isSwimwear(st.bottom)), [styles])
  const farMesh = useRef<THREE.InstancedMesh | null>(null)
  const far = useRef(false)
  // the fishing rods, only where there is a pier's end to fish from
  const rods = useRef<THREE.InstancedMesh | null>(null)
  const fishable = useMemo(() => town.sites.some((s) => s.ledges.length), [town])
  const bubbles = useKept(size, () => ({ talk: null as THREE.Group | null, think: null as THREE.Group | null }))
  // how far each one's gesture has got, on top of the walk: left arm raised and swung out, right arm raised, leaning back
  const bends = useKept(size, () => ({ left: 0, out: 0, right: 0, lean: 0 }))
  // how high the ground each one walks on is: up a hill's steps, over a bridge, out on a pier; eased between cells
  const heights = useMemo(() => townHeights(town), [town])
  const lifts = useKept(size, () => ({ y: -1 }))

  // one list for good: people carry on as others come and go
  const folk = useRef<Townsfolk[]>([])
  const people = useMemo(() => {
    const all = folk.current
    if (all.length) {
      // newcomers come out of the staffing agency one after another, or are simply there with reduced motion
      for (let k = 0; all.length < size; k++) all.push((!calm && newcomer(places, k * ARRIVAL_GAP)) || placed(all.length))
      return all
    }
    const taken = new Set<BenchSeat>()
    function placed(i: number): Townsfolk {
      const [x, z] = cellPos(grid, ...(paved.length ? paved : cells)[Math.floor(hash(i, 6) * (paved.length || cells.length))])
      return townsfolk({ x, z, route: [], heading: hash(i, 7) * Math.PI * 2, mode: 'standing', wait: rand(0.2, 3), seat: null, toSeat: false })
    }
    const initial = looks.map((_, i): Townsfolk => {
      // about a third start on a bench, the rest standing somewhere on the paving
      const seat = i % 3 === 0 ? seats.find((s, k) => !taken.has(s) && hash(i, k, 5) < 0.4) ?? null : null
      if (seat) {
        taken.add(seat)
        return townsfolk({ x: seat.at[0], z: seat.at[1], route: [], heading: seat.heading, mode: 'sitting', wait: rand(3, 14), seat, toSeat: false })
      }
      return placed(i)
    })
    resettle(initial, grid, seats, ISLAND_GAP * BODY_SHARE)
    all.push(...initial)
    return all
    // only the count adds anyone: when a building grows the grid changes, and people carry on from where they are
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size])
  useEffect(() => {
    resettle(people.filter((p) => !p.home), grid, seats, ISLAND_GAP * BODY_SHARE)
    for (const p of people) Object.assign(p, UNHINDERED)
  }, [grid, seats, people])
  const clock = useRef(0)
  // who is out of sight, indoors or going in: they fade out at the door and fade in again coming out
  const [inside, setInside] = useState<boolean[]>([])
  const insideNow = useRef<boolean[]>([])
  // the figure each one was last drawn as: one put back on coming out faces their way at once, rather than turning
  const drawn = useRef<Array<THREE.Group | null>>([])

  // when the user last pressed a key to walk: they go about on their own until they do, and again a while after
  const hand = useRef({ last: -Infinity })
  useEffect(() => {
    if (!walked) hand.current.last = -Infinity
  }, [walked])

  useFrame(({ camera }, rawDt) => {
    const dt = Math.min(rawDt, MAX_FRAME)
    clock.current += dt
    const scene: Scene = {
      grid, seats, cells, paved, places, swim, night: light.glow, followed: followed.stroller, me: me ? 0 : -1,
      drive: walked && me ? takeOver(hand.current, clock.current, walkVelocity(useWalk.getState())) : undefined,
    }
    // those no longer needed head for the staffing agency, and are let go once in
    const left = settleCount(people, n, calm)
    if (left < size) setKept(left)
    const moved = people.map(() => 0)
    if (!calm) inSteps(dt, (step) => {
      stepCrowd(people, scene, step)
      people.forEach((p, i) => (moved[i] += p.moved))
    })
    people.forEach((p, i) => {
      const rig = rigs[i]
      const sitting = p.mode === 'sitting'
      // two on one bench, most pairs of them: turned a little towards each other, taking turns to talk
      const mate = sitting && !p.home ? benchMate(people, i) : -1
      const chatty = mate >= 0 && hash(Math.min(i, mate), Math.max(i, mate), 31) < 0.75
      if (sitting && p.seat) {
        const toward = chatty ? headingOf(people[mate].x - p.x, people[mate].z - p.z) - p.seat.heading : 0
        const turn = p.seat.heading + Math.atan2(Math.sin(toward), Math.cos(toward)) * 0.35 - p.heading
        p.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (calm ? 1 : 1 - Math.exp(-BENCH_TURN_SPEED * dt))
      }
      // feet on the paving or a footpath, or on the grass just below them, or down on the sand past the grass edge
      const [cx, cz] = [Math.round((p.x - grid.x0) / grid.step), Math.round((p.z - grid.z0) / grid.step)]
      const under = cx >= 0 && cz >= 0 && cx < town.cols && cz < town.rows ? town.ground[cz * town.cols + cx] : null
      let ground = under === 'pave' ? 0.08 : under === 'path' ? FOOTPATH_TOP : 0
      const inside = cx >= 0 && cz >= 0 && cx < town.cols && cz < town.rows
      const raised = inside ? heights[cz * town.cols + cx] : 0
      const lift = lifts[i]
      lift.y = lift.y < 0 || calm ? raised : lift.y + (raised - lift.y) * (1 - Math.exp(-LIFT_SPEED * dt))
      ground += lift.y
      // out on a pier over the sea, the boards are underfoot, not the beach below
      if (field && !raised && (under === 'shore' || under === null)) {
        const past = THREE.MathUtils.clamp(sample(field, field.sdf, p.x, p.z) / STEP_DOWN, 0, 1)
        ground += (BEACH_TOP - ground) * past * past * (3 - 2 * past)
      }
      pose(rig, p, sitting, moved[i] / OFFICE_SCALE, sitting ? (p.seat?.top ?? (p.seat?.low ? BLANKET_TOP : BENCH_TOP)) + lift.y - CHAIR_TOP * OFFICE_SCALE : ground, dt)
      if (rig.root && rig.root !== drawn.current[i]) {
        rig.root.rotation.y = p.heading
        drawn.current[i] = rig.root
      }

      // what the arms and the bubbles show
      const [left, right] = rig.arms
      const standing = p.mode === 'standing' && !p.home
      const o = people[p.partner]
      const talking = standing && p.doing === 'chat' && !!o && o.partner === i && o.doing === 'chat' && o.mode === 'standing'
      const speaking = (talking && (Math.floor(p.t / 1.5) % 2 === 0) === p.lead)
        || (chatty && (Math.floor(clock.current / BENCH_TURN) % 2 === 0) === i < mate)
      const dazing = standing && p.doing === 'daze'
      // where the gesture is heading; it eases there, and back to nothing once it is over
      const want = { left: 0, out: 0, right: 0, lean: 0 }
      if (!calm && standing) {
        if (speaking) want.left = 0.5 + Math.sin(p.t * 6) * 0.35
        if (p.doing === 'wave') {
          want.left = 2.7
          want.out = -Math.sin(p.t * 12) * 0.35
        }
        // looking up at the building
        if (p.doing === 'door') want.lean = 0.1
        if (p.doing === 'sea') {
          // paddling: arms up, kicking at the water, bobbing
          const k = Math.sin(p.t * 5)
          want.left = 2.5 + k * 0.4
          want.right = 2.5 - k * 0.4
          rig.legs.forEach((l, j) => l && (l.rotation.x = Math.sin(p.t * 7) * 0.3 * rig.stride * (j ? 1 : -1)))
          if (rig.root) rig.root.position.y += Math.abs(k) * 0.06
        }
        // at a landmark: tossing a coin into the fountain now and then, looking up at the
        // clock, both hands up to the telescope, or leaning in to read the stone tablet; looking out is as out to sea
        const sight = p.doing === 'look' ? places.sights[p.spot]?.kind : undefined
        if (sight === 'coin' && p.t % 3 < 0.5) want.right = 2.2
        if (sight === 'up') want.lean = 0.18
        if (sight === 'scope') want.left = want.right = 1.5
        if (sight === 'read') want.lean = -0.1
        // staring, looking out to sea or standing under a lamp: turning slowly one way, then the other
        if (p.doing === 'daze' || p.doing === 'view' || p.doing === 'lamp' || sight === 'view') p.heading += Math.sin(p.t * 0.6) * (p.doing === 'daze' ? 0.25 : 0.15) * dt
      }
      // fishing off the end of the pier: both hands out on the rod
      const fishes = fishable && fishing(p, i)
      if (fishes) want.left = want.right = 1.1
      if (rods.current) placeRod(rods.current, i, fishes, rig.root, p.heading, clock.current)
      const bend = bends[i]
      const ease = calm ? 1 : 1 - Math.exp(-GESTURE * dt)
      for (const k of ['left', 'out', 'right', 'lean'] as const) bend[k] += (want[k] - bend[k]) * ease
      // on top of the arms' swing as they walk
      if (left) {
        left.rotation.x += bend.left
        left.rotation.z = bend.out
      }
      if (right) right.rotation.x += bend.right
      if (rig.standing) rig.standing.rotation.x = bend.lean
      const b = bubbles[i]
      for (const [g, on] of [[b.talk, !calm && speaking], [b.think, !calm && dazing]] as const) {
        if (!g) continue
        g.visible = on
        // clear above the head, a little to the right of the screen
        if (on && rig.root) {
          const at = rig.root.position
          g.position.set(at.x + 0.25 * OFFICE_SCALE, at.y + ((sitting ? BUBBLE_SEATED : BUBBLE_STANDING) + Math.sin(clock.current * 3) * 0.03) * OFFICE_SCALE, at.z - 0.25 * OFFICE_SCALE)
        }
      }
      if (i === followed.stroller && rig.root) {
        followed.at.copy(rig.root.position)
        followed.seen = true
      }
    })
    // fading out over the last steps in, so they are gone just as they reach the doors
    const now = people.map((p) => indoors(p, ISLAND_SPEED * FADE_SECONDS))
    if (now.length !== insideNow.current.length || now.some((v, i) => v !== insideNow.current[i])) {
      insideNow.current = now
      setInside(now)
    }
    far.current = farAway(camera.zoom, far.current)
    if (farMesh.current) placeFar(farMesh.current, rigs, farLooks, far.current)
    if (rods.current) rods.current.instanceMatrix.needsUpdate = true
  })

  const big = (g: THREE.Group | null) => g?.scale.setScalar(OFFICE_SCALE)
  return (
    <>
      {/* figures are built in office units */}
      {looks.map((look, i) => (
        <group key={i}>
          {/* a newcomer starts out of sight, inside the staffing agency's door */}
          <Fade show={!(inside[i] ?? people[i]?.home)}>
            {i === 0 && me ? <Figure look={me.look} rig={rigs[i]} seed={me.seed} drop={BENCH_LIFT} scale={OFFICE_SCALE} />
              : <Figure look={look} rig={rigs[i]} seed={i * 7 + 3} drop={BENCH_LIFT} scale={OFFICE_SCALE} beach />}
          </Fade>
          <Bubble kind="talk" bind={(g) => void ((bubbles[i].talk = g), big(g))} />
          <Bubble kind="think" bind={(g) => void ((bubbles[i].think = g), big(g))} />
        </group>
      ))}
      <FarCrowd parts={farLooks} bind={(m) => void (farMesh.current = m)} />
      {fishable && <Rods count={size} bind={(m) => void (rods.current = m)} />}
    </>
  )
}
