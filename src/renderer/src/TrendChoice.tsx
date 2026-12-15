import { createContext, useContext } from 'react'
import { DEFAULT_TREND_CHOICE, type TrendChoice } from '@shared/trend'

export const TrendChoiceContext = createContext<{
  choice: TrendChoice
  onChoice: (choice: TrendChoice) => void
}>({ choice: DEFAULT_TREND_CHOICE, onChoice: () => {} })

export function useTrendChoice(): React.ContextType<typeof TrendChoiceContext> {
  return useContext(TrendChoiceContext)
}
