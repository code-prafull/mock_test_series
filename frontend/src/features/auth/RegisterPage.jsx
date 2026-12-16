import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useNavigate } from 'react-router-dom'
import { useState } from 'react'
import { authApi } from '../../services/api/auth.api'
import { registerSchema } from './authSchemas'
import { AuthLayout } from '../../layouts/AuthLayout'
import { Button, Input } from '../../components/ui'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { useToast } from '../../hooks/useToast'
import { describeApiError } from '../../services/apiError'

const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8]
const SECTIONS = ['A', 'B', 'C', 'D']

export function RegisterPage() {
  useDocumentTitle('Create account')
  const navigate = useNavigate()
  const toast = useToast()
  const [serverError, setServerError] = useState(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      name: '',
      email: '',
      password: '',
      confirmPassword: '',
      rollNumber: '',
      semester: '',
      section: '',
      department: 'CSE',
    },
  })

  async function onSubmit(values) {
    setServerError(null)
    const { confirmPassword: _confirm, ...payload } = values

    try {
      await authApi.register(payload)
      toast.success('Account created — you can sign in now')
      navigate('/login', { replace: true })
    } catch (error) {
      setServerError(describeApiError(error, 'Registration failed'))
    }
  }

  return (
    <AuthLayout>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-900">Create your account</h1>
        <p className="mt-1.5 text-sm text-slate-500">
          Register with your college email to start attempting tests.
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Input
          label="Full name"
          autoComplete="name"
          placeholder="Asha Verma"
          error={errors.name?.message}
          {...register('name')}
        />

        <Input
          label="College email"
          type="email"
          autoComplete="email"
          placeholder="you@cse.college.edu"
          error={errors.email?.message}
          {...register('email')}
        />

        <Input
          label="Roll number"
          placeholder="21CSE042"
          error={errors.rollNumber?.message}
          {...register('rollNumber')}
        />

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="semester"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Semester
            </label>
            <select
              id="semester"
              aria-invalid={errors.semester ? 'true' : undefined}
              className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500"
              {...register('semester')}
            >
              <option value="">Select</option>
              {SEMESTERS.map((s) => (
                <option key={s} value={s}>
                  Semester {s}
                </option>
              ))}
            </select>
            {errors.semester && (
              <p role="alert" className="mt-1.5 text-xs text-rose-600">
                {errors.semester.message}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="section" className="mb-1.5 block text-sm font-medium text-slate-700">
              Section
            </label>
            <select
              id="section"
              aria-invalid={errors.section ? 'true' : undefined}
              className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500"
              {...register('section')}
            >
              <option value="">Select</option>
              {SECTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            {errors.section && (
              <p role="alert" className="mt-1.5 text-xs text-rose-600">
                {errors.section.message}
              </p>
            )}
          </div>
        </div>

        <Input
          label="Password"
          type="password"
          autoComplete="new-password"
          placeholder="At least 10 characters"
          error={errors.password?.message}
          {...register('password')}
        />

        <Input
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          placeholder="Repeat your password"
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />

        {serverError && (
          <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {serverError}
          </p>
        )}

        <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
          {isSubmitting ? 'Creating account…' : 'Create account'}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-slate-500">
        Already registered?{' '}
        <Link to="/login" className="font-medium text-indigo-600 hover:underline">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  )
}

export default RegisterPage
