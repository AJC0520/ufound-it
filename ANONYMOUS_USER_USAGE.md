# Anonymous User Authentication - Usage Guide

## Quick Start

### For Frontend Developers

#### 1. Create an Anonymous User

```typescript
import { useCreateAnonymousUser } from '@/hooks/use-auth'

function LoginButton() {
  const { createUser, loading, error } = useCreateAnonymousUser()

  const handleLogin = async () => {
    const payload = await createUser()
    if (payload) {
      console.log('Created user:', payload.user.username)
      // Key is automatically saved to localStorage
    }
  }

  return (
    <button onClick={handleLogin} disabled={loading}>
      {loading ? 'Creating account...' : 'Create Anonymous Account'}
    </button>
  )
}
```

#### 2. Get the Current User

```typescript
import { useCurrentUser } from '@/hooks/use-auth'

function UserProfile() {
  const { user, loading, error } = useCurrentUser()

  if (loading) return <div>Loading...</div>
  if (!user) return <div>Not logged in</div>

  return <div>Welcome, {user.username}!</div>
}
```

#### 3. Logout

```typescript
import { useLogout } from '@/hooks/use-auth'

function LogoutButton() {
  const logout = useLogout()
  return <button onClick={logout}>Logout</button>
}
```

### For Backend Developers

#### 1. Access the Current User in a Resolver

```typescript
export const resolvers = {
  Query: {
    me: (_parent: unknown, _args: unknown, context: { user: User | null }) =>
      context.user ?? null,
  },
  Mutation: {
    favoriteOrUnfavorite: (
      _parent: unknown,
      { sightingId }: { sightingId: number },
      context: { user: User | null },
    ) => {
      if (!context.user) {
        throw new GraphQLError('Must be authenticated', {
          extensions: { code: 'UNAUTHENTICATED' },
        })
      }
      // Use context.user.id to associate with the sighting
    },
  },
}
```

#### 2. Create a User Programmatically

```typescript
import { createAnonymousUser } from '@/db/users'

const { user, key } = await createAnonymousUser()
console.log(`User ${user.username} created, key returned once: ${key}`)
```

#### 3. Look Up a User by Key

```typescript
import { hashKey, findUserByKeyHash } from '@/db/users'

const key = 'the-key-from-client'
const keyHash = hashKey(key)
const user = await findUserByKeyHash(keyHash)

if (user) {
  console.log('User found:', user.username)
} else {
  console.log('Invalid key')
}
```

## Design Principles

### Key Security

- **Generated**: 32 random bytes (256 bits) per user
- **Hashed**: PBKDF2-SHA256 with 100,000 iterations before storage
- **One-time**: Returned to client only once; client must save it
- **Verified**: Each request hashes the key again and looks it up

### User Creation

- **Lazy**: Create only when user first needs to submit or favorite
- **Automatic**: Hook handles storage automatically
- **Persistent**: Key remains in localStorage across sessions

### Error Handling

- **No auth**: Missing or invalid key returns `null`, not an error
- **Required auth**: Mutations can explicitly require auth and throw `UNAUTHENTICATED`
- **Database errors**: Handled gracefully, default to no user

## Common Patterns

### Require Authentication for a Mutation

```typescript
const myMutation = async (_parent, args, { user }) => {
  if (!user) {
    throw new GraphQLError('Authentication required', {
      extensions: { code: 'UNAUTHENTICATED' },
    })
  }
  // Use user.id here
}
```

### Auto-Create User on First Action

```typescript
function FavoriteButton({ sightingId }) {
  const { user } = useCurrentUser()
  const { createUser } = useCreateAnonymousUser()
  const [favorite, { loading }] = useMutation(FAVORITE_MUTATION)

  const handleFavorite = async () => {
    if (!user) {
      await createUser() // Auto-create if needed
    }
    favorite({ variables: { sightingId } })
  }

  return <button onClick={handleFavorite} disabled={loading}>♥</button>
}
```

### Display Login State

```typescript
function Header() {
  const { user } = useCurrentUser()
  const logout = useLogout()

  return (
    <header>
      {user ? (
        <div>
          <span>@{user.username}</span>
          <button onClick={logout}>Logout</button>
        </div>
      ) : (
        <LoginButton />
      )}
    </header>
  )
}
```

## Testing

### Test with Database (Backend)

```bash
# Load .env, run db tests
npx tsx --env-file=.env --test src/db/users.test.ts

# Run integration tests
npx tsx --env-file=.env --test src/integration.test.ts
```

### Test Manually (Frontend & Backend)

1. Open DevTools → Network tab
2. Call `createAnonymousUser` mutation
3. Verify response has `key` and `user`
4. Check DevTools → Application → LocalStorage → `auth_key`
5. Reload page
6. Call `me` query
7. Verify it returns the same user (proves key is being sent)

## Debugging

### Check Stored Key

```javascript
// Browser console
localStorage.getItem('auth_key')
// Returns: "abc123..." or null
```

### Clear Stored Key (Logout)

```javascript
// Browser console
localStorage.removeItem('auth_key')
// Then reload or call me query again
```

### Debug Key Hashing

```typescript
import { hashKey } from '@/db/users'

const key = 'test-key'
const hash = hashKey(key)
console.log(`Key: ${key}`)
console.log(`Hash: ${hash}`)
// Hash is consistent for the same key
```

### Check Request Headers

```typescript
// In browser Network tab
// Look for Authorization header
Authorization: Bearer abc123...
```

## Troubleshooting

### Me Query Returns Null

- ❌ Key not stored: Check localStorage
- ❌ Key modified: Key must be exact (case-sensitive)
- ❌ Server restarted: Old keys still work (stored hashes don't expire)
- ✅ Actually not authenticated: Expected, no error

### Can't Create User

- ❌ Database not running: Check DB_HOST, DB_PORT
- ❌ Mutation not in schema: Rebuild backend
- ✅ Credentials wrong: Check .env DB_USER, DB_PASSWORD

### Key Not Sent in Requests

- ❌ Apollo link not configured: Check `createAuthLink()` in client.ts
- ❌ Link in wrong order: Auth link must come before HttpLink
- ❌ Key cleared: Check if logout was called

## Performance

### What's Cached

- ✅ Sightings: Cached by Apollo per search/filter/sort
- ❌ Current user: Always fresh from server (network-only policy)

### Why Current User Isn't Cached

- User preferences might change on other tabs
- Key might be cleared elsewhere
- Consistency across devices

### Optimize if Needed

```typescript
// To cache user for 5 minutes:
const { data } = useQuery(ME_QUERY, {
  fetchPolicy: 'cache-first',
  pollInterval: 5 * 60 * 1000, // Re-fetch every 5 min
})
```

## Next Steps

### Before Favorites

1. Integrate with form submission (auto-create user if needed)
2. Test in real browser with localStorage
3. Add logout button to UI

### For Favorites Feature

1. Use `context.user.id` in favor endpoint
2. Require auth (throw UNAUTHENTICATED if no user)
3. Query favorites by user_id

### For Production

1. Ensure HTTPS (keys over plaintext = bad)
2. Review CSP headers (localStorage access)
3. Consider key rotation/expiration
4. Set up monitoring for key lookup failures
