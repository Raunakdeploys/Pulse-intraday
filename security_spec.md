# Firestore Security Specification — pulse intraday

## 1. Data Invariants
1. A `/users/{userId}` document belongs strictly to `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. Users can NEVER self-verify (`emailVerified` must equal `request.auth.token.email_verified == true`), change their `uid`, change their `email`, or alter immutable `createdAt`.
3. Users can NEVER read, list, or enumerate another user's `/users/{otherUid}` document (PII isolation).
4. Server-only authentication secrets, hashed 6-digit OTPs, attempt counters, and rate-limit logs NEVER enter Firestore; all unlisted collections are denied by default (`match /{document=**} { allow read, write: if false; }`).
5. Preferences updates are restricted via explicit `affectedKeys().hasOnly(...)` allowlists and strict key/type/size validation (`isValidUserProfile`).

## 2. Adversarial Payloads Blocked ("Dirty Dozen")
1. **Unauthenticated read/write**: `request.auth == null` -> `PERMISSION_DENIED`.
2. **Unverified email write**: `request.auth.token.email_verified == false` -> `PERMISSION_DENIED`.
3. **Cross-user PII read**: User A calls `get(/users/userB)` -> `PERMISSION_DENIED`.
4. **Collection list enumeration**: User A calls `list(/users)` -> `PERMISSION_DENIED`.
5. **Shadow field injection on create**: Payload includes `isAdmin: true` -> `PERMISSION_DENIED` (`hasOnly` check fails).
6. **Email spoofing**: `data.email` differs from `request.auth.token.email` -> `PERMISSION_DENIED`.
7. **Verification claim spoofing**: `data.emailVerified == true` when `request.auth.token.email_verified == false` -> `PERMISSION_DENIED`.
8. **Immutable field mutation**: Update changes `uid`, `email`, or `createdAt` -> `PERMISSION_DENIED`.
9. **Client timestamp forgery**: `createdAt` or `updatedAt` != `request.time` -> `PERMISSION_DENIED`.
10. **Oversized string / Denial of Wallet**: `displayName.size() > 100` or `photoURL.size() > 1024` -> `PERMISSION_DENIED`.
11. **Malformed document ID poisoning**: `userId` > 128 chars or contains spaces/slashes -> `PERMISSION_DENIED`.
12. **Client access to OTP/server paths**: Attempted read/write on `/otp_challenges/{id}` or `/auth_secrets/{id}` -> `PERMISSION_DENIED`.
