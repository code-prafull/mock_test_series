import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'

import { studentsApi } from '../../services/api/students.api'
import { useApi } from '../../hooks/useApi'
import { useToast } from '../../hooks/useToast'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { formatDateTime } from '../../utils/format'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Input,
  LoadingState,
  Modal,
} from '../../components/ui'
import { describeApiError } from '../../services/apiError'

const PAGE_SIZE = 25
const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8]

/**
 * Creating needs a password; editing deliberately does not — resetting a
 * password is its own action with its own endpoint, so the edit form never
 * carries a field that would silently change somebody's credentials.
 */
const createSchema = z.object({
  name: z.string().trim().min(2, 'Name is too short').max(120),
  email: z.email('Enter a valid email address').trim().toLowerCase(),
  password: z.string().min(8, 'At least 8 characters').max(128),
  rollNumber: z.string().trim().toUpperCase().min(3, 'Too short').max(40),
  // Required in the form even though the API allows it to be absent: a
  // student with no department is invisible to every faculty "My Students"
  // list, which is a silent hole rather than an obvious error.
  department: z.string().trim().min(2, 'Required').max(80),
  semester: z.coerce.number().int().min(1).max(8),
  section: z.string().trim().toUpperCase().min(1, 'Required').max(10),
})

const editSchema = createSchema.omit({ password: true })

const resetSchema = z.object({
  password: z.string().min(8, 'At least 8 characters').max(128),
})

const EMPTY_FILTERS = { q: '', semester: '', section: '', isActive: '' }

const DEFAULT_CREATE = {
  name: '',
  email: '',
  password: '',
  rollNumber: '',
  department: '',
  semester: 5,
  section: '',
}

const DEFAULT_EDIT = {
  name: '',
  email: '',
  password: '',
  rollNumber: '',
  department: '',
  semester: 5,
  section: '',
}

