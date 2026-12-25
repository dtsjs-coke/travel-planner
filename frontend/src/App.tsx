import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import V2App from './features/shell/V2App'

const queryClient = new QueryClient()

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <V2App />
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  )
}

export default App
