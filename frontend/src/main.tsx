import { ApolloProvider } from '@apollo/client/react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router'
import './index.css'
import App from './App.tsx'
import { apolloClient } from './graphql/client.ts'

// Hash URLs (/project2/#/sightings/1) need no server rewrite rules, so
// refreshing or sharing a deep link works on the course VM as-is.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ApolloProvider client={apolloClient}>
      <HashRouter>
        <App />
      </HashRouter>
    </ApolloProvider>
  </StrictMode>,
)
