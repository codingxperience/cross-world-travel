import { IdCard } from 'lucide-react'
import { cn } from '@/lib/cn'

const flags = import.meta.glob<string>('/node_modules/country-flag-icons/1x1/*.svg', {
  eager: true,
  import: 'default',
  query: '?url&no-inline',
})

export const regionCodes = Object.keys(flags).map(path => path.split('/').pop()!.slice(0, -4))
  .filter(code => /^[A-Z]{2}$/.test(code) && !['EU', 'UN', 'AC', 'TA'].includes(code))

export function CountryFlag({ code, className }: { code: string; className?: string }) {
  const asset = flags[`/node_modules/country-flag-icons/1x1/${code}.svg`]
  return asset
    ? <img src={asset} alt="" className={cn('size-6 shrink-0 rounded-full object-cover ring-1 ring-white/15', className)} />
    : <IdCard aria-hidden className={cn('size-6 shrink-0 text-fg-subtle', className)} />
}
