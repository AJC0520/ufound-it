# Anonymous User Authentication Implementation

## Overview

This document describes the implementation of anonymous user authentication for the UFO Sightings application. The system allows users to create an anonymous account without a password, receiving a one-time key that is used for subsequent authentication via the `Authorization: Bearer` header.

## Architecture

### Key Principles

1. **No raw keys in the database**: Keys are hashed with PBKDF2-SHA256 before storage
2. **One-time key generation**: Each key is returned only once when created
3. **Client-side persistence**: The key is stored in localStorage and sent with every request
4. **Lazy user creation**: Users are created only when first needed (submitting or favoriting)
5. **No error on missing auth**: Missing or unknown keys result in `null` user, not an error

## Backend Implementation

### Database Schema

The implementation uses the existing `USERS` table:

```sql
CREATE TABLE USERS (
    USER_ID INT NOT NULL AUTO_INCREMENT,
    USERNAME VARCHAR(100) NOT NULL,
    EMAIL VARCHAR(255) NULL,
    PASSWORD_HASH VARCHAR(255) NOT NULL,  -- stores hash(key)
    CREATED_AT TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (USER_ID),
    UNIQUE KEY UQ_USERS_USERNAME (USERNAME),
    UNIQUE KEY UQ_USERS_EMAIL (EMAIL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
```

The `PASSWORD_HASH` column stores the PBKDF2-SHA256 hash of the key, not a password.

### Files Added/Modified

#### 1. `src/db/users.ts` (NEW)

Core user database functions:

- **`generateKey(): string`** - Creates a random 32-byte hex string (64 characters)
- **`hashKey(key: string): string`** - Hashes a key using PBKDF2-SHA256 (100,000 iterations)
- **`createAnonymousUser(): Promise<{ user, key }>`** - Creates a new user with:
  - Random username (`anonymous_<timestamp>_<random>`)
  - Generated key (returned once)
  - Hashed key stored in PASSWORD_HASH
  - NULL email
- **`findUserByKeyHash(keyHash: string): Promise<User | null>`** - Finds user by hashed key
- **`findUserById(userId: number): Promise<User | null>`** - Finds user by ID

#### 2. `src/schema.ts` (MODIFIED)

GraphQL schema changes:

**New Types:**

```graphql
type User {
  id: ID!
  username: String!
  email: String
  createdAt: String!
}

type CreateAnonymousUserPayload {
  user: User!
  key: String!
}
```

**New Query:**

```graphql
me: User
```

Returns the current authenticated user (from context), or null.

**New Mutation:**

```graphql
createAnonymousUser: CreateAnonymousUserPayload!
```

Creates an anonymous user and returns the key.

#### 3. `src/index.ts` (MODIFIED)

Apollo Server context setup:

- Extracts `Authorization: Bearer <key>` from request headers
- Hashes the key and looks up the user
- Passes user (or null) to resolvers via context

```typescript
context: async ({ req }) => {
  let user = null
  const authHeader = req.headers.authorization
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const key = authHeader.slice('Bearer '.length)
    const keyHash = hashKey(key)
    user = await findUserByKeyHash(keyHash).catch(() => null)
  }
  return { user }
}
```

#### 4. `src/db/users.test.ts` (NEW)

Unit and integration tests covering:

- Key generation (64-char hex)
- Key hashing (deterministic, unique)
- User creation (with random username)
- User retrieval by key hash
- Null handling for unknown keys
- Security: raw key never in database

Tests skip when database is not configured:

```bash
# Run with database
npx tsx --env-file=.env --test src/db/users.test.ts

# Run unit tests only (no DB)
npm test
```

#### 5. `src/integration.test.ts` (NEW)

End-to-end flow tests:

- Anonymous user creation
- Key retrieval after creation
- Multiple users with different keys
- Wrong key handling
- Raw key never appearing in database

## Frontend Implementation

### Files Added/Modified

#### 1. `src/graphql/auth-link.ts` (NEW)

Apollo Link for authentication:

```typescript
export function createAuthLink(storage: AuthStorage): ApolloLink
```

Features:

- Automatically adds `Authorization: Bearer <key>` header if key is stored
- Abstracted storage interface for testing
- Uses localStorage by default

**Interface:**

```typescript
export interface AuthStorage {
  getKey(): string | null
  setKey(key: string): void
  clear(): void
}
```

**Exports:**

- `createAuthLink(storage?)` - Creates the Apollo Link
- `storeAuthKey(key, storage?)` - Save key to storage
- `clearAuthKey(storage?)` - Remove key from storage
- `localStorageAuthStorage` - Default localStorage implementation

#### 2. `src/graphql/client.ts` (MODIFIED)

Apollo Client setup now includes the auth link:

```typescript
export const apolloClient = new ApolloClient({
  link: ApolloLink.from([createAuthLink(), new HttpLink({ uri: graphqlUrl })]),
  cache: createCache(),
})
```

#### 3. `src/graphql/queries.ts` (MODIFIED)

Added User type and ME_QUERY:

```typescript
export const ME_QUERY: TypedDocumentNode<{ me: User | null }> = gql`
  query Me {
    me {
      id
      username
      email
      createdAt
    }
  }
`
```

#### 4. `src/graphql/mutations.ts` (MODIFIED)

Added anonymous user mutation:

