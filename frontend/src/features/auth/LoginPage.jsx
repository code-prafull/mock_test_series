import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useDispatch, useSelector } from 'react-redux'
import { useLocation, useNavigate, Link } from 'react-router-dom'
import { login, clearAuthError } from '../../store/slices/authSlice'
import { homePathFor } from '../../routes/paths'
import { loginSchema } from './authSchemas'
import { AuthLayout } from '../../layouts/AuthLayout'
import { Button, Input } from '../../components/ui'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'

export function LoginPage() {
  useDocumentTitle('Sign in')
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const location = useLocation()
  const { error, isLoading, user, initialized } = useSelector((state) => state.auth)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  })

  // Clear a stale error when the page mounts or the user starts typing.
  useEffect(() => {
    dispatch(clearAuthError())
  }, [dispatch])

  useEffect(() => {
    if (initialized && user) {
      const from = location.state?.from
      navigate(from || homePathFor(user.role), { replace: true })
    }
  }, [initialized, user, navigate, location.state])

  async function onSubmit(values) {
    const result = await dispatch(login(values))
    if (login.rejected.match(result)) return // error is rendered from the slice
    const from = location.state?.from
    navigate(from || homePathFor(result.payload?.role), { replace: true })
  }

  const submitting = isLoading || isSubmitting

  return (
    <AuthLayout>
      <div className="mb-8">
        <h1 className="text-2xl font-semibold text-slate-900">Welcome back</h1>
        <p className="mt-1.5 text-sm text-slate-500">
          Sign in with your institutional email to continue.
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Input
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="you@cse.college.edu"
          error={errors.email?.message}
          {...register('email')}
        />

        <Input
          label="Password"
          type="password"
          autoComplete="current-password"
          placeholder="••••••••"
          error={errors.password?.message}
          {...register('password')}
        />

        {error && (
          <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between text-sm">
          <label className="flex items-center gap-2 text-slate-600">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300" />
            Remember me
          </label>
          <Link to="/forgot-password" className="font-medium text-indigo-600 hover:underline">
            Forgot password?
          </Link>
        </div>

        <Button type="submit" size="lg" className="w-full" loading={submitting}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>

      <p className="mt-6 text-center text-xs text-slate-400">
        New student?{' '}
        <Link to="/register" className="font-medium text-indigo-600 hover:underline">
          Create an account
        </Link>
      </p>
      <p className="mt-2 text-center text-xs text-slate-400">
        Faculty and HOD accounts are created by the department.
      </p>
    </AuthLayout>
  )
}

export default LoginPage
