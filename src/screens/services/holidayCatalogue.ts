import { getDestination } from '@/data/destinations'
import { getPackage, HOLIDAY_PACKAGE_IDS } from '@/data/packages'
import { toIso } from '@/lib/dates'
import type { Localized } from '@/lib/i18n'

const countries = {
  EG: { en: 'Egypt', ar: 'مصر' },
  TZ: { en: 'Tanzania', ar: 'تنزانيا' },
  MV: { en: 'Maldives', ar: 'جزر المالديف' },
  ZA: { en: 'South Africa', ar: 'جنوب أفريقيا' },
  AE: { en: 'United Arab Emirates', ar: 'الإمارات العربية المتحدة' },
  TR: { en: 'Türkiye', ar: 'تركيا' },
  MA: { en: 'Morocco', ar: 'المغرب' },
} satisfies Record<string, Localized>

const countryFor: Record<string, keyof typeof countries> = {
  sharm: 'EG', nile: 'EG', cairo: 'EG', zanzibar: 'TZ', maldives: 'MV',
  capetown: 'ZA', dubai: 'AE', istanbul: 'TR', marrakech: 'MA',
}

export const holidayPackages = HOLIDAY_PACKAGE_IDS.map(getPackage).map((pkg) => {
  const place = getDestination(pkg.destinationId)
  const code = countryFor[place.id]
  return { pkg, place, code, country: countries[code] }
})

export const holidayDestinations = Array.from(new Map(holidayPackages.map(({ place, code, country }) =>
  [place.id, { id: place.id, label: place.name, hint: country, code, image: place.image }],
)).values())

export const holidaySuggestions = [
  ...Object.entries(countries).map(([code, label]) => ({
    id: code, label, code,
    hint: { en: 'Country', ar: 'بلد' },
  })),
  ...holidayDestinations.filter((place) => place.id !== 'maldives'),
]

export function holidayMatch(value: string, query: string) {
  const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const search = normalize(query)
  return search.length > 0 && normalize(value).includes(search)
}

export function upcomingMonths(now = new Date()) {
  return Array.from({ length: 12 }, (_, index) => (
    toIso(new Date(now.getFullYear(), now.getMonth() + index, 1)).slice(0, 7)
  ))
}

export function preferredHolidayDate(month: string, now = new Date()) {
  if (!month) return undefined
  const today = toIso(now)
  return today.startsWith(month) ? today : month + '-01'
}
