import { useState } from 'react'
import { useDispatch } from 'react-redux'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'

import { authApi } from '../../services/api/auth.api'
import { userUpdated } from '../../store/slices/authSlice'
import { STORAGE_KEYS } from '../../constants'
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
  Input,
  LoadingState,
  Modal,
} from '../../components/ui'
import { describeApiError } from '../../services/apiError'

const nameSchema = z.object({
  name: z.string().trim().min(2, 'Name is too short').max(120),
})

/**
 * Two refinements rather than one: they report different mistakes, and a
 * single combined message would tell a user who mistyped confirmation
 * that their password "must be different from the current one".
 */
const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password').max(128),
    newPassword: z.string().min(10, 'At least 10 characters').max(128),
    confirmPassword: z.string().min(1, 'Confirm the new password').max(128),
  })
  .refine((value) => value.newPassword === value.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  })
  .refine((value) => value.newPassword !== value.currentPassword, {
    message: 'New password must be different from the current one',
    path: ['newPassword'],
  })

const ROLE_LABEL = {
  HOD: 'Head of Department',
  FACULTY: 'Faculty',
  STUDENT: 'Student',
}

const ROLE_TONE = { HOD: 'indigo', FACULTY: 'sky', STUDENT: 'emerald' }

/**
 * What the account actually holds, ordered for reading rather than for the
 * schema. Role-specific rows are spliced in after the shared ones so a
 * student and a faculty member see the same page shape with their own
 * academic facts in the same place.
 */
function detailRows(user) {
  const rows = [
    ['Role', ROLE_LABEL[user.role] ?? user.role],
    ['Email', user.email],
    ['Status', user.isActive ? 'Active' : 'Deactivated'],
    ['Last sign-in', user.lastLoginAt ? formatDateTime(user.lastLoginAt) : 'Never'],
    ['Member since', formatDateTime(user.createdAt)],
  ]

  const academic =
    user.role === 'STUDENT'
      ? [
          ['Roll number', user.rollNumber ?? '—'],
          ['Department', user.department ?? '—'],
          ['Semester', user.semester ? `Semester ${user.semester}` : '—'],
          ['Section', user.section ?? '—'],
        ]
      : user.role === 'FACULTY'
        ? [
            ['Employee ID', user.employeeId ?? '—'],
            ['Department', user.department ?? '—'],
            [
              'Assigned subjects',
              (user.assignedSubjects ?? []).length
                ? user.assignedSubjects.join(', ')
                : '—',
            ],
          ]
        : []

  // Status onwards is shared; academic facts sit between email and status.
  return [...rows.slice(0, 2), ...academic, ...rows.slice(2)]
}

/**
 * Profile and password (PRD — "update your contact details and password").
 *
 * One page serves all three roles: the details grid is built from the
 * account itself, so a HOD, a faculty member and a student each see their
 * own facts without three near-identical screens.
 *
 * Name and password are the only writes available. Email is shown but not
 * editable — it is the login identifier for every role, and there is no
 * address-verification step to safely change it.
 */
