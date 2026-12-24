import { DisplayClock } from './DisplayClock'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { App } from './App'
import { createQueryClient } from './query-client'
import { startTimings } from './timings'
import './theme.css'

// One client for the app's lifetime (ADR-0028): its cache is what makes a revisit instant.
const queryClient = createQueryClient(window.agentshed.keptTurnsUnits)

startTimings()

const el = document.getElementById('root')
if (el) {
  createRoot(el).render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <DisplayClock><App /></DisplayClock>
      </QueryClientProvider>
    </React.StrictMode>
  )
}
