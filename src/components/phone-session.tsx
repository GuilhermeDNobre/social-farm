import { SmartphoneIcon } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import { type Control, useController, useWatch } from 'react-hook-form'
import { DialogForm } from '@/components/form/form-dialog'
import { MinutesField } from '@/components/form/minutes-field'
import { TextareaField } from '@/components/form/text-field'
import { useActionForm } from '@/components/form/use-action-form'
import { usePhoneQueue } from '@/components/phone-queue'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { FieldDescription, FieldError, FieldSet, FieldTitle } from '@/components/ui/field'
import { type PhoneAccount, defaultPrompt } from '@/lib/iphone'
import { accountLabel } from '@/lib/format'
import { cn } from '@/lib/utils'
import { type PhoneSessionInput, phoneDurationSchema, phoneSessionSchema } from '@/schemas/iphone'

interface AccountsFieldProps {
  control: Control<PhoneSessionInput>
  accounts: PhoneAccount[]
}

/** A fila roda na ordem em que as contas foram marcadas. */
const AccountsField = ({ control, accounts }: AccountsFieldProps): ReactNode => {
  const { field, fieldState } = useController({ control, name: 'ids' })
  const titleId = useId()
  const selected = field.value
  const eligible = accounts.filter(({ reason }) => !reason)
  const allSelected = selected.length > 0 && selected.length === eligible.length
  return (
    <FieldSet aria-labelledby={titleId} className="gap-2">
      <div className="flex items-center justify-between gap-2">
        <FieldTitle id={titleId}>Contas ({selected.length})</FieldTitle>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={eligible.length === 0}
          onClick={() => field.onChange(allSelected ? [] : eligible.map(({ id }) => id))}
        >
          {allSelected ? 'Limpar seleção' : 'Selecionar todas'}
        </Button>
      </div>
      <div className="max-h-56 divide-y overflow-y-auto rounded-lg border">
        {accounts.map(({ id, platform, handle, reason, today }) => (
          <label key={id} className={cn('flex min-h-11 items-center gap-3 px-3 has-data-checked:bg-muted', reason ? 'text-muted-foreground' : 'cursor-pointer hover:bg-muted/50')}>
            <Checkbox
              disabled={reason !== ''}
              checked={selected.includes(id)}
              onCheckedChange={(checked) => field.onChange(checked ? [...selected, id] : selected.filter((other) => other !== id))}
            />
            <span className="min-w-0 flex-1 truncate font-medium">{accountLabel({ platform, handle })}</span>
            <span className="text-xs text-muted-foreground">{reason || (today > 0 && '1 sessão hoje')}</span>
          </label>
        ))}
      </div>
      <FieldError errors={[fieldState.error]} />
    </FieldSet>
  )
}

const submitLabel = (count: number): string =>
  count === 0 ? 'Selecione as contas' : count === 1 ? 'Iniciar 1 sessão' : `Iniciar ${count} sessões`

const navigationTime = (count: number, values: Pick<PhoneSessionInput, 'minutes' | 'maxMinutes'>): string => {
  const duration = phoneDurationSchema.safeParse(values)
  if (!duration.success) return ''
  const { minutes, maxMinutes = minutes } = duration.data
  const from = count * minutes
  const to = count * maxMinutes
  return from === to ? `${from} min de navegação` : `${from} a ${to} min de navegação`
}

type Connection = 'checking' | 'ready' | 'unavailable'

const connectionLabels: Record<Connection, string> = {
  checking: 'Verificando Claude Code…',
  ready: 'Claude Code conectado',
  unavailable: 'Conexão indisponível',
}

interface PhoneSessionFormProps {
  accounts: PhoneAccount[]
  connection: Connection
  onStarted: () => void
}

const PhoneSessionForm = ({ accounts, connection, onStarted }: PhoneSessionFormProps): ReactNode => {
  const { batch, busy, error, send } = usePhoneQueue()
  const form = useActionForm({
    schema: phoneSessionSchema,
    defaultValues: {
      ids: [],
      minutes: batch?.minutes ?? 10,
      maxMinutes: batch ? batch.maxMinutes ?? '' : 15,
      prompt: batch?.prompt ?? defaultPrompt,
    },
    action: (values) => send({ action: 'start', ...values }),
    onSuccess: onStarted,
  })
  const [ids, minutes, maxMinutes] = useWatch({ control: form.control, name: ['ids', 'minutes', 'maxMinutes'] })
  const count = ids.length
  return (
    <DialogForm
      form={form}
      disabled={connection !== 'ready' || count === 0 || busy}
      submitLabel={submitLabel(count)}
    >
      <AccountsField control={form.control} accounts={accounts} />
      <MinutesField control={form.control} />
      <TextareaField control={form.control} name="prompt" label="Prompt de conteúdo" className="min-h-28" />
      <FieldDescription>O Claude recebe leituras e capturas dos apps selecionados. Comentários exigem sua aprovação em até 45 segundos.</FieldDescription>
      <div className="flex flex-wrap justify-between gap-2 text-sm text-muted-foreground">
        <span role="status">{connectionLabels[connection]}</span>
        <span className="tabular-nums">{navigationTime(count, { minutes, maxMinutes })}</span>
      </div>
      {connection === 'unavailable' && <FieldError>{error}</FieldError>}
    </DialogForm>
  )
}

interface StartPhoneSessionProps {
  accounts: PhoneAccount[]
}

export const StartPhoneSession = ({ accounts }: StartPhoneSessionProps): ReactNode => {
  const { active, busy, check } = usePhoneQueue()
  const [open, setOpen] = useState(false)
  const [connection, setConnection] = useState<Connection>('checking')

  const toggle = async (next: boolean): Promise<void> => {
    setOpen(next)
    if (!next) return
    setConnection('checking')
    setConnection((await check()).ok ? 'ready' : 'unavailable')
  }

  return (
    <Dialog open={open && !active} onOpenChange={(next) => void toggle(next)}>
      <DialogTrigger render={<Button disabled={busy || active} />}>
        <SmartphoneIcon data-icon="inline-start" />{active ? 'iPhone em uso' : 'Iniciar sessão'}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Sessão no iPhone</DialogTitle></DialogHeader>
        <PhoneSessionForm accounts={accounts} connection={connection} onStarted={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}
