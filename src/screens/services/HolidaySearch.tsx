import { CalendarDays, Check, ChevronDown, MapPin, Search } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { formatDate } from '@/lib/format'
import { useI18n } from '@/state/store'
import { CountryFlag } from '@/ui/CountryFlag'
import { holidayMatch, holidaySuggestions, upcomingMonths } from './holidayCatalogue'

export type HolidayQuery = { destination: string; query: string; month: string }
type Suggestion = (typeof holidaySuggestions)[number]

export function HolidaySearch({ initial, months = upcomingMonths(), search, autoFocus = false }: {
  initial: HolidayQuery
  months?: string[]
  search: (query: HolidayQuery) => void
  autoFocus?: boolean
}) {
  const { L, lang } = useI18n()
  const [typed, setTyped] = useState(initial.query)
  const [destination, setDestination] = useState(initial.destination)
  const [month, setMonth] = useState(initial.month)
  const [panel, setPanel] = useState<'destination' | 'month' | null>(null)
  const [active, setActive] = useState(-1)
  const form = useRef<HTMLFormElement>(null)
  const monthButton = useRef<HTMLButtonElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const id = useId()
  const text = (en: string, ar: string) => L({ en, ar })
  const selected = holidaySuggestions.find((place) => place.id === destination)
  const value = selected ? L(selected.label) : typed
  const term = value.trim()
  const suggestions = destination || !term ? holidaySuggestions : holidaySuggestions.filter((place) =>
    [place.label.en, place.label.ar, place.hint.en, place.hint.ar].some((item) => holidayMatch(item, term)),
  )
  const monthLabel = (key: string) => key
    ? formatDate(lang, key + '-01', { month: 'short', year: 'numeric' })
    : text('Anytime', 'أي وقت')

  useEffect(() => {
    if (autoFocus) field.current?.focus()
  }, [autoFocus])

  useEffect(() => {
    if (!panel) return
    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !form.current?.contains(event.target)) setPanel(null)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [panel])

  function choose(place: Suggestion) {
    setDestination(place.id)
    setPanel(null)
    setActive(-1)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPanel(null)
    const exact = suggestions.find((place) =>
      [place.label.en, place.label.ar].some((label) => label.toLowerCase() === term.toLowerCase()),
    )
    const selectedId = destination || exact?.id || ''
    search({ destination: selectedId, query: selectedId ? '' : term, month })
  }

  function navigateSuggestions(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' && panel === 'destination' && suggestions[active]) {
      event.preventDefault()
      choose(suggestions[active])
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    if (!suggestions.length) return
    event.preventDefault()
    setPanel('destination')
    const next = event.key === 'ArrowDown'
      ? (active + 1) % suggestions.length
      : (active <= 0 ? suggestions.length : active) - 1
    setActive(next)
    document.getElementById(`${id}-destination-${next}`)?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <form ref={form} className="holiday-search" onSubmit={submit}
      aria-label={text('Search holiday packages', 'البحث عن باقات العطلات')}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setPanel(null)
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !panel) return
        if (panel === 'month') monthButton.current?.focus()
        setPanel(null)
        setActive(-1)
      }}
    >
      <div className="holiday-search-field">
        <MapPin size={21} aria-hidden />
        <label>
          <span>{text('Destination', 'الوجهة')}</span>
          <input ref={field} type="text" role="combobox" value={value} maxLength={80} autoComplete="off"
            placeholder={text('Find a destination', 'ابحث عن وجهة')}
            aria-autocomplete="list" aria-expanded={panel === 'destination'}
            aria-controls={panel === 'destination' ? id + '-destinations' : undefined}
            aria-activedescendant={panel === 'destination' && suggestions[active] ? `${id}-destination-${active}` : undefined}
            onFocus={() => { setPanel('destination'); setActive(-1) }}
            onClick={() => setPanel('destination')}
            onChange={(event) => {
              setTyped(event.target.value); setDestination(''); setPanel('destination'); setActive(-1)
            }}
            onKeyDown={navigateSuggestions}
          />
        </label>
        {panel === 'destination' && (
          <div className="holiday-search-popover">
            <p>{term && !destination ? text('Matching destinations', 'الوجهات المطابقة') : text('Popular destinations', 'وجهات شائعة')}</p>
            <ul id={id + '-destinations'} role="listbox" aria-label={text('Destinations', 'الوجهات')}>
              {suggestions.map((place, index) => (
                <li key={place.id} id={`${id}-destination-${index}`} role="option" aria-selected={index === active}
                  data-selected={place.id === destination || undefined}
                  onMouseDown={(event) => event.preventDefault()} onClick={() => choose(place)}
                >
                  <span><strong>{L(place.label)}</strong><small>{L(place.hint)}</small></span>
                  <CountryFlag code={place.code} />
                </li>
              ))}
            </ul>
            {!suggestions.length && <small role="status">{text('No suggestions. Search to check the package catalogue.', 'لا توجد اقتراحات. ابحث في دليل الباقات.')}</small>}
          </div>
        )}
      </div>
      <div className="holiday-search-field holiday-search-month">
        <button ref={monthButton} type="button" aria-expanded={panel === 'month'}
          aria-controls={panel === 'month' ? id + '-months' : undefined}
          onClick={() => setPanel(panel === 'month' ? null : 'month')}
        >
          <CalendarDays size={21} aria-hidden />
          <span><small>{text('Travel month', 'شهر السفر')}</small><strong>{monthLabel(month)}</strong></span>
          <ChevronDown size={15} aria-hidden />
        </button>
        {panel === 'month' && (
          <div className="holiday-search-popover">
            <p id={id + '-month-label'}>{text('Select a month', 'اختر شهراً')}</p>
            <div className="holiday-month-grid" role="group" id={id + '-months'} aria-labelledby={id + '-month-label'}>
              {['', ...months].map((key) => (
                <button type="button" key={key} aria-pressed={key === month} onClick={() => {
                  setMonth(key); setPanel(null); monthButton.current?.focus()
                }}>
                  {monthLabel(key)}{key === month && <Check size={14} aria-hidden />}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <button className="holiday-primary" type="submit"><Search size={18} aria-hidden />{text('Search', 'بحث')}</button>
    </form>
  )
}
