// The airport control tower (機場塔台), where this computer is paired with others: on its pad in the airfield's far
// corner (layout.ts `POWER_TOWER`), a low base building with a lit window band, a square shaft with a stairwell slit
// stepping out under a glass cab ringed by a catwalk, a roof with a turning radar, and a mast whose beacon blinks after
// dark. Clicking it opens the tower's panel, where this computer is paired with others and goes to their islands.

import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { POWER_TOWER, rectCenter, type Town } from './layout'
import { HoverShade } from './HoverShade'
import { Merged } from './Merged'
import { usePrefs } from './prefs'
import { toon, toonGlow } from './toon'

type V3 = [number, number, number]
const PI = Math.PI

function B({ p, s, c, shadow = true, glow }: { p: V3; s: V3; c: string; shadow?: boolean; glow?: string }) {
  return (
    <mesh position={p} scale={s} material={glow ? toonGlow(c, glow) : toon(c)} castShadow={shadow} receiveShadow>
      <boxGeometry />
    </mesh>
  )
}

// the airport's own colours (Airport.tsx), so the tower reads as part of it
const PAD = '#c4c0cc'
const WALL = '#dfe3ea'
const SHAFT = '#e8ebf0'
const TRIM = '#c9ced8'
const ROOF = '#f4f4f0'
const BAND = '#3b6fb0'
const DARK = '#3a3f4a'
const GLASS = '#5b8ab4'
/** Lit from inside after dark, as the terminal's glass. */
const LIT_GLASS = '#f2cf86'
const RADAR = '#eef0f3'
/** Takes clicks without being drawn. */
const HIT = new THREE.MeshBasicMaterial({ visible: false })
/** Top of the paving, as on the airfield. */
const PAVE = 0.08

/** The base building: half its width, its depth and where its middle is along z, and its height. */
const BASE = { half: 3.4, d: 5.4, z: -0.5, h: 3.6 }
/** The shaft's side, and where it meets the cab. */
const SHAFT_W = 2.8
const SHAFT_TOP = 21.6
/** The cab: its floor, the glass's height, and half its side; the catwalk round it reaches out a little further. */
const CAB = { y: 23, h: 2.6, half: 2.5 }
const WALK_HALF = 3.1
const ROOF_Y = CAB.y + CAB.h
/** The mast for the beacon, at the roof's back corner, clear of the radar's sweep. */
const MAST: [number, number] = [-2.3, -2.3]
/** The radar's height and half its span. */
const RADAR_Y = ROOF_Y + 1.15
const RADAR_HALF = 1.5

