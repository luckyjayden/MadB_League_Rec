import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BackendProvider } from '@/app/BackendContext'
import { AuthProvider } from '@/app/AuthContext'
import { createAppRouter } from '@/app/router'
import './index.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: true },
  },
})
const router = createAppRouter()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BackendProvider>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </BackendProvider>
    </QueryClientProvider>
  </StrictMode>,
)
