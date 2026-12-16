import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { authApi } from '../../services/api/auth.api'
import { forgotPasswordSchema } from './authSchemas'
import { AuthLayout } from '../../layouts/AuthLayout'
import { Button, Input } from '../../components/ui'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'

export function ForgotPasswordPage() {
  useDocumentTitle('Reset password')
  const [sent, setSent] = useState(false)
  const [serverError, setServerError] = useState(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: '' } })

  async function onSubmit(values) {
    setServerError(null)
    try {
      await authApi.forgotPassword(values)
      setSent(true)
    } catch (error) {
      setServerError(error.message)
    }
  }

  return (
    <AuthLayout>
      <div className="mb-8">
        <h1 className="text-2xl font-semibold text-slate-900">Reset your password</h1>
        <p className="mt-1.5 text-sm text-slate-500">
          We will send reset instructions to your institutional email.
        </p>
      </div>

      {sent ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          If that address is registered, reset instructions are on the way.
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <Input
            label="Email address"
            type="email"
            autoComplete="email"
            placeholder="you@cse.college.edu"
            error={errors.email?.message}
            {...register('email')}
          />

          {serverError && (
            <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {serverError}
            </p>
          )}

          <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
            Send reset link
          </Button>
        </form>
      )}

      <p className="mt-6 text-center text-sm text-slate-500">
        <Link to="/login" className="font-medium text-indigo-600 hover:underline">
          Back to sign in
        </Link>
      </p>
    </AuthLayout>
  )
}

export default ForgotPasswordPage