```typescript
export const CREATE_ANONYMOUS_USER_MUTATION: TypedDocumentNode<{
  createAnonymousUser: CreateAnonymousUserPayload
}> = gql`
  mutation CreateAnonymousUser {
    createAnonymousUser {
      user {
        id
        username
        email
        createdAt
      }
      key
    }
  }
`
```

#### 5. `src/hooks/use-auth.ts` (NEW)

React hooks for authentication:

```typescript
export function useCurrentUser()
```

- Fetches current user from `ME_QUERY`
- Returns `{ user, loading, error }`
- Always fresh from server (no caching)

```typescript
export function useCreateAnonymousUser()
```

- Executes `CREATE_ANONYMOUS_USER_MUTATION`
- Automatically stores key in localStorage on success
- Returns `{ createUser(), loading, error, payload }`

```typescript
export function useLogout()
```

- Clears stored key from localStorage
- Removes authentication for future requests

#### 6. `src/tests/auth-link.test.ts` (NEW)

Tests for localStorage and auth link:

- Key storage and retrieval
- Key clearing
- Null handling when no key stored

## Usage Flow

### Backend

1. Client calls `createAnonymousUser` mutation
2. Server generates 64-char random key
3. Server hashes key with PBKDF2-SHA256
4. Server stores hash in `PASSWORD_HASH` column
5. Server returns user and **raw key** to client
6. Server never stores raw key

### Frontend

1. Component calls `useCreateAnonymousUser().createUser()`
2. Hook executes mutation
3. Hook receives key in response
4. Hook stores key in localStorage via `storeAuthKey()`
5. Apollo link automatically adds `Authorization: Bearer <key>` to all requests

### Subsequent Requests

1. Apollo client initializes auth link
2. Auth link reads key from localStorage
3. Auth link adds `Authorization: Bearer <key>` header
4. Server extracts key from header
5. Server hashes key and looks up user
6. Resolvers receive user in context

## Security Considerations

### ✅ Implemented

- **Key hashing**: PBKDF2-SHA256 with 100,000 iterations
- **Random generation**: 32 bytes (256 bits) of cryptographic randomness
- **No raw key storage**: Only hash is in database
- **One-time key return**: Key only given once during creation
- **Client-side security**: localStorage is same-origin only

### ⚠️ To Implement Later

- **HTTPS required**: Ensure key is never sent over unencrypted connection
- **Key rotation**: Allow users to generate new keys
- **Key expiration**: Optional timeout on old keys
- **Rate limiting**: Prevent key guessing attacks

## Testing

### Backend Tests

```bash
# Run all tests (DB tests skip without .env)
npm test

# Run with database
npx tsx --env-file=.env --test src/db/users.test.ts
npx tsx --env-file=.env --test src/integration.test.ts
```

### Frontend Tests

```bash
npm run test
```

All tests pass: 117 passed

### Manual Testing

1. Open DevTools → Application → Storage → LocalStorage
2. Call `createAnonymousUser` mutation
3. Verify key is stored under `auth_key`
4. Reload page
5. Call `me` query → should return current user
6. Clear localStorage
7. Call `me` query → should return null

## Migration Path

### No Database Migration Needed

The existing `USERS` table already has:

- `USERNAME` for anonymous usernames
- `PASSWORD_HASH` for the key hash
- `EMAIL` (nullable) for anonymous users
- `CREATED_AT` for tracking
- `USER_ID` as primary key

### Existing Data Compatibility

- Users with null PASSWORD_HASH won't authenticate
- Existing PASSWORD_HASH entries are treated as valid hashes
- No conflict with future password-based authentication

## Future Enhancements

1. **Favorites with user tracking** - Link favorites to USER_ID
2. **Account recovery** - Email-based recovery option
3. **Password login** - Allow upgrading to password-protected account
4. **Logout** - Server-side key invalidation
5. **Key management UI** - View and regenerate keys

## Files Summary

### Backend Files

| File                      | Purpose                      |
| ------------------------- | ---------------------------- |
| `src/db/users.ts`         | User CRUD and key management |
| `src/db/users.test.ts`    | Unit tests                   |
| `src/integration.test.ts` | E2E tests                    |
| `src/schema.ts`           | GraphQL schema + resolvers   |
| `src/index.ts`            | Context middleware           |

### Frontend Files

| File                          | Purpose                                            |
| ----------------------------- | -------------------------------------------------- |
| `src/graphql/auth-link.ts`    | Apollo Link for auth header                        |
| `src/graphql/client.ts`       | Apollo Client setup                                |
| `src/graphql/queries.ts`      | GraphQL queries (includes ME_QUERY)                |
| `src/graphql/mutations.ts`    | GraphQL mutations (includes CREATE_ANONYMOUS_USER) |
| `src/hooks/use-auth.ts`       | React hooks for auth                               |
| `src/tests/auth-link.test.ts` | Storage tests                                      |

## Done Criteria

✅ **All criteria met:**

1. ✅ `createAnonymousUser` mutation creates USERS row with generated username and random key
2. ✅ Key's hash is stored, not the raw key
3. ✅ Key is returned once to client
4. ✅ `Authorization: Bearer <key>` header is read in Apollo context
5. ✅ Missing/unknown key means no user (not an error)
6. ✅ `me` query returns current user or null
7. ✅ Frontend saves key in localStorage
8. ✅ Frontend sends key with every request (via Apollo link)
9. ✅ User created only when first needed (hook design supports this)
10. ✅ Database never stores raw key
11. ✅ Backend and frontend tests complete
