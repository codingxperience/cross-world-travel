import { useI18n } from '@/state/store'
import { Chip } from '@/ui/Controls'
import { TextField } from '@/ui/Field'
import type { ApprovalRules } from './approvalCountries'

export type GuardianDraft = {
  fullName: string
  birthDate: string
  relationship: '' | 'parent' | 'guardian'
  accompanies: '' | 'self' | 'other'
  accompanyingAdult: string
}

export function GuardianFields({ value, onChange, rules, nameValid, companionValid }: {
  value: GuardianDraft
  onChange: (value: GuardianDraft) => void
  rules: ApprovalRules
  nameValid: boolean
  companionValid: boolean
}) {
  const { L } = useI18n()
  const birthInvalid = value.birthDate && (value.birthDate < rules.earliestBirth || value.birthDate > rules.latestAdultBirth)
  return (
    <fieldset className="min-w-0 space-y-4 rounded-[22px] border border-white/10 bg-white/[0.03] px-4 pb-4">
      <legend className="px-2 text-[15px] font-semibold">
        {L({ en: 'Parent or legal guardian', ar: 'الوالد أو الوصي القانوني' })}
      </legend>
      <TextField
        label={L({ en: 'Your full name', ar: 'اسمك الكامل' })}
        value={value.fullName} maxLength={120} autoComplete="name"
        onChange={(event) => onChange({ ...value, fullName: event.target.value })}
        error={value.fullName && !nameValid ? L({ en: 'Enter your full name using letters.', ar: 'أدخل اسمك الكامل باستخدام الحروف.' }) : undefined}
      />
      <TextField
        label={L({ en: 'Your date of birth', ar: 'تاريخ ميلادك' })}
        type="date" autoComplete="bday" ltr min={rules.earliestBirth} max={rules.latestAdultBirth}
        value={value.birthDate} onChange={(event) => onChange({ ...value, birthDate: event.target.value })}
        error={birthInvalid ? L({ en: 'The parent or legal guardian must be aged 18 or over.', ar: 'يجب ألا يقل عمر الوالد أو الوصي القانوني عن ١٨ عامًا.' }) : undefined}
      />
      <fieldset>
        <legend className="mb-2 text-[13px] font-medium text-fg-muted">{L({ en: 'Relationship to the child', ar: 'الصلة بالطفل' })}</legend>
        <div className="flex flex-wrap gap-2">
          <Chip selected={value.relationship === 'parent'} onClick={() => onChange({ ...value, relationship: 'parent' })}>
            {L({ en: 'Parent', ar: 'والد أو والدة' })}
          </Chip>
          <Chip selected={value.relationship === 'guardian'} onClick={() => onChange({ ...value, relationship: 'guardian' })}>
            {L({ en: 'Legal guardian', ar: 'وصي قانوني' })}
          </Chip>
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-[13px] font-medium text-fg-muted">{L({ en: 'Who will accompany the child?', ar: 'من سيرافق الطفل؟' })}</legend>
        <div className="flex flex-wrap gap-2">
          <Chip selected={value.accompanies === 'self'} onClick={() => onChange({ ...value, accompanies: 'self' })}>
            {L({ en: 'I will', ar: 'سأرافقه أنا' })}
          </Chip>
          <Chip selected={value.accompanies === 'other'} onClick={() => onChange({ ...value, accompanies: 'other' })}>
            {L({ en: 'Another authorised adult', ar: 'شخص بالغ آخر مخوّل' })}
          </Chip>
        </div>
      </fieldset>
      {value.accompanies === 'other' && (
        <TextField
          label={L({ en: 'Accompanying adult’s full name', ar: 'الاسم الكامل للشخص البالغ المرافق' })}
          value={value.accompanyingAdult} maxLength={120}
          onChange={(event) => onChange({ ...value, accompanyingAdult: event.target.value })}
          error={value.accompanyingAdult && !companionValid ? L({ en: 'Enter their full name using letters.', ar: 'أدخل اسمه الكامل باستخدام الحروف.' }) : undefined}
        />
      )}
    </fieldset>
  )
}
