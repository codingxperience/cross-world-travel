import { useEffect, useState } from 'react'
import { api } from '@/mobile/api'
import { useI18n } from '@/state/store'
import { regionCodes } from '@/ui/CountryFlag'

export type City = {
  id: string
  name: string
  arabic: string
  code: string
  latitude: number
  longitude: number
}

const english = new Intl.DisplayNames('en', { type: 'region' })
const arabic = new Intl.DisplayNames('ar', { type: 'region' })
const fold = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').trim().toLowerCase()
const countries = regionCodes.map(code => ({
  code, en: english.of(code) ?? code, ar: arabic.of(code) ?? code,
}))
const aliases: Record<string, string> = { uk: 'GB', usa: 'US', uae: 'AE', turkey: 'TR' }

// Country names use the device locale data. City coordinates come from our GeoNames index.
export function useDestinations(value: string) {
  const { lang } = useI18n()
  const term = value.trim().slice(0, 100)
  const normalized = fold(term)
  const regions = normalized.length < 2 ? [] : countries.filter(c =>
    [c.en, c.ar].some(label => fold(label).startsWith(normalized)) || aliases[normalized] === c.code)
  const country = regions.find(c => [c.en, c.ar].some(label => fold(label) === normalized)
    || aliases[normalized] === c.code)?.code ?? ''
  const [result, setResult] = useState<{ term: string; places: City[] }>({ term: '', places: [] })
  useEffect(() => {
    if (term.length < 2) return
    let active = true
    const timer = window.setTimeout(() => {
      api<{ places: City[] }>('destinations', { query: term, country })
        .then(({ places }) => { if (active) setResult({ term, places }) })
        .catch(() => { if (active) setResult({ term, places: [] }) })
    }, 200)
    return () => { active = false; window.clearTimeout(timer) }
  }, [term, country])
  const pending = term.length >= 2 && result.term !== term
  const cities = term && result.term === term ? result.places : []
  const cityName = (city: City) => lang === 'ar' && city.arabic ? city.arabic : city.name
  const regionName = (code: string) => (lang === 'ar' ? arabic : english).of(code) ?? code
  return { cities, regions: regions.slice(0, 4), pending, cityName, regionName }
}
