// What an employee creates in a chat, as a clipping under the message it was made at.

import type { ButtonHTMLAttributes } from 'react'
import { tr } from './core/i18n'
import type { Made } from './core/domain/types'
import { useStore } from './core/store'

const madeKind = { blueprint: '員工藍圖#kind', provider: '供應商' } as const

/** A blueprint or provider an employee created, as a clipping under the chat message it was made at; none once it is gone. */
export function MadeCard({ made, className, ...button }: { made: Made } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const name = useStore((s) => (made.kind === 'blueprint' ? s.world.blueprints : s.world.providers)[made.id]?.name)
  if (name === undefined) return null
  return (
    <button type="button" className={`fx-task fx-hit${className ? ` ${className}` : ''}`} {...button}>
      <span className="fx-task-title"><span className="fx-task-no">{tr(madeKind[made.kind])}</span>{name}</span>
    </button>
  )
}
