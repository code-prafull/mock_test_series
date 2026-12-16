/** Split-screen shell used by the login page. */
export function AuthLayout({ children }) {
  return (
    <div className="flex min-h-screen">
      {/* Brand panel */}
      <div className="hidden w-1/2 flex-col justify-between bg-gradient-to-br from-indigo-600 via-indigo-700 to-slate-900 p-10 text-white lg:flex">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-base font-bold">
            CSE
          </span>
          <span className="text-sm font-semibold">Online Examination Platform</span>
        </div>

        <div>
          <h1 className="max-w-md text-3xl font-semibold leading-snug">
            Department mock tests, conducted end to end.
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-indigo-100">
            Create question papers with images, schedule examinations, monitor students live,
            and publish evaluated results — all in one place.
          </p>
        </div>

        <ul className="space-y-2 text-sm text-indigo-100">
          <li>✓ Server-controlled examination timer</li>
          <li>✓ Automatic answer saving and submission</li>
          <li>✓ Real-time participation monitoring</li>
          <li>✓ Automatic evaluation and rankings</li>
        </ul>
      </div>

      {/* Form panel */}
      <div className="flex w-full items-center justify-center px-6 py-12 lg:w-1/2">
        <div className="w-full max-w-sm">{children}</div>
      </div>
    </div>
  )
}

export default AuthLayout