export function PowerTower({ town, hover, still, onHover, onSelect }: {
  town: Town
  /** Under the pointer, with nothing else open: shaded to show it can be clicked. */
  hover: boolean
  /** Editing the map: the tower can't be moved, so it takes no clicks. */
  still: boolean
  onHover: (on: boolean) => void
  onSelect: () => void
}) {
  const [ax, az] = rectCenter(town, town.airport)
  const detail = usePrefs((s) => s.detail)
  const parts = useMemo(() => {
    const out: Array<{ p: V3; s: V3; c: string; shadow?: boolean; glow?: string }> = []
    const front = BASE.z + BASE.d / 2
    // the base building: walls, a blue band and a lit window band facing the town, a door, a flat roof
    out.push({ p: [0, BASE.h / 2, BASE.z], s: [BASE.half * 2, BASE.h, BASE.d], c: WALL })
    out.push({ p: [0, BASE.h + 0.12, BASE.z], s: [BASE.half * 2 + 0.3, 0.24, BASE.d + 0.3], c: ROOF })
    out.push({ p: [0, BASE.h - 0.3, front + 0.04], s: [BASE.half * 2, 0.24, 0.06], c: BAND, shadow: false })
    out.push({ p: [1, 2.1, front + 0.03], s: [BASE.half * 2 - 3.2, 0.9, 0.06], c: GLASS, glow: LIT_GLASS, shadow: false })
    out.push({ p: [-2.2, 1, front + 0.03], s: [1, 2, 0.06], c: DARK, shadow: false })
    // the shaft, rings of trim up it, and a stairwell slit facing the town, lit after dark
    out.push({ p: [0, (BASE.h + SHAFT_TOP) / 2, 0], s: [SHAFT_W, SHAFT_TOP - BASE.h, SHAFT_W], c: SHAFT })
    for (let y = BASE.h + 4.5; y < SHAFT_TOP - 1; y += 4.5) out.push({ p: [0, y, 0], s: [SHAFT_W + 0.2, 0.22, SHAFT_W + 0.2], c: TRIM })
    out.push({ p: [0, (BASE.h + 1 + SHAFT_TOP - 1) / 2, SHAFT_W / 2 + 0.03], s: [0.5, SHAFT_TOP - BASE.h - 2, 0.06], c: GLASS, glow: LIT_GLASS, shadow: false })
    // stepping out under the cab, then the catwalk floor
    out.push({ p: [0, SHAFT_TOP + 0.3, 0], s: [3.8, 0.6, 3.8], c: TRIM })
    out.push({ p: [0, SHAFT_TOP + 0.9, 0], s: [4.8, 0.6, 4.8], c: WALL })
    out.push({ p: [0, CAB.y - 0.1, 0], s: [WALK_HALF * 2, 0.2, WALK_HALF * 2], c: TRIM })
    // the glass cab, its corner posts and a post in the middle of each side
    out.push({ p: [0, CAB.y + CAB.h / 2, 0], s: [CAB.half * 2, CAB.h, CAB.half * 2], c: GLASS, glow: LIT_GLASS })
    for (const sx of [-1, 0, 1]) for (const sz of [-1, 0, 1]) {
      if (!sx && !sz) continue
      out.push({ p: [sx * (CAB.half + 0.02), CAB.y + CAB.h / 2, sz * (CAB.half + 0.02)], s: [0.16, CAB.h, 0.16], c: DARK, shadow: false })
    }
    // the roof overhanging the glass, a smaller deck on it and the radar's pedestal
    out.push({ p: [0, ROOF_Y + 0.17, 0], s: [CAB.half * 2 + 1, 0.34, CAB.half * 2 + 1], c: DARK })
    out.push({ p: [0, ROOF_Y + 0.5, 0], s: [3.6, 0.32, 3.6], c: TRIM })
    out.push({ p: [0, ROOF_Y + 0.85, 0], s: [0.5, 0.4, 0.5], c: DARK })
    // the beacon's mast
    out.push({ p: [MAST[0], (ROOF_Y + POWER_TOWER.h) / 2, MAST[1]], s: [0.16, POWER_TOWER.h - ROOF_Y, 0.16], c: DARK })
    return out
  }, [])
  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    // a press that moved was a pan, not a click
    if (e.delta <= 5 && !still) onSelect()
  }
  return (
    <group position={[ax + POWER_TOWER.x, 0, az + POWER_TOWER.z]} onClick={click}
      onPointerOver={(e) => { e.stopPropagation(); onHover(true); document.body.style.cursor = still ? '' : 'pointer' }}
      onPointerOut={() => { onHover(false); document.body.style.cursor = '' }}>
      <Merged deps={[detail, parts]}>
      {/* a concrete pad, a walk up to the door */}
      <B p={[0, PAVE / 2, 0]} s={[POWER_TOWER.w, PAVE, POWER_TOWER.d]} c={PAD} />
      <B p={[-2.2, PAVE + 0.005, (BASE.z + BASE.d / 2 + POWER_TOWER.d / 2) / 2]} s={[1.2, 0.01, POWER_TOWER.d / 2 - BASE.z - BASE.d / 2]} c={TRIM} shadow={false} />
      {parts.map((b, i) => <B key={i} {...b} />)}
      {/* with detail: the catwalk's railing, units on the base's roof and whip antennas on the cab's */}
      {detail && [-1, 1].map((sz) => <B key={`rz${sz}`} p={[0, CAB.y + 0.55, sz * (WALK_HALF - 0.05)]} s={[WALK_HALF * 2, 0.08, 0.08]} c={DARK} shadow={false} />)}
      {detail && [-1, 1].map((sx) => <B key={`rx${sx}`} p={[sx * (WALK_HALF - 0.05), CAB.y + 0.55, 0]} s={[0.08, 0.08, WALK_HALF * 2]} c={DARK} shadow={false} />)}
      {detail && [-1, 1].flatMap((sx) => [-1, 1].map((sz) => (
        <B key={`rp${sx}${sz}`} p={[sx * (WALK_HALF - 0.05), CAB.y + 0.28, sz * (WALK_HALF - 0.05)]} s={[0.1, 0.56, 0.1]} c={DARK} shadow={false} />
      )))}
      {detail && [-2, 2].map((x) => <B key={`ac${x}`} p={[x, BASE.h + 0.5, BASE.z - 1]} s={[1.4, 0.55, 1.2]} c={TRIM} />)}
      {detail && [[2.2, -2.2], [2.2, 2.2]].map(([x, z]) => <B key={`wa${x}${z}`} p={[x, ROOF_Y + 0.9, z]} s={[0.08, 1.1, 0.08]} c={DARK} shadow={false} />)}
      </Merged>
      <Radar />
      <Beacon />
      {/* the shaft is narrow: a box the size of the tower takes the pointer, unseen */}
      <mesh position={[0, POWER_TOWER.h / 2, 0]} scale={[POWER_TOWER.w, POWER_TOWER.h + 1, POWER_TOWER.d]} material={HIT}>
        <boxGeometry />
      </mesh>
      <HoverShade on={hover} />
    </group>
  )
}

const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** The radar on the roof: a bar antenna turning slowly, still when motion is reduced. */
function Radar() {
  const ref = useRef<THREE.Group>(null)
  const still = calm()
  useFrame(({ clock }) => {
    if (!ref.current || still) return
    ref.current.rotation.y = clock.elapsedTime * 0.9
  })
  return (
    <group ref={ref} position={[0, RADAR_Y, 0]} rotation={[0, PI / 5, 0]}>
      <B p={[0, 0, 0]} s={[RADAR_HALF * 2, 0.42, 0.16]} c={RADAR} />
      <B p={[0, -0.12, 0.2]} s={[0.4, 0.2, 0.4]} c={DARK} />
    </group>
  )
}

/** The red light on top of the mast: on after dark, blinking slowly unless motion is reduced. */
function Beacon() {
  const ref = useRef<THREE.Mesh>(null)
  const still = calm()
  useFrame(({ clock }) => {
    if (!ref.current || still) return
    ref.current.visible = clock.elapsedTime % 2.4 < 1.6
  })
  return (
    <mesh ref={ref} position={[MAST[0], POWER_TOWER.h + 0.2, MAST[1]]} scale={[0.4, 0.4, 0.4]} material={toonGlow('#e5533a', '#ff6a55')} castShadow={false}>
      <boxGeometry />
    </mesh>
  )
}
