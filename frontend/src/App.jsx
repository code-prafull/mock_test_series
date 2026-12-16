import { RouterProvider } from 'react-router-dom'
import router from './routes'
import { AppBootstrap } from './routes/AppBootstrap'

/**
 * Application root.
 * AppBootstrap restores the session (and server clock) once at startup;
 * the router then renders the correct role-guarded dashboard.
 */
export default function App() {
  return (
    <AppBootstrap>
      <RouterProvider router={router} />
    </AppBootstrap>
  )
}
