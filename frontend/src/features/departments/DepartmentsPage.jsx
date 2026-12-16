import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'

import { departmentsApi } from '../../services/api/departments.api'
import { useApi } from '../../hooks/useApi'
import { useToast } from '../../hooks/useToast'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { Button, Card, CardBody, EmptyState, Input, LoadingState, Modal, Badge } from '../../components/ui'
import { describeApiError } from '../../services/apiError'

const ALL_SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8]

/**
 * Sections arrive as a comma-separated string (easy to type) and are split
 * into the array the API expects after validation passes.
 */
const sectionsField = z
  .string()
  .trim()
  .min(1, 'Add at least one section')
  .transform((value) => [
    ...new Set(
      value
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean),
    ),
  ])
  .refine((list) => list.length > 0, { message: 'Add at least one section' })
  .refine((list) => list.every((s) => s.length <= 10), { message: 'Section name is too long' })

const departmentSchema = z.object({
  name: z.string().trim().min(2, 'Name is too short').max(80),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, 'Code is too short')
    .max(20, 'Code is too long')
    .regex(/^[A-Z0-9-]+$/, 'Letters, numbers and dashes only'),
  description: z.string().trim().max(500).optional(),
  semesters: z
    .array(z.coerce.number().int().min(1).max(8))
    .min(1, 'Select at least one semester'),
  sections: sectionsField,
})

const DEFAULT_VALUES = {
  name: '',
  code: '',
  description: '',
  semesters: [1, 2, 3, 4, 5, 6, 7, 8],
  sections: 'A, B',
}

function FieldError({ message }) {
  if (!message) return null
  return (
    <p role="alert" className="mt-1.5 text-xs text-rose-600">
      {message}
    </p>
  )
}

export function DepartmentsPage() {
  useDocumentTitle('Departments')
  const toast = useToast()

  const { data, loading, error, refetch } = useApi(() => departmentsApi.list())

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [saving, setSaving] = useState(false)
  const [serverError, setServerError] = useState(null)

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(departmentSchema),
    defaultValues: DEFAULT_VALUES,
  })

  const selectedSemesters = useWatch({ control, name: 'semesters' }) ?? []

  function openCreate() {
    setEditing(null)
    setServerError(null)
    reset(DEFAULT_VALUES)
    setModalOpen(true)
  }

  function openEdit(dept) {
    setEditing(dept)
    setServerError(null)
    reset({
      name: dept.name,
      code: dept.code,
      description: dept.description ?? '',
      semesters: dept.semesters ?? [],
      sections: (dept.sections ?? []).join(', '),
    })
    setModalOpen(true)
  }

  async function onSubmit(values) {
    setSaving(true)
    setServerError(null)
    try {
      if (editing) {
        await departmentsApi.update(editing._id, values)
        toast.success(`Department "${values.name}" updated`)
      } else {
        await departmentsApi.create(values)
        toast.success(`Department "${values.name}" created`)
      }
      setModalOpen(false)
      reset(DEFAULT_VALUES)
      await refetch()
    } catch (caught) {
      setServerError(describeApiError(caught, 'Could not save the department'))
    } finally {
      setSaving(false)
    }
  }

  async function deactivate(dept) {
    if (!window.confirm(`Deactivate "${dept.name}"? Existing students and exams keep working.`)) return
    try {
      await departmentsApi.remove(dept._id)
      toast.success('Department deactivated')
      await refetch()
    } catch (caught) {
      toast.error(describeApiError(caught, 'Could not deactivate the department'))
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Departments</h1>
          <p className="mt-1 text-sm text-slate-500">
            Configure departments, their semesters and sections — examination forms read from here.
          </p>
        </div>
        <Button onClick={openCreate}>+ New department</Button>
      </div>

      {loading && !data && <LoadingState label="Loading departments…" />}

      {error && (
        <Card>
          <CardBody>
            <p role="alert" className="text-sm text-rose-600">
              {error.message}
            </p>
            <Button variant="secondary" size="sm" className="mt-3" onClick={() => refetch()}>
              Try again
            </Button>
          </CardBody>
        </Card>
      )}

      {!loading && data?.length === 0 && (
        <EmptyState
          icon="🏛️"
          title="No departments yet"
          description="Create your first department to enable semester and section options."
          action={<Button onClick={openCreate}>Create department</Button>}
        />
      )}

      {data?.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((dept) => (
            <Card key={dept._id}>
              <CardBody>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold text-slate-900">{dept.name}</h2>
                      <Badge tone={dept.isActive ? 'emerald' : 'rose'}>
                        {dept.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-slate-500">{dept.code}</p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button variant="ghost" size="sm" onClick={() => openEdit(dept)}>
                      Edit
                    </Button>
                    {dept.isActive && (
                      <Button variant="ghost" size="sm" onClick={() => deactivate(dept)}>
                        Deactivate
                      </Button>
                    )}
                  </div>
                </div>

                {dept.description && (
                  <p className="mt-3 text-sm text-slate-500">{dept.description}</p>
                )}

                <div className="mt-4 space-y-2">
                  <div>
                    <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-slate-400">
                      Semesters
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {(dept.semesters ?? []).map((s) => (
                        <Badge key={s} tone="indigo">
                          Sem {s}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-slate-400">
                      Sections
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {(dept.sections ?? []).map((s) => (
                        <Badge key={s} tone="sky">
                          {s}
                        </Badge>
                      ))}
                    </div>
                  </div>
                </div>
              </CardBody>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'New department'}
        subtitle="Semesters and sections defined here feed the examination form."
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSubmit(onSubmit)} loading={saving}>
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Create department'}
            </Button>
          </>
        }
      >
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <Input
            label="Department name"
            placeholder="Computer Science & Engineering"
            error={errors.name?.message}
            {...register('name')}
          />
          <Input
            label="Code"
            placeholder="CSE"
            error={errors.code?.message}
            {...register('code')}
          />
          <Input
            label="Description (optional)"
            placeholder="Short note about the department"
            error={errors.description?.message}
            {...register('description')}
          />

          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">Semesters</legend>
            <div className="flex flex-wrap gap-2">
              {ALL_SEMESTERS.map((n) => (
                <label
                  key={n}
                  className={`cursor-pointer rounded-lg border px-3 py-1.5 text-sm transition-colors ${
                    selectedSemesters.includes(n)
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                      : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <input type="checkbox" value={n} className="sr-only" {...register('semesters')} />
                  Sem {n}
                </label>
              ))}
            </div>
            <FieldError message={errors.semesters?.message} />
          </fieldset>

          <Input
            label="Sections (comma separated)"
            placeholder="A, B, C"
            error={errors.sections?.message}
            {...register('sections')}
          />

          {serverError && (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {serverError}
            </p>
          )}
        </form>
      </Modal>
    </div>
  )
}

export default DepartmentsPage