export function ProfilePage() {
  useDocumentTitle('Profile')
  const dispatch = useDispatch()
  const toast = useToast()

  const { data: user, loading, error, refetch, setData } = useApi(() => authApi.me())

  const [nameOpen, setNameOpen] = useState(false)
  const [savingName, setSavingName] = useState(false)
  const [nameError, setNameError] = useState(null)

  const [pwError, setPwError] = useState(null)
  const [savingPw, setSavingPw] = useState(false)

  const {
    register: registerName,
    handleSubmit: handleSubmitName,
    reset: resetName,
    formState: { errors: nameErrors },
  } = useForm({ resolver: zodResolver(nameSchema), defaultValues: { name: '' } })

  const {
    register: registerPw,
    handleSubmit: handleSubmitPw,
    reset: resetPw,
    formState: { errors: pwErrors },
  } = useForm({ resolver: zodResolver(passwordSchema), defaultValues: {
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  } })

  function openNameEdit() {
    setNameError(null)
    resetName({ name: user?.name ?? '' })
    setNameOpen(true)
  }

  async function onSubmitName(values) {
    setSavingName(true)
    setNameError(null)
    try {
      const updated = await authApi.updateProfile(values)
      setData(updated)
      // The sidebar reads this from Redux, so it has to move with the row.
      dispatch(userUpdated({ name: updated.name }))
      setNameOpen(false)
      toast.success('Profile updated')
    } catch (caught) {
      setNameError(describeApiError(caught, 'Could not update your profile'))
    } finally {
      setSavingName(false)
    }
  }

  async function onSubmitPassword(values) {
    setSavingPw(true)
    setPwError(null)
    try {
      const token = await authApi.changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      })
      // The change bumps tokenVersion and revokes the token this request
      // used, so the fresh one from the response has to replace it or the
      // next API call 401s.
      if (token) localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, token)
      resetPw({ currentPassword: '', newPassword: '', confirmPassword: '' })
      toast.success('Password updated — other sessions were signed out')
      await refetch()
    } catch (caught) {
      setPwError(describeApiError(caught, 'Could not change your password'))
    } finally {
      setSavingPw(false)
    }
  }

  if (loading && !user) return <LoadingState label="Loading your profile…" />

  if (error && !user) {
    return (
      <Card>
        <CardBody>
          <div className="space-y-3">
            <p role="alert" className="text-sm text-rose-600">
              {error.message}
            </p>
            <Button variant="secondary" size="sm" onClick={() => refetch()}>
              Try again
            </Button>
          </div>
        </CardBody>
      </Card>
    )
  }

  if (!user) return null

  const initial = (user.name ?? '?').trim().charAt(0).toUpperCase()

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Profile</h1>
        <p className="mt-1 text-sm text-slate-500">
          Your account details and password. Academic assignments are managed by the HOD.
        </p>
      </div>

      {/* ---------------- Account ---------------- */}
      <Card>
        <CardHeader
          title="Account"
          subtitle="How you appear across the platform"
          actions={
            <Button variant="secondary" size="sm" onClick={openNameEdit}>
              Edit name
            </Button>
          }
        />
        <CardBody>
          <div className="flex flex-wrap items-center gap-4 pb-5">
            <span
              aria-hidden="true"
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-2xl font-semibold text-white"
            >
              {initial}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-lg font-semibold text-slate-900">{user.name}</p>
                <Badge tone={ROLE_TONE[user.role] ?? 'slate'}>
                  {ROLE_LABEL[user.role] ?? user.role}
                </Badge>
              </div>
              <p className="truncate text-sm text-slate-500">{user.email}</p>
            </div>
          </div>

          <dl className="grid gap-x-6 gap-y-4 border-t border-slate-100 pt-5 sm:grid-cols-2 lg:grid-cols-3">
            {detailRows(user).map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-400">
                  {label}
                </dt>
                <dd className="mt-1 break-words text-sm text-slate-700">{value}</dd>
              </div>
            ))}
          </dl>
        </CardBody>
      </Card>

      {/* ---------------- Password ---------------- */}
      <Card>
        <CardHeader
          title="Change password"
          subtitle="Changing it signs out every other session"
        />
        <CardBody>
          <form
            onSubmit={handleSubmitPw(onSubmitPassword)}
            noValidate
            className="max-w-md space-y-4"
          >
            <Input
              label="Current password"
              type="password"
              autoComplete="current-password"
              error={pwErrors.currentPassword?.message}
              {...registerPw('currentPassword')}
            />
            <Input
              label="New password"
              type="password"
              autoComplete="new-password"
              placeholder="At least 10 characters"
              error={pwErrors.newPassword?.message}
              {...registerPw('newPassword')}
            />
            <Input
              label="Confirm new password"
              type="password"
              autoComplete="new-password"
              error={pwErrors.confirmPassword?.message}
              {...registerPw('confirmPassword')}
            />

            {pwError && (
              <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {pwError}
              </p>
            )}

            <Button type="submit" loading={savingPw}>
              {savingPw ? 'Updating…' : 'Update password'}
            </Button>
          </form>
        </CardBody>
      </Card>

      {/* ---------------- Edit name ---------------- */}
      <Modal
        open={nameOpen}
        onClose={() => setNameOpen(false)}
        title="Edit name"
        subtitle="This is how your name appears in lists and audit entries."
        footer={
          <>
            <Button variant="secondary" onClick={() => setNameOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSubmitName(onSubmitName)} loading={savingName}>
              {savingName ? 'Saving…' : 'Save changes'}
            </Button>
          </>
        }
      >
        <form onSubmit={handleSubmitName(onSubmitName)} noValidate className="space-y-4">
          <Input
            label="Full name"
            placeholder="Rahul Kumar"
            error={nameErrors.name?.message}
            {...registerName('name')}
          />
          {nameError && (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {nameError}
            </p>
          )}
        </form>
      </Modal>
    </div>
  )
}

export default ProfilePage
