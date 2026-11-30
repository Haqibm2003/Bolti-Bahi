import type { ReactNode } from 'react'
import { T } from './parts'

interface TableProps {
  head: { hi: string; en: string }[]
  rows: ReactNode[][]
  /** A totals row. */
  foot?: ReactNode[]
}

/** First column is the label; the rest are right-aligned amounts. Scrolls sideways inside its card. */
export function Table({ head, rows, foot }: TableProps) {
  const cell = (i: number) => `px-2 py-2 ${i === 0 ? 'text-left' : 'text-right tabular-nums whitespace-nowrap'}`
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-base leading-tight">
        <thead>
          <tr className="border-b-2 border-navy text-sm text-muted">
            {head.map((h, i) => (
              <th key={h.en} scope="col" className={cell(i)}>
                <T {...h} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} className="border-b border-line">
              {row.map((value, i) => (
                <td key={i} className={cell(i)}>
                  {value}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {foot && (
          <tfoot>
            <tr className="font-bold">
              {foot.map((value, i) => (
                <td key={i} className={cell(i)}>
                  {value}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  )
}