export function StudentsPage() {
  useDocumentTitle('Students')
  const toast = useToast()

  const [draft, setDraft] = useState(EMPTY_FILTERS)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [page, setPage] = useState(1)

  const { data, loading, error, refetch } = useApi(() =>
    studentsApi.listPaged({ ...filters, page, limit: PAGE_SIZE }),
  )

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [saving, setSaving] = useState(false)
  const [serverError, setServerError] = useState(null)

  const [resetTarget, setResetTarget] = useState(null)
  const [resetting, setResetting] = useState(false)
  const [resetError, setResetError] = useState(null)

  // Two instances rather than one resolver swapped on `editing`: the
  // resolver is bound when the form is created, so a single form would keep
  // validating against whichever schema happened to be active first.
  const createForm = useForm({
    resolver: zodResolver(createSchema),
    defaultValues: DEFAULT_CREATE,
  })
  const editForm = useForm({
    resolver: zodResolver(editSchema),
    defaultValues: DEFAULT_EDIT,
  })
  const activeForm = editing ? editForm : createForm
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = activeForm

  const {
    register: registerReset,
    handleSubmit: handleResetSubmit,
    reset: resetResetForm,
    formState: { errors: resetErrors },
  } = useForm({ resolver: zodResolver(resetSchema), defaultValues: { password: '' } })

  const items = data?.items ?? []
  const pagination = data?.pagination

  function apply(event) {
    event.preventDefault()
    setFilters(draft)
    setPage(1)
    refetch({ ...draft, page: 1, limit: PAGE_SIZE })
  }

  function clear() {
    setDraft(EMPTY_FILTERS)
    setFilters(EMPTY_FILTERS)
    setPage(1)
    refetch({ ...EMPTY_FILTERS, page: 1, limit: PAGE_SIZE })
  }

  function goPage(next) {
    setPage(next)
    refetch({ ...filters, page: next, limit: PAGE_SIZE })
  }

  function openCreate() {
    setEditing(null)
    setServerError(null)
    // Explicit rather than `reset(...)`: this handler runs before the
    // re-render that swaps `activeForm`, so the destructured `reset` would
    // still belong to the edit form.
    createForm.reset(DEFAULT_CREATE)
    setModalOpen(true)
  }

  function openEdit(student) {
    setEditing(student)
    setServerError(null)
    editForm.reset({
      name: student.name,
      email: student.email,
      rollNumber: student.rollNumber ?? '',
      department: student.department ?? '',
      semester: student.semester ?? 5,
      section: student.section ?? '',
      // Carried through so the resolver has every key it expects; the edit
      // schema strips it before the request is built.
      password: '',
    })
    setModalOpen(true)
  }

  async function onSubmit(values) {
    setSaving(true)
    setServerError(null)
    try {
      if (editing) {
        await studentsApi.update(editing.id, values)
        toast.success(`${values.name} updated`)
      } else {
        await studentsApi.create(values)
        toast.success(`${values.name} created`)
      }
      setModalOpen(false)
      // `activeForm` here is the one this submit actually ran against —
      // `editing` cannot have changed mid-request.
      activeForm.reset(editing ? DEFAULT_EDIT : DEFAULT_CREATE)
      await refetch({ ...filters, page, limit: PAGE_SIZE })
    } catch (caught) {
      setServerError(describeApiError(caught, 'Could not save the student'))
    } finally {
      setSaving(false)
    }
  }

  async function deactivate(student) {
    if (!window.confirm(`Deactivate "${student.name}"? They will no longer be able to sign in.`)) return
    try {
      await studentsApi.remove(student.id)
      toast.success(`${student.name} deactivated`)
      await refetch({ ...filters, page, limit: PAGE_SIZE })
    } catch (caught) {
      toast.error(describeApiError(caught, 'Could not deactivate the student'))
    }
  }

  async function onResetSubmit(values) {
    setResetting(true)
    setResetError(null)
    try {
      await studentsApi.resetPassword(resetTarget.id, values.password)
      toast.success(`Password reset for ${resetTarget.name}`)
      setResetTarget(null)
      resetResetForm({ password: '' })
    } catch (caught) {
      setResetError(describeApiError(caught, 'Could not reset the password'))
    } finally {
      setResetting(false)
    }
  }

  const hasFilters = Object.values(filters).some(Boolean)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Students</h1>
          <p className="mt-1 text-sm text-slate-500">
            Create, search and manage student accounts (PRD 8.3).
          </p>
        </div>
        <Button onClick={openCreate}>+ New student</Button>
      </div>

      {/* ---------------- Filters ---------------- */}
      <Card>
        <CardBody>
          <form onSubmit={apply} className="flex flex-wrap items-end gap-3">
            <div className="w-full sm:w-64">
              <Input
                label="Search"
                placeholder="Name, email or roll number"
                value={draft.q}
                onChange={(event) => setDraft({ ...draft, q: event.target.value })}
              />
            </div>

            <div className="w-full sm:w-36">
              <label htmlFor="stuSem" className="mb-1.5 block text-sm font-medium text-slate-700">
                Semester
              </label>
              <select
                id="stuSem"
                value={draft.semester}
                onChange={(event) => setDraft({ ...draft, semester: event.target.value })}
                className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">All</option>
                {SEMESTERS.map((n) => (
                  <option key={n} value={n}>
                    Semester {n}
                  </option>
                ))}
              </select>
            </div>

            <div className="w-full sm:w-28">
              <Input
                label="Section"
                placeholder="A"
                value={draft.section}
                onChange={(event) => setDraft({ ...draft, section: event.target.value })}
              />
            </div>

            <div className="w-full sm:w-36">
              <label htmlFor="stuActive" className="mb-1.5 block text-sm font-medium text-slate-700">
                Status
              </label>
              <select
                id="stuActive"
                value={draft.isActive}
                onChange={(event) => setDraft({ ...draft, isActive: event.target.value })}
                className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">All</option>
                <option value="true">Active</option>
                <option value="false">Deactivated</option>
              </select>
            </div>

            <Button type="submit" variant="secondary">
              Apply
            </Button>
            {hasFilters && (
              <Button type="button" variant="ghost" onClick={clear}>
                Clear
              </Button>
            )}
          </form>
        </CardBody>
      </Card>

      {/* ---------------- List ---------------- */}
      {loading && !items.length && <LoadingState label="Loading students…" />}

      {error && (
        <Card>
          <CardBody>
            <div className="space-y-3">
              <p role="alert" className="text-sm text-rose-600">
                {error.message}
              </p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => refetch({ ...filters, page, limit: PAGE_SIZE })}
              >
                Try again
              </Button>
            </div>
          </CardBody>
        </Card>
      )}

      {!loading && !error && items.length === 0 && (
        <Card>
          <CardBody>
            <EmptyState
              icon="🎓"
              title={hasFilters ? 'No matching students' : 'No students yet'}
              description={
                hasFilters
                  ? 'No accounts match these filters.'
                  : 'Create the first student account to get your cohort on the platform.'
              }
              action={
                hasFilters ? (
                  <Button variant="secondary" size="sm" onClick={clear}>
                    Clear filters
                  </Button>
                ) : (
                  <Button onClick={openCreate}>Create student</Button>
                )
              }
            />
          </CardBody>
        </Card>
      )}

      {items.length > 0 && (
        <Card>
          <CardHeader
            title="All students"
            subtitle={`${pagination?.total ?? items.length} total · newest first`}
          />
          <CardBody>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
                    <th className="py-2 pr-4 font-medium">Student</th>
                    <th className="py-2 pr-4 font-medium">Roll no.</th>
                    <th className="py-2 pr-4 font-medium">Class</th>
                    <th className="py-2 pr-4 font-medium">Status</th>
                    <th className="py-2 pr-4 font-medium">Joined</th>
                    <th className="py-2 pr-4 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((student) => (
                    <tr key={student.id}>
                      <td className="py-3 pr-4">
                        <p className="font-medium text-slate-900">{student.name}</p>
                        <p className="text-xs text-slate-500">{student.email}</p>
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs text-slate-600">
                        {student.rollNumber ?? '—'}
                      </td>
                      <td className="py-3 pr-4 text-slate-600">
                        {student.department ?? '—'} · Sem {student.semester ?? '—'} ·{' '}
                        {student.section ?? '—'}
                      </td>
                      <td className="py-3 pr-4">
                        <Badge tone={student.isActive ? 'emerald' : 'rose'}>
                          {student.isActive ? 'Active' : 'Deactivated'}
                        </Badge>
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-400">
                        {formatDateTime(student.createdAt)}
                      </td>
                      <td className="py-3 pr-4 text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" onClick={() => openEdit(student)}>
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setResetTarget(student)
                              setResetError(null)
                              resetResetForm({ password: '' })
                            }}
                          >
                            Reset password
                          </Button>
                          {student.isActive && (
                            <Button variant="ghost" size="sm" onClick={() => deactivate(student)}>
                              Deactivate
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {pagination && pagination.totalPages > 1 && (
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!pagination.hasPrev || loading}
                  onClick={() => goPage(page - 1)}
                >
                  Previous
                </Button>
                <span className="text-xs text-slate-500">
                  Page {pagination.page} of {pagination.totalPages}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!pagination.hasNext || loading}
                  onClick={() => goPage(page + 1)}
                >
                  Next
                </Button>
              </div>
            )}
          </CardBody>
        </Card>
      )}

      {/* ---------------- Create / edit ---------------- */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'New student'}
        subtitle={
          editing
            ? 'Changing the department moves this student between class lists.'
            : 'The student signs in with this email and password.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSubmit(onSubmit)} loading={saving}>
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Create student'}
            </Button>
          </>
        }
      >
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <Input label="Full name" placeholder="Rahul Kumar" error={errors.name?.message} {...register('name')} />
          <Input
            label="Email address"
            type="email"
            placeholder="rahul@cse.edu"
            error={errors.email?.message}
            {...register('email')}
          />

          {!editing && (
            <Input
              label="Password"
              type="password"
              placeholder="At least 8 characters"
              error={errors.password?.message}
              {...register('password')}
            />
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Roll number"
              placeholder="21CSE001"
              error={errors.rollNumber?.message}
              {...register('rollNumber')}
            />
            <Input
              label="Department"
              placeholder="CSE"
              error={errors.department?.message}
              {...register('department')}
            />
            <div>
              <label htmlFor="stuFormSem" className="mb-1.5 block text-sm font-medium text-slate-700">
                Semester
              </label>
              <select
                id="stuFormSem"
                className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500"
                {...register('semester')}
              >
                {SEMESTERS.map((n) => (
                  <option key={n} value={n}>
                    Semester {n}
                  </option>
                ))}
              </select>
              {errors.semester && (
                <p role="alert" className="mt-1.5 text-xs text-rose-600">
                  {errors.semester.message}
                </p>
              )}
            </div>
            <Input
              label="Section"
              placeholder="A"
              error={errors.section?.message}
              {...register('section')}
            />
          </div>

          {serverError && (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {serverError}
            </p>
          )}
        </form>
      </Modal>

      {/* ---------------- Reset password ---------------- */}
      <Modal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={`Reset password`}
        subtitle={resetTarget ? `${resetTarget.name} · ${resetTarget.email}` : ''}
        footer={
          <>
            <Button variant="secondary" onClick={() => setResetTarget(null)}>
              Cancel
            </Button>
            <Button onClick={handleResetSubmit(onResetSubmit)} loading={resetting}>
              {resetting ? 'Resetting…' : 'Reset password'}
            </Button>
          </>
        }
      >
        <form onSubmit={handleResetSubmit(onResetSubmit)} noValidate className="space-y-4">
          <Input
            label="New password"
            type="password"
            placeholder="At least 8 characters"
            error={resetErrors.password?.message}
            {...registerReset('password')}
          />
          {resetError && (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {resetError}
            </p>
          )}
        </form>
      </Modal>
    </div>
  )
}

export default StudentsPage
